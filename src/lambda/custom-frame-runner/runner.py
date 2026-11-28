from __future__ import annotations

import json
import math
import time
from typing import Any, Callable

if __package__:
    from .sandbox import SandboxViolationError, compile_sandboxed_compute
    from .semantic import SCHEMA_VERSION, normalize_semantic_frames
    from .templates import compute_definition_hash
else:
    from sandbox import SandboxViolationError, compile_sandboxed_compute
    from semantic import SCHEMA_VERSION, normalize_semantic_frames
    from templates import compute_definition_hash

MAX_OUTPUT_BYTES = 512 * 1024
MAX_SERIES_POINTS = 5000
MAX_SUMMARY_KEYS = 64
SENSITIVITY_DELTA = 0.10


class ParameterValidationError(ValueError):
    pass


class OutputLimitError(ValueError):
    pass


class FrameOutputError(ValueError):
    pass


def validate_and_coerce_params(
    param_specs: list[dict[str, Any]] | None,
    raw_params: dict[str, Any] | None,
) -> dict[str, float]:
    specs = param_specs or []
    provided = raw_params or {}
    if not isinstance(specs, list):
        raise ParameterValidationError("parameter_specs must be a list")
    if not isinstance(provided, dict):
        raise ParameterValidationError("params must be an object")
    resolved: dict[str, float] = {}
    seen: set[str] = set()
    for spec in specs:
        if not isinstance(spec, dict) or not isinstance(spec.get("name"), str) or not spec["name"].strip():
            raise ParameterValidationError("Each parameter spec requires a non-empty name")
        name = spec["name"].strip()
        if name in seen:
            raise ParameterValidationError(f"Duplicate parameter spec '{name}'")
        seen.add(name)
        min_val = float(spec["min"])
        max_val = float(spec["max"])
        default_val = float(spec["default"])
        if not (math.isfinite(min_val) and math.isfinite(max_val) and math.isfinite(default_val)):
            raise ParameterValidationError(f"Parameter '{name}' bounds must be finite numbers")
        if min_val > max_val:
            raise ParameterValidationError(f"Parameter '{name}' min exceeds max")
        if default_val < min_val or default_val > max_val:
            raise ParameterValidationError(f"Parameter '{name}' default is outside [{min_val}, {max_val}]")
        raw_val = provided.get(name, default_val)
        if isinstance(raw_val, bool):
            raise ParameterValidationError(f"Parameter '{name}' must be numeric")
        try:
            numeric = float(raw_val)
        except (TypeError, ValueError) as exc:
            raise ParameterValidationError(f"Parameter '{name}' must be numeric") from exc
        if not math.isfinite(numeric):
            raise ParameterValidationError(f"Parameter '{name}' must be finite")
        if numeric < min_val or numeric > max_val:
            raise ParameterValidationError(
                f"Parameter '{name}' value {numeric} outside declared bounds [{min_val}, {max_val}]"
            )
        resolved[name] = numeric
    return resolved


def _ensure_finite_scalar(value: Any, field: str) -> Any:
    if value is None or isinstance(value, (bool, str)):
        return value
    if isinstance(value, (int, float)):
        numeric = float(value)
        if not math.isfinite(numeric):
            raise FrameOutputError(f"Non-finite numeric output in '{field}'")
        return numeric
    raise FrameOutputError(f"Unsupported scalar type in '{field}'")


def normalize_compute_output(raw_result: Any) -> dict[str, Any]:
    if not isinstance(raw_result, dict):
        raise FrameOutputError("compute(frames, params) must return a dict")
    raw_series = raw_result.get("series")
    if not isinstance(raw_series, list):
        raise FrameOutputError("compute output must include a 'series' list")
    if len(raw_series) > MAX_SERIES_POINTS:
        raise FrameOutputError(f"Series length exceeds max limit of {MAX_SERIES_POINTS} points")
    series: list[dict[str, Any]] = []
    for idx, point in enumerate(raw_series):
        if not isinstance(point, dict):
            raise FrameOutputError(f"Series point {idx} must be a dict")
        if "value" not in point or isinstance(point["value"], bool):
            raise FrameOutputError(f"Series point {idx} must include numeric 'value'")
        try:
            val = float(point["value"])
        except (TypeError, ValueError) as exc:
            raise FrameOutputError(f"Series point {idx} 'value' must be numeric") from exc
        if not math.isfinite(val):
            raise FrameOutputError(f"Series point {idx} 'value' is non-finite")
        normalized_point: dict[str, Any] = {"value": val}
        if "date" in point and point["date"] is not None:
            normalized_point["date"] = str(point["date"])
        if "week" in point and point["week"] is not None:
            normalized_point["week"] = str(point["week"])
        if "date" not in normalized_point and "week" not in normalized_point:
            raise FrameOutputError(f"Series point {idx} requires 'date' or 'week'")
        if "label" in point and point["label"] is not None:
            normalized_point["label"] = str(point["label"])[:120]
        if "zone" in point and point["zone"] is not None:
            normalized_point["zone"] = str(point["zone"])[:40]
        series.append(normalized_point)

    raw_summary = raw_result.get("summary", {})
    if not isinstance(raw_summary, dict):
        raise FrameOutputError("compute output 'summary' must be a dict")
    if len(raw_summary) > MAX_SUMMARY_KEYS:
        raise FrameOutputError(f"Summary exceeds max key limit ({MAX_SUMMARY_KEYS})")
    summary = {
        str(k)[:80]: _ensure_finite_scalar(v, f"summary.{k}")
        for k, v in raw_summary.items()
    }
    return {"series": series, "summary": summary}


def _average_ranks(values: list[float]) -> list[float]:
    indexed = sorted(enumerate(values), key=lambda pair: pair[1])
    ranks = [0.0] * len(values)
    i = 0
    while i < len(indexed):
        j = i
        while j + 1 < len(indexed) and indexed[j + 1][1] == indexed[i][1]:
            j += 1
        avg_rank = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            ranks[indexed[k][0]] = avg_rank
        i = j + 1
    return ranks


def _pearson(xs: list[float], ys: list[float]) -> float | None:
    n = len(xs)
    if n < 3:
        return None
    mean_x = sum(xs) / n
    mean_y = sum(ys) / n
    num = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys))
    den_x = math.sqrt(sum((x - mean_x) ** 2 for x in xs))
    den_y = math.sqrt(sum((y - mean_y) ** 2 for y in ys))
    if den_x <= 1e-12 or den_y <= 1e-12:
        return None
    return num / (den_x * den_y)


def _spearman(xs: list[float], ys: list[float]) -> float | None:
    if len(xs) < 3:
        return None
    return _pearson(_average_ranks(xs), _average_ranks(ys))


def compute_next_week_correlation(
    series: list[dict[str, Any]],
    sets_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    if len(series) < 4 or not sets_rows:
        return {
            "status": "insufficient_data",
            "sample_size": 0,
            "spearman_rho": None,
            "pearson_r": None,
            "next_week_hit_rate": None,
            "target": "next_week_delta_e1rm_pct",
        }

    e1rm_by_key: dict[str, float] = {}
    for row in sets_rows:
        if row.get("status") not in ("completed", None, ""):
            continue
        e1rm = row.get("e1rm_kg")
        if e1rm is None or float(e1rm) <= 0:
            continue
        date_key = str(row.get("session_date") or "")[:10]
        if date_key:
            e1rm_by_key[date_key] = max(e1rm_by_key.get(date_key, 0.0), float(e1rm))
        week_idx = row.get("week_index")
        if week_idx is not None:
            week_key = f"W{int(week_idx):03d}"
            e1rm_by_key[week_key] = max(e1rm_by_key.get(week_key, 0.0), float(e1rm))

    ordered_keys = sorted(e1rm_by_key.keys())
    if len(ordered_keys) < 4:
        return {
            "status": "insufficient_data",
            "sample_size": 0,
            "spearman_rho": None,
            "pearson_r": None,
            "next_week_hit_rate": None,
            "target": "next_week_delta_e1rm_pct",
        }

    metric_vals: list[float] = []
    next_deltas: list[float] = []
    for idx in range(len(series) - 1):
        curr_point = series[idx]
        next_point = series[idx + 1]
        k_curr = str(curr_point.get("week") or curr_point.get("date") or "")
        k_next = str(next_point.get("week") or next_point.get("date") or "")
        curr_e1rm = e1rm_by_key.get(k_curr)
        next_e1rm = e1rm_by_key.get(k_next)
        if curr_e1rm is None or next_e1rm is None:
            matching_curr = [e1rm_by_key[k] for k in ordered_keys if k <= k_curr]
            matching_next = [e1rm_by_key[k] for k in ordered_keys if k_curr < k <= k_next]
            if matching_curr and matching_next:
                curr_e1rm = matching_curr[-1]
                next_e1rm = max(matching_next)
        if curr_e1rm and next_e1rm and curr_e1rm > 0:
            delta_pct = (next_e1rm - curr_e1rm) / curr_e1rm
            metric_vals.append(float(curr_point["value"]))
            next_deltas.append(delta_pct)

    if len(metric_vals) < 3:
        return {
            "status": "insufficient_data",
            "sample_size": len(metric_vals),
            "spearman_rho": None,
            "pearson_r": None,
            "next_week_hit_rate": None,
            "target": "next_week_delta_e1rm_pct",
        }

    rho = _spearman(metric_vals, next_deltas)
    pearson_r = _pearson(metric_vals, next_deltas)
    median_metric = sorted(metric_vals)[len(metric_vals) // 2]
    hits = 0
    for m_val, d_val in zip(metric_vals, next_deltas):
        predicted_positive = m_val >= median_metric
        actual_positive = d_val >= 0.0
        if predicted_positive == actual_positive:
            hits += 1
    hit_rate = round(hits / len(metric_vals), 4)
    return {
        "status": "ok",
        "sample_size": len(metric_vals),
        "spearman_rho": round(rho, 4) if rho is not None else None,
        "pearson_r": round(pearson_r, 4) if pearson_r is not None else None,
        "next_week_hit_rate": hit_rate,
        "target": "next_week_delta_e1rm_pct",
    }


def compute_sensitivity_sweep(
    compute_fn: Callable[[dict[str, Any], dict[str, Any]], dict[str, Any]],
    frames: dict[str, Any],
    base_params: dict[str, float],
    param_specs: list[dict[str, Any]],
    base_series: list[dict[str, Any]],
    delta: float = SENSITIVITY_DELTA,
) -> dict[str, Any]:
    if not param_specs or not base_series:
        return {"delta": delta, "band": [], "parameter_impacts": []}

    lowers = [float(point["value"]) for point in base_series]
    uppers = [float(point["value"]) for point in base_series]
    impacts: list[dict[str, Any]] = []

    for spec in param_specs:
        name = spec["name"]
        min_val = float(spec["min"])
        max_val = float(spec["max"])
        base_val = base_params[name]
        step_size = max(abs(base_val) * delta, (max_val - min_val) * delta * 0.5)
        low_candidate = max(min_val, base_val - step_size)
        high_candidate = min(max_val, base_val + step_size)
        max_abs_shift = 0.0
        for candidate in (low_candidate, high_candidate):
            if abs(candidate - base_val) <= 1e-12:
                continue
            perturbed = dict(base_params)
            perturbed[name] = candidate
            result = normalize_compute_output(compute_fn(frames, perturbed))
            perturbed_series = result["series"]
            if len(perturbed_series) != len(base_series):
                continue
            for idx, point in enumerate(perturbed_series):
                val = float(point["value"])
                lowers[idx] = min(lowers[idx], val)
                uppers[idx] = max(uppers[idx], val)
                shift = abs(val - float(base_series[idx]["value"]))
                if shift > max_abs_shift:
                    max_abs_shift = shift
        impacts.append(
            {
                "parameter": name,
                "low_value": round(low_candidate, 4),
                "high_value": round(high_candidate, 4),
                "max_abs_shift": round(max_abs_shift, 4),
            }
        )

    band = [
        {
            "date": point.get("date") or point.get("week"),
            "lower": round(lowers[idx], 4),
            "upper": round(uppers[idx], 4),
        }
        for idx, point in enumerate(base_series)
    ]
    return {"delta": delta, "band": band, "parameter_impacts": impacts}


def _enforce_output_cap(response_payload: dict[str, Any]) -> None:
    serialized = json.dumps(response_payload, separators=(",", ":")).encode("utf-8")
    if len(serialized) > MAX_OUTPUT_BYTES:
        raise OutputLimitError(
            f"Frame output size ({len(serialized)} bytes) exceeds {MAX_OUTPUT_BYTES} byte cap"
        )


def execute_frame(payload: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise SandboxViolationError("Invocation payload must be an object")
    started = time.perf_counter()
    source_code = payload.get("source_code", "")
    schema_version = str(payload.get("schema_version") or SCHEMA_VERSION)
    param_specs = payload.get("parameter_specs") or payload.get("parameters") or []
    raw_params = payload.get("params") or {}
    include_sensitivity = bool(payload.get("include_sensitivity", True))
    sensitivity_delta = float(payload.get("sensitivity_delta", SENSITIVITY_DELTA))
    if not (0.01 <= sensitivity_delta <= 0.5):
        raise ParameterValidationError("sensitivity_delta must be within [0.01, 0.5]")

    compute_fn = compile_sandboxed_compute(source_code)
    params = validate_and_coerce_params(param_specs, raw_params)
    frames, normalized_rows, row_counts = normalize_semantic_frames(
        payload.get("frames"),
        schema_version=schema_version,
    )

    raw_output = compute_fn(frames, params)
    normalized = normalize_compute_output(raw_output)
    sensitivity = (
        compute_sensitivity_sweep(
            compute_fn,
            frames,
            params,
            param_specs,
            normalized["series"],
            delta=sensitivity_delta,
        )
        if include_sensitivity
        else None
    )
    quick_correlation = compute_next_week_correlation(
        normalized["series"],
        normalized_rows["sets"],
    )
    elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
    response = {
        "schema_version": schema_version,
        "definition_hash": compute_definition_hash(source_code, param_specs, schema_version),
        "params_used": params,
        "series": normalized["series"],
        "summary": normalized["summary"],
        "sensitivity": sensitivity,
        "quick_correlation": quick_correlation,
        "row_counts": row_counts,
        "execution_ms": elapsed_ms,
    }
    _enforce_output_cap(response)
    return response
