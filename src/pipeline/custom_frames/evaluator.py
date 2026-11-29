from __future__ import annotations

import hashlib
import json
import math
from typing import Any


def _lift_matches(lift_filter: str, lift: str) -> bool:
    norm = (lift or "").strip().lower()
    if lift_filter == "all":
        return True
    return lift_filter in norm


def _bucket_key(group_by: str, date: str, week_index: int, session_id: str) -> tuple[str, str | None, int | None]:
    date_clean = (date or "").strip() or None
    wk = int(week_index) if week_index else 0
    if group_by == "week":
        if wk > 0:
            return f"W{wk:03d}", date_clean, wk
        return date_clean or "W000", date_clean, None
    if group_by == "session":
        key = (session_id or "").strip() or date_clean or f"W{wk:03d}"
        return key, date_clean, wk if wk > 0 else None
    key = date_clean or f"W{wk:03d}"
    return key, date_clean, wk if wk > 0 else None


def _aggregate(values: list[float], kind: str) -> float:
    if not values:
        return 0.0
    if kind == "sum":
        return sum(values)
    if kind == "max":
        return max(values)
    if kind == "min":
        return min(values)
    if kind == "last":
        return values[-1]
    if kind == "count":
        return float(len(values))
    return sum(values) / len(values)


def _ols_slope(ys: list[float]) -> float:
    n = len(ys)
    if n < 2:
        return 0.0
    x_mean = (n - 1) / 2.0
    y_mean = sum(ys) / n
    num = sum((i - x_mean) * (y - y_mean) for i, y in enumerate(ys))
    den = sum((i - x_mean) ** 2 for i in range(n))
    return 0.0 if abs(den) < 1e-12 else num / den


def _resolve_params(param_specs: list[dict[str, Any]], overrides: dict[str, Any]) -> dict[str, float]:
    resolved: dict[str, float] = {}
    for p in param_specs:
        name = str(p["name"])
        lo = float(p["min"])
        hi = float(p["max"])
        val = float(overrides.get(name, p["default"]))
        if val < lo or val > hi:
            raise ValueError(f"Parameter '{name}' value {val} outside [{lo}, {hi}]")
        resolved[name] = val
    return resolved


def _collect_buckets(spec: dict[str, Any], frames: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    source = str(spec.get("source") or "weekly_loads")
    group_by = str(spec.get("group_by") or "week")
    lift_filter = str(spec.get("lift_filter") or "all")
    buckets: dict[str, dict[str, Any]] = {}

    def ensure(key: str, date: str | None, week_index: int | None) -> dict[str, Any]:
        if key not in buckets:
            buckets[key] = {"x": key, "date": date, "week_index": week_index, "fields": {}, "sets": []}
        return buckets[key]

    def push(bucket: dict[str, Any], name: str, raw: Any) -> None:
        if raw is None:
            return
        val = float(raw)
        if math.isfinite(val):
            bucket["fields"].setdefault(name, []).append(val)

    if source == "sets":
        max_e1rm: dict[str, float] = {}
        for row in frames.get("sets") or []:
            e = row.get("e1rm_kg")
            if e is not None and float(e) > 0:
                lk = str(row.get("lift") or "").lower()
                max_e1rm[lk] = max(max_e1rm.get(lk, 0.0), float(e))
        for row in frames.get("sets") or []:
            if str(row.get("status") or "").lower() == "skipped":
                continue
            if not _lift_matches(lift_filter, str(row.get("lift") or "")):
                continue
            key, date, wk = _bucket_key(group_by, str(row.get("session_date") or ""), int(row.get("week_index") or 0), str(row.get("session_date") or ""))
            b = ensure(key, date, wk)
            kg = float(row.get("kg") or 0.0)
            reps = float(row.get("reps") or 0.0)
            push(b, "kg", kg)
            push(b, "reps", reps)
            push(b, "rpe", row.get("rpe"))
            push(b, "e1rm_kg", row.get("e1rm_kg"))
            push(b, "volume_kg", kg * reps)
            ref = float(row.get("e1rm_kg") or 0.0) or max_e1rm.get(str(row.get("lift") or "").lower(), 0.0)
            if ref > 0 and kg > 0:
                push(b, "intensity_pct", min(100.0, max(0.0, kg / ref * 100.0)))
            push(b, "set_count", 1.0)
            b["sets"].append(row)
    elif source == "sessions":
        for row in frames.get("sessions") or []:
            key, date, wk = _bucket_key(group_by, str(row.get("session_date") or ""), int(row.get("week_index") or 0), str(row.get("session_id") or ""))
            b = ensure(key, date, wk)
            push(b, "session_rpe", row.get("session_rpe"))
            push(b, "body_weight_kg", row.get("body_weight_kg"))
            push(b, "wellness_mean", row.get("wellness_mean"))
            push(b, "completed_flag", 1.0 if row.get("completed") else 0.0)
    elif source == "weekly_loads":
        for idx, row in enumerate(frames.get("weekly_loads") or [], start=1):
            wk = int(row.get("week_index") or idx)
            ws = str(row.get("week_start") or "")
            key = ws or f"W{wk:03d}"
            b = ensure(key, ws or None, wk)
            for col in ("axial", "neural", "peripheral", "systemic", "raw_inol_squat", "raw_inol_bench", "raw_inol_deadlift", "fi_score", "tsb", "acwr", "wellness_mean", "e1rm_total_kg"):
                push(b, col, row.get(col))
    elif source == "competitions":
        for row in frames.get("competitions") or []:
            cd = str(row.get("comp_date") or "")
            if not cd:
                continue
            b = ensure(cd, cd, None)
            for col in ("squat_kg", "bench_kg", "deadlift_kg", "total_kg", "bw_kg", "dots"):
                push(b, col, row.get(col))

    return [buckets[k] for k in sorted(buckets.keys())]


def evaluate_frame_spec(
    spec: dict[str, Any],
    parameter_specs: list[dict[str, Any]],
    params: dict[str, Any],
    frames: dict[str, list[dict[str, Any]]],
    include_sensitivity: bool = True,
) -> dict[str, Any]:
    resolved = _resolve_params(parameter_specs, params or {})
    canonical = json.dumps(
        {
            "parameters": parameter_specs,
            "schema_version": str(spec.get("schema_version") or "v1"),
            "spec": spec,
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    definition_hash = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    row_counts = {k: len(frames.get(k) or []) for k in ("sets", "sessions", "weekly_loads", "competitions", "glossary_versions")}
    buckets = _collect_buckets(spec, frames)
    if not buckets:
        return {"definition_hash": definition_hash, "params_used": resolved, "series": [], "summary": {"points": 0.0}, "sensitivity": None, "row_counts": row_counts}

    kind = str(spec.get("kind") or "weighted_sum")
    base_offset = float(spec.get("base_offset") or 0.0)
    terms = list(spec.get("terms") or [])
    if kind == "inol":
        opts = spec.get("inol_options") or {}
        mult = resolved.get(str(opts.get("stimulus_multiplier_param") or ""), 1.0)
        min_rpe = resolved.get(str(opts.get("min_rpe_param") or ""), 6.0)
        max_e1rm: dict[str, float] = {}
        for row in frames.get("sets") or []:
            e = row.get("e1rm_kg")
            if e is not None and float(e) > 0:
                lk = str(row.get("lift") or "").lower()
                max_e1rm[lk] = max(max_e1rm.get(lk, 0.0), float(e))
        raw_values = []
        for b in buckets:
            total = 0.0
            for s in b["sets"]:
                rpe = s.get("rpe")
                if rpe is not None and float(rpe) < min_rpe:
                    continue
                reps = float(s.get("reps") or 0.0)
                kg = float(s.get("kg") or 0.0)
                if reps <= 0 or kg <= 0:
                    continue
                ref = float(s.get("e1rm_kg") or 0.0) or max_e1rm.get(str(s.get("lift") or "").lower(), 0.0)
                if ref <= 0:
                    continue
                intensity = min(95.0, max(1.0, kg / ref * 100.0))
                total += (reps / max(100.0 - intensity, 5.0)) * mult
            raw_values.append(total)
    elif kind == "ratio" and len(terms) == 2:
        t0, t1 = terms[0], terms[1]
        w0 = resolved.get(str(t0.get("weight_param") or ""), float(t0.get("weight", 1.0)))
        w1 = resolved.get(str(t1.get("weight_param") or ""), float(t1.get("weight", 1.0)))
        raw_values = []
        for b in buckets:
            n = (_aggregate(b["fields"].get(t0["field"], []), str(t0.get("agg") or "mean")) + float(t0.get("offset", 0.0))) * float(t0.get("scale", 1.0)) * w0
            d = (_aggregate(b["fields"].get(t1["field"], []), str(t1.get("agg") or "mean")) + float(t1.get("offset", 0.0))) * float(t1.get("scale", 1.0)) * w1
            raw_values.append(base_offset if abs(d) < 1e-9 else base_offset + n / d)
    else:
        raw_values = [base_offset for _ in buckets]
        for term in terms:
            vals = [_aggregate(b["fields"].get(term["field"], []), str(term.get("agg") or "mean")) for b in buckets]
            norm = str(term.get("normalize") or "none")
            if norm == "zscore":
                m = sum(vals) / len(vals)
                sd = math.sqrt(sum((v - m) ** 2 for v in vals) / len(vals))
                vals = [0.0 if sd < 1e-12 else (v - m) / sd for v in vals]
            elif norm == "pct_max":
                mx = max(vals) if vals else 0.0
                vals = [0.0 if abs(mx) < 1e-12 else (v / mx) * 100.0 for v in vals]
            w = resolved.get(str(term.get("weight_param") or ""), float(term.get("weight", 1.0)))
            scale = float(term.get("scale", 1.0))
            offset = float(term.get("offset", 0.0))
            for i, v in enumerate(vals):
                raw_values[i] += ((v + offset) * scale) * w

    transform = spec.get("transform") or {}
    tkind = str(transform.get("kind") or "none")
    if kind == "rolling_regression" and tkind == "none":
        tkind = "rolling_slope"
    elif kind == "recovery_decay" and tkind == "none":
        tkind = "exponential_decay"

    if tkind == "rolling_mean":
        win = max(1, int(round(resolved.get(str(transform.get("window_param") or ""), float(transform.get("window") or 4)))))
        values = [sum(raw_values[max(0, i - win + 1) : i + 1]) / len(raw_values[max(0, i - win + 1) : i + 1]) for i in range(len(raw_values))]
    elif tkind == "rolling_slope":
        win = max(2, int(round(resolved.get(str(transform.get("window_param") or ""), float(transform.get("window") or 4)))))
        values = [_ols_slope(raw_values[max(0, i - win + 1) : i + 1]) for i in range(len(raw_values))]
    elif tkind == "ewma":
        alpha = min(1.0, max(0.01, resolved.get(str(transform.get("alpha_param") or ""), float(transform.get("alpha") or 0.35))))
        values = []
        prev = raw_values[0]
        for i, v in enumerate(raw_values):
            prev = v if i == 0 else alpha * v + (1.0 - alpha) * prev
            values.append(prev)
    elif tkind == "exponential_decay":
        hl = max(0.5, resolved.get(str(transform.get("half_life_param") or ""), float(transform.get("half_life_days") or 5.0)))
        step = {"week": 7.0, "session": 2.0, "date": 1.0}.get(str(spec.get("group_by") or "week"), 7.0)
        decay = math.exp(-math.log(2.0) * step / hl)
        values = []
        state = 0.0
        for v in raw_values:
            state = state * decay + v
            values.append(state)
    else:
        values = list(raw_values)

    cmin = transform.get("clamp_min")
    cmax = transform.get("clamp_max")
    zones = list(spec.get("zones") or [])
    series = []
    for b, v in zip(buckets, values):
        if cmin is not None:
            v = max(float(cmin), v)
        if cmax is not None:
            v = min(float(cmax), v)
        rv = round(v, 4)
        zone = None
        for z in zones:
            limit = resolved.get(str(z.get("max_param") or ""), z.get("max"))
            if limit is None or rv <= float(limit):
                zone = str(z["label"])
                break
        series.append({
            "x": b["x"],
            "date": b["date"],
            "week_index": b["week_index"],
            "value": rv,
            "label": zone,
            "zone": zone,
        })

    vals = [p["value"] for p in series]
    return {
        "definition_hash": definition_hash,
        "params_used": resolved,
        "series": series,
        "summary": {
            "points": float(len(series)),
            "latest": vals[-1],
            "mean": round(sum(vals) / len(vals), 4),
            "min": min(vals),
            "max": max(vals),
        },
        "sensitivity": _compute_sensitivity(spec, parameter_specs, resolved, frames, series) if include_sensitivity and parameter_specs else None,
        "row_counts": row_counts,
    }


def _compute_sensitivity(
    spec: dict[str, Any],
    parameter_specs: list[dict[str, Any]],
    baseline_params: dict[str, float],
    frames: dict[str, list[dict[str, Any]]],
    baseline_series: list[dict[str, Any]],
) -> dict[str, Any]:
    mins = [p["value"] for p in baseline_series]
    maxs = [p["value"] for p in baseline_series]
    for pspec in parameter_specs:
        name = str(pspec["name"])
        lo = float(pspec["min"])
        hi = float(pspec["max"])
        base_val = baseline_params.get(name, float(pspec["default"]))
        delta = abs(base_val) * 0.10 if abs(base_val) > 1e-6 else (hi - lo) * 0.10
        for sign in (-1.0, 1.0):
            trial = dict(baseline_params)
            trial[name] = min(hi, max(lo, base_val + sign * delta))
            res = evaluate_frame_spec(spec, parameter_specs, trial, frames, include_sensitivity=False)
            for idx, pt in enumerate(res["series"]):
                if idx < len(mins):
                    mins[idx] = min(mins[idx], pt["value"])
                    maxs[idx] = max(maxs[idx], pt["value"])
    band = []
    max_delta = 0.0
    spread_sum = 0.0
    for idx, pt in enumerate(baseline_series):
        spread = max(0.0, maxs[idx] - mins[idx])
        max_delta = max(max_delta, abs(maxs[idx] - pt["value"]), abs(pt["value"] - mins[idx]))
        spread_sum += spread
        band.append({
            "x": pt["x"],
            "baseline": round(pt["value"], 4),
            "min": round(mins[idx], 4),
            "max": round(maxs[idx], 4),
            "spread": round(spread, 4),
        })
    return {
        "perturbation_pct": 10.0,
        "max_delta": round(max_delta, 4),
        "mean_spread": round(spread_sum / len(band), 4) if band else 0.0,
        "band": band,
    }
