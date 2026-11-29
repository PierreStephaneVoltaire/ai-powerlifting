from __future__ import annotations

import datetime as dt
import sys
import unittest
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parents[1]
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import backtest_job
import cohort
import validation

READINESS_DEFINITION = {
    "metric_id": "custom_readiness",
    "version": 2,
    "schema_version": "v1",
    "parameters": [
        {"name": "tsb_weight", "label": "TSB weight", "default": 1.0, "min": 0.0, "max": 3.0, "step": 0.1, "unit": "x"},
        {"name": "fatigue_penalty", "label": "Fatigue penalty", "default": -20.0, "min": -50.0, "max": 0.0, "step": 1.0, "unit": "x"},
    ],
    "spec": {
        "schema_version": "v1",
        "source": "weekly_loads",
        "group_by": "week",
        "lift_filter": "all",
        "kind": "weighted_sum",
        "base_offset": 50.0,
        "terms": [
            {"label": "TSB", "field": "tsb", "agg": "mean", "weight": 1.0, "weight_param": "tsb_weight", "scale": 1.0, "offset": 0.0, "normalize": "none"},
            {"label": "Fatigue", "field": "fi_score", "agg": "mean", "weight": -20.0, "weight_param": "fatigue_penalty", "scale": 1.0, "offset": 0.0, "normalize": "none"},
        ],
        "transform": {"kind": "none", "clamp_min": 0.0, "clamp_max": 100.0},
        "zones": [
            {"label": "fatigued", "max": 45.0},
            {"label": "ready", "max": 75.0},
            {"label": "peaked", "max": None},
        ],
    },
}


def build_multi_year_frames(num_weeks: int = 36) -> dict:
    start = dt.date(2025, 1, 6)
    weekly_loads = []
    sessions = []
    sets_rows = []
    e1rm = 200.0
    for idx in range(num_weeks):
        week_date = (start + dt.timedelta(days=7 * idx)).isoformat()
        fatigue_wave = 0.30 + 0.45 * ((idx % 6) / 5.0)
        tsb = 10.0 - fatigue_wave * 20.0
        weekly_loads.append(
            {
                "week_start": week_date,
                "axial": round(fatigue_wave, 3),
                "neural": round(fatigue_wave * 0.95, 3),
                "peripheral": round(fatigue_wave * 0.8, 3),
                "systemic": round(fatigue_wave * 0.9, 3),
                "raw_inol_squat": round(1.8 + fatigue_wave * 1.4, 3),
                "raw_inol_bench": round(2.2 + fatigue_wave * 1.6, 3),
                "raw_inol_deadlift": round(1.3 + fatigue_wave * 1.1, 3),
                "fi_score": round(fatigue_wave, 3),
                "tsb": round(tsb, 3),
                "acwr": round(0.9 + fatigue_wave * 0.4, 3),
            }
        )
        sessions.append(
            {
                "session_id": f"s-{idx + 1}",
                "session_date": week_date,
                "week_index": idx + 1,
                "block_id": f"block-{idx // 12 + 1}",
                "phase_name": "strength",
                "session_rpe": round(7.2 + fatigue_wave * 1.8, 2),
                "body_weight_kg": 83.0,
                "wellness_mean": round(4.5 - fatigue_wave * 1.4, 2),
                "completed": True,
            }
        )
        e1rm += (0.8 - fatigue_wave * 1.1)
        sets_rows.append(
            {
                "session_date": week_date,
                "week_index": idx + 1,
                "block_id": f"block-{idx // 12 + 1}",
                "lift": "squat",
                "exercise_name": "competition_squat",
                "kg": round(e1rm * 0.85, 2),
                "reps": 3,
                "rpe": round(7.5 + fatigue_wave * 1.5, 2),
                "status": "failed" if fatigue_wave > 0.72 else "completed",
                "e1rm_kg": round(e1rm, 2),
                "rpe_table": "tuscherer",
            }
        )
    return {
        "sets": sets_rows,
        "sessions": sessions,
        "weekly_loads": weekly_loads,
        "competitions": [
            {
                "comp_date": "2025-11-15",
                "squat_kg": 225.0,
                "bench_kg": 152.5,
                "deadlift_kg": 267.5,
                "total_kg": 645.0,
                "bw_kg": 82.6,
                "dots": 446.2,
                "exclude_from_calibration": False,
            }
        ],
        "glossary_versions": [
            {
                "exercise_name": "competition_squat",
                "effective_from": "2025-01-01",
                "effective_to": None,
                "axial": 0.9,
                "neural": 0.85,
                "peripheral": 0.7,
                "systemic": 0.85,
                "lift_transfer": {"squat": 1.0, "bench": 0.0, "deadlift": 0.2},
            }
        ],
    }


def build_synthetic_cohort(size: int = 40) -> list[dict]:
    rows = []
    for idx in range(size):
        dots = 402.0 + idx * 1.15
        rows.append(
            {
                "sex": "M",
                "equipment": "Raw",
                "weight_class": "83",
                "squat_kg": 195.0 + idx * 1.2,
                "bench_kg": 130.0 + idx * 0.8,
                "deadlift_kg": 235.0 + idx * 1.3,
                "total_kg": 560.0 + idx * 3.3,
                "dots": round(dots, 2),
            }
        )
    return rows


class BacktestValidationTests(unittest.TestCase):
    def test_time_blocked_holdout_respects_20_week_split(self) -> None:
        keys = [f"2025-W{i:02d}" for i in range(1, 37)]
        split = validation.split_time_blocked_holdout(keys, holdout_weeks=20)
        self.assertEqual(split["status"], "ok")
        self.assertEqual(split["holdout_weeks"], 20)
        self.assertEqual(split["train_weeks"], 16)
        self.assertIsNone(split["holdout_warning"])
        self.assertLess(split["train_keys"][-1], split["holdout_keys"][0])

    def test_short_history_emits_holdout_warning(self) -> None:
        keys = [f"2026-W{i:02d}" for i in range(1, 15)]
        split = validation.split_time_blocked_holdout(keys, holdout_weeks=20)
        self.assertEqual(split["status"], "ok")
        self.assertIsNotNone(split["holdout_warning"])
        self.assertLess(split["holdout_weeks"], 20)
        self.assertGreaterEqual(split["holdout_weeks"], 3)

    def test_prior_perturbation_shifts_fatigue_dimensions_bounded(self) -> None:
        frames = build_multi_year_frames(num_weeks=12)
        shifted_up = validation.perturb_glossary_priors(frames, 0.15)
        shifted_down = validation.perturb_glossary_priors(frames, -0.15)
        self.assertAlmostEqual(
            shifted_up["glossary_versions"][0]["axial"],
            frames["glossary_versions"][0]["axial"] + 0.15,
            places=4,
        )
        self.assertAlmostEqual(
            shifted_down["glossary_versions"][0]["axial"],
            frames["glossary_versions"][0]["axial"] - 0.15,
            places=4,
        )
        for row in shifted_down["weekly_loads"]:
            self.assertGreaterEqual(row["axial"], 0.0)
            self.assertLessEqual(row["axial"], 1.5)

    def test_cohort_percentiles_and_fallback(self) -> None:
        cohort_rows = build_synthetic_cohort(size=40)
        profile = {
            "sex": "M",
            "equipment": "Raw",
            "weight_class": "83",
            "squat_kg": 225.0,
            "bench_kg": 152.5,
            "deadlift_kg": 267.5,
            "total_kg": 645.0,
            "dots": 446.2,
        }
        result = cohort.compute_cohort_percentiles(cohort_rows, profile)
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["cohort_filters"]["dots_band"], "400-450")
        self.assertFalse(result["fallback_broadened"])
        self.assertGreater(result["percentiles"]["total_kg"], 50.0)
        self.assertLessEqual(result["percentiles"]["dots"], 100.0)

        small_cohort = build_synthetic_cohort(size=10)
        broad = cohort.compute_cohort_percentiles(small_cohort, {**profile, "dots": 515.0})
        self.assertTrue(broad["fallback_broadened"])
        self.assertEqual(broad["sample_size"], 10)

    def test_end_to_end_report_card_and_s3_uri_guard(self) -> None:
        frames = build_multi_year_frames(num_weeks=34)
        report = backtest_job.run_local_backtest(
            athlete_pk="person_test_athlete",
            job_id="bt_20261128_001",
            definition=READINESS_DEFINITION,
            frames=frames,
            cohort_rows=build_synthetic_cohort(size=35),
            athlete_profile={"sex": "M", "equipment": "Raw", "weight_class": "83"},
        )
        self.assertEqual(report["report_schema_version"], "v1")
        self.assertEqual(report["metric_id"], "custom_readiness")
        self.assertEqual(report["version"], 2)
        self.assertEqual(report["holdout_split"]["holdout_weeks"], 20)
        self.assertEqual(report["outcomes"]["delta_e1rm_pct"]["status"], "ok")
        self.assertEqual(report["outcomes"]["rpe_drift"]["status"], "ok")
        self.assertEqual(report["outcomes"]["failed_set_rate"]["status"], "ok")
        self.assertEqual(report["prior_sensitivity"]["delta"], 0.15)
        self.assertEqual(len(report["prior_sensitivity"]["runs"]), 3)
        self.assertEqual(report["cohort_comparison"]["status"], "ok")
        self.assertIn(report["verdict"]["grade"], {"promising", "weak_signal", "noisy", "insufficient_data"})

        uri = backtest_job.build_report_card_s3_uri("nolift-data-bucket", "person_test_athlete", "bt_001")
        self.assertEqual(
            uri,
            "s3://nolift-data-bucket/custom-frames-output/person_test_athlete/bt_001/report_card.json",
        )
        with self.assertRaises(ValueError):
            backtest_job.build_report_card_s3_uri("nolift-data-bucket", "../escape", "bt_001")


if __name__ == "__main__":
    unittest.main()
