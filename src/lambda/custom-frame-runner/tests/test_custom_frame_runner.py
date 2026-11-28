from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

RUNNER_DIR = Path(__file__).resolve().parent.parent
if str(RUNNER_DIR) not in sys.path:
    sys.path.insert(0, str(RUNNER_DIR))

import handler
import runner
import sandbox
import semantic
import templates


def build_sample_frames(weeks: int = 8) -> dict:
    weekly_loads = []
    sessions = []
    sets_rows = []
    for idx in range(weeks):
        day = 1 + (idx * 7) % 28
        month = 1 + (idx * 7) // 28
        date_str = f"2026-{month:02d}-{day:02d}"
        weekly_loads.append(
            {
                "week_start": date_str,
                "axial": 0.45 + 0.04 * idx,
                "neural": 0.50 + 0.03 * idx,
                "peripheral": 0.40 + 0.02 * idx,
                "systemic": 0.48 + 0.035 * idx,
                "raw_inol_squat": 1.8 + 0.15 * idx,
                "raw_inol_bench": 2.4 + 0.12 * idx,
                "raw_inol_deadlift": 1.4 + 0.10 * idx,
                "fi_score": 0.35 + 0.05 * idx,
                "tsb": 6.0 - 1.4 * idx,
                "acwr": 0.95 + 0.04 * idx,
            }
        )
        sessions.append(
            {
                "session_id": f"sess-{idx + 1}",
                "session_date": date_str,
                "week_index": idx + 1,
                "block_id": "block-2026-q1",
                "phase_name": "strength",
                "session_rpe": 7.5 + 0.15 * idx,
                "body_weight_kg": 83.2,
                "wellness_mean": 4.2 - 0.1 * idx,
                "completed": True,
            }
        )
        for lift, base_kg in (("squat", 190.0), ("bench", 130.0), ("deadlift", 230.0)):
            sets_rows.append(
                {
                    "session_date": date_str,
                    "week_index": idx + 1,
                    "block_id": "block-2026-q1",
                    "lift": lift,
                    "exercise_name": f"competition_{lift}",
                    "kg": base_kg + idx * 2.5,
                    "reps": 3,
                    "rpe": 8.0,
                    "status": "completed",
                    "e1rm_kg": base_kg * 1.15 + idx * 3.0,
                    "rpe_table": "tuscherer",
                }
            )
    return {
        "sets": sets_rows,
        "sessions": sessions,
        "weekly_loads": weekly_loads,
        "competitions": [
            {
                "comp_date": "2026-06-01",
                "squat_kg": 220.0,
                "bench_kg": 150.0,
                "deadlift_kg": 265.0,
                "total_kg": 635.0,
                "bw_kg": 82.8,
                "dots": 438.4,
                "exclude_from_calibration": False,
            }
        ],
        "glossary_versions": [
            {
                "exercise_name": "competition_squat",
                "effective_from": "2026-01-01",
                "effective_to": None,
                "axial": 0.9,
                "neural": 0.85,
                "peripheral": 0.7,
                "systemic": 0.85,
                "lift_transfer": {"squat": 1.0, "bench": 0.0, "deadlift": 0.25},
            }
        ],
    }


class SandboxSecurityTests(unittest.TestCase):
    def test_rejects_dangerous_imports_and_builtins(self) -> None:
        dangerous_snippets = [
            "import os\ndef compute(frames, params):\n    return {'series': [], 'summary': {}}",
            "import subprocess\ndef compute(frames, params):\n    return {'series': [], 'summary': {}}",
            "import socket\ndef compute(frames, params):\n    return {'series': [], 'summary': {}}",
            "from urllib import request\ndef compute(frames, params):\n    return {'series': [], 'summary': {}}",
            "def compute(frames, params):\n    return eval('1+1')",
            "def compute(frames, params):\n    exec('x = 1')\n    return {'series': [], 'summary': {}}",
            "def compute(frames, params):\n    open('/etc/passwd')\n    return {'series': [], 'summary': {}}",
            "def compute(frames, params):\n    __import__('os')\n    return {'series': [], 'summary': {}}",
            "def compute(frames, params):\n    x = ().__class__.__bases__\n    return {'series': [], 'summary': {}}",
            "def compute(frames, params):\n    s = '{0.__class__}'.format(1)\n    return {'series': [], 'summary': {}}",
            "class Exploit:\n    pass\ndef compute(frames, params):\n    return {'series': [], 'summary': {}}",
            "from scipy import io\ndef compute(frames, params):\n    return {'series': [], 'summary': {}}",
        ]
        for snippet in dangerous_snippets:
            with self.assertRaises(sandbox.SandboxViolationError, msg=f"Failed to reject: {snippet}"):
                sandbox.validate_ast(snippet)

    def test_requires_compute_signature(self) -> None:
        with self.assertRaises(sandbox.SandboxViolationError):
            sandbox.validate_ast("def helper(x):\n    return x")
        with self.assertRaises(sandbox.SandboxViolationError):
            sandbox.validate_ast("def compute(frames):\n    return {'series': [], 'summary': {}}")

    def test_allows_approved_imports(self) -> None:
        code = (
            "import math\n"
            "import statistics\n"
            "def compute(frames, params):\n"
            "    return {'series': [{'date': '2026-01-01', 'value': math.sqrt(4.0)}], 'summary': {'m': statistics.mean([1, 2])}}\n"
        )
        tree = sandbox.validate_ast(code)
        self.assertIsNotNone(tree)
        fn = sandbox.compile_sandboxed_compute(code)
        out = fn({}, {})
        self.assertEqual(out["series"][0]["value"], 2.0)

    def test_allows_polars_numpy_scipy_stats_in_ast(self) -> None:
        code = (
            "import polars as pl\n"
            "import numpy as np\n"
            "from scipy import stats\n"
            "def compute(frames, params):\n"
            "    return {'series': [], 'summary': {}}\n"
        )
        self.assertIsNotNone(sandbox.validate_ast(code))


class StarterTemplatesAndRunnerTests(unittest.TestCase):
    def test_all_five_starter_templates_execute_cleanly(self) -> None:
        expected_ids = {"inol", "fatigue_index", "readiness", "rolling_progression", "recovery_decay"}
        actual_ids = {tpl["id"] for tpl in templates.BUILTIN_TEMPLATES}
        self.assertEqual(actual_ids, expected_ids)

        frames = build_sample_frames(weeks=8)
        for tpl in templates.BUILTIN_TEMPLATES:
            response = handler.lambda_handler(
                {
                    "source_code": tpl["source_code"],
                    "parameter_specs": tpl["parameters"],
                    "params": {p["name"]: p["default"] for p in tpl["parameters"]},
                    "frames": frames,
                    "schema_version": semantic.SCHEMA_VERSION,
                    "include_sensitivity": True,
                }
            )
            self.assertEqual(response["statusCode"], 200, msg=f"Template {tpl['id']} failed: {response}")
            data = response["data"]
            self.assertEqual(data["schema_version"], "v1")
            self.assertGreaterEqual(len(data["series"]), 6)
            self.assertIn("summary", data)
            self.assertIsNotNone(data["sensitivity"])
            self.assertEqual(len(data["sensitivity"]["band"]), len(data["series"]))
            self.assertEqual(len(data["sensitivity"]["parameter_impacts"]), len(tpl["parameters"]))
            self.assertIn("quick_correlation", data)
            self.assertEqual(data["definition_hash"], tpl["definition_hash"])

    def test_sensitivity_sweep_envelope_wraps_base_values(self) -> None:
        tpl = templates.get_template("inol")
        assert tpl is not None
        result = runner.execute_frame(
            {
                "source_code": tpl["source_code"],
                "parameter_specs": tpl["parameters"],
                "params": {"stimulus_multiplier": 1.1},
                "frames": build_sample_frames(weeks=6),
                "include_sensitivity": True,
                "sensitivity_delta": 0.10,
            }
        )
        band = result["sensitivity"]["band"]
        for point, env in zip(result["series"], band):
            self.assertLessEqual(env["lower"], point["value"])
            self.assertGreaterEqual(env["upper"], point["value"])
        self.assertGreater(result["sensitivity"]["parameter_impacts"][0]["max_abs_shift"], 0.0)

    def test_parameter_bounds_enforced(self) -> None:
        tpl = templates.get_template("inol")
        assert tpl is not None
        response = handler.lambda_handler(
            {
                "source_code": tpl["source_code"],
                "parameter_specs": tpl["parameters"],
                "params": {"stimulus_multiplier": 9.9},
                "frames": build_sample_frames(weeks=4),
            }
        )
        self.assertEqual(response["statusCode"], 400)
        self.assertEqual(response["error"]["code"], "INVALID_PARAMETERS")

    def test_output_cap_512kb_enforced(self) -> None:
        big_label_code = (
            "def compute(frames, params):\n"
            "    series = [{'date': f'2026-01-{i:04d}', 'value': float(i), 'label': 'X' * 115} for i in range(4200)]\n"
            "    return {'series': series, 'summary': {'count': len(series)}}\n"
        )
        response = handler.lambda_handler(
            {
                "source_code": big_label_code,
                "parameter_specs": [],
                "params": {},
                "frames": build_sample_frames(weeks=2),
                "include_sensitivity": False,
            }
        )
        self.assertEqual(response["statusCode"], 413)
        self.assertEqual(response["error"]["code"], "OUTPUT_LIMIT_EXCEEDED")

    def test_apigw_json_body_and_schema_error_handling(self) -> None:
        tpl = templates.get_template("recovery_decay")
        assert tpl is not None
        wrapped = {
            "body": json.dumps(
                {
                    "source_code": tpl["source_code"],
                    "parameter_specs": tpl["parameters"],
                    "frames": build_sample_frames(weeks=5),
                }
            )
        }
        ok = handler.lambda_handler(wrapped)
        self.assertEqual(ok["statusCode"], 200)

        bad_schema = handler.lambda_handler(
            {
                "source_code": tpl["source_code"],
                "parameter_specs": tpl["parameters"],
                "schema_version": "v99",
                "frames": {},
            }
        )
        self.assertEqual(bad_schema["statusCode"], 400)
        self.assertEqual(bad_schema["error"]["code"], "SCHEMA_ERROR")

    def test_nan_output_rejected(self) -> None:
        bad_code = (
            "import math\n"
            "def compute(frames, params):\n"
            "    return {'series': [{'date': '2026-01-01', 'value': math.nan}], 'summary': {}}\n"
        )
        response = handler.lambda_handler(
            {
                "source_code": bad_code,
                "parameter_specs": [],
                "frames": {},
                "include_sensitivity": False,
            }
        )
        self.assertEqual(response["statusCode"], 422)
        self.assertEqual(response["error"]["code"], "INVALID_OUTPUT")


if __name__ == "__main__":
    unittest.main()
