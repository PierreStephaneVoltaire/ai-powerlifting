from __future__ import annotations

import hashlib
import json
from typing import Any

if __package__:
    from .semantic import SCHEMA_VERSION
else:
    from semantic import SCHEMA_VERSION

INOL_SOURCE = """import math

def compute(frames, params):
    rows = frames["weekly_loads"].to_dicts()
    sets_rows = frames["sets"].to_dicts()
    stimulus = float(params["stimulus_multiplier"])
    cap_threshold = float(params["cap_threshold"])
    low_threshold = float(params["low_threshold"])
    intensity_floor = float(params["intensity_floor"])

    if rows:
        ordered = sorted(rows, key=lambda r: r.get("week_start") or "")
        series = []
        for row in ordered:
            raw_total = (
                float(row.get("raw_inol_squat") or 0.0)
                + float(row.get("raw_inol_bench") or 0.0)
                + float(row.get("raw_inol_deadlift") or 0.0)
            )
            adjusted = round((raw_total / 3.0) * stimulus, 4)
            if adjusted < low_threshold:
                zone = "low"
            elif adjusted > cap_threshold:
                zone = "high"
            else:
                zone = "optimal"
            series.append({
                "date": str(row.get("week_start") or ""),
                "value": adjusted,
                "zone": zone,
                "label": f"INOL {adjusted:.2f}",
            })
    else:
        by_week = {}
        max_by_lift = {}
        for row in sets_rows:
            if row.get("status") not in ("completed", None, ""):
                continue
            lift = str(row.get("lift") or "other")
            e1rm = float(row.get("e1rm_kg") or 0.0)
            if e1rm > max_by_lift.get(lift, 0.0):
                max_by_lift[lift] = e1rm
        for row in sets_rows:
            if row.get("status") not in ("completed", None, ""):
                continue
            week_key = str(row.get("session_date") or "")[:10]
            lift = str(row.get("lift") or "other")
            kg = float(row.get("kg") or 0.0)
            reps = float(row.get("reps") or 0.0)
            ref_max = max_by_lift.get(lift, 0.0)
            if ref_max <= 0.0 or kg <= 0.0 or reps <= 0.0:
                continue
            pct = kg / ref_max
            if pct < intensity_floor:
                continue
            denom = max(100.0 - min(pct * 100.0, 99.0), 1.0)
            inol_val = (reps / denom) * stimulus
            by_week[week_key] = by_week.get(week_key, 0.0) + inol_val
        series = []
        for date_key in sorted(by_week.keys()):
            val = round(by_week[date_key], 4)
            zone = "low" if val < low_threshold else ("high" if val > cap_threshold else "optimal")
            series.append({"date": date_key, "value": val, "zone": zone, "label": f"INOL {val:.2f}"})

    values = [point["value"] for point in series]
    mean_val = round(sum(values) / len(values), 4) if values else 0.0
    peak_val = round(max(values), 4) if values else 0.0
    high_weeks = sum(1 for point in series if point["zone"] == "high")
    return {
        "series": series,
        "summary": {
            "mean_inol": mean_val,
            "peak_inol": peak_val,
            "high_zone_weeks": high_weeks,
            "points": len(series),
        },
    }
"""

FATIGUE_INDEX_SOURCE = """import math

def compute(frames, params):
    rows = sorted(frames["weekly_loads"].to_dicts(), key=lambda r: r.get("week_start") or "")
    w_axial = float(params["axial_weight"])
    w_neural = float(params["neural_weight"])
    w_peripheral = float(params["peripheral_weight"])
    w_systemic = float(params["systemic_weight"])
    alert_threshold = float(params["alert_threshold"])
    weight_sum = max(w_axial + w_neural + w_peripheral + w_systemic, 1e-6)

    series = []
    for row in rows:
        axial = float(row.get("axial") or 0.0)
        neural = float(row.get("neural") or 0.0)
        peripheral = float(row.get("peripheral") or 0.0)
        systemic = float(row.get("systemic") or 0.0)
        weighted = (
            axial * w_axial
            + neural * w_neural
            + peripheral * w_peripheral
            + systemic * w_systemic
        ) / weight_sum
        score = round(min(max(weighted, 0.0), 1.5), 4)
        if score >= alert_threshold:
            zone = "red"
        elif score >= alert_threshold * 0.7:
            zone = "yellow"
        else:
            zone = "green"
        series.append({
            "date": str(row.get("week_start") or ""),
            "value": score,
            "zone": zone,
            "label": f"FI {score:.2f}",
        })

    values = [point["value"] for point in series]
    latest = values[-1] if values else 0.0
    mean_fi = round(sum(values) / len(values), 4) if values else 0.0
    red_weeks = sum(1 for point in series if point["zone"] == "red")
    return {
        "series": series,
        "summary": {
            "latest_fi": round(latest, 4),
            "mean_fi": mean_fi,
            "red_weeks": red_weeks,
            "points": len(series),
        },
    }
"""

READINESS_SOURCE = """import math

def compute(frames, params):
    weekly = sorted(frames["weekly_loads"].to_dicts(), key=lambda r: r.get("week_start") or "")
    sessions = frames["sessions"].to_dicts()
    tsb_weight = float(params["tsb_weight"])
    wellness_weight = float(params["wellness_weight"])
    fatigue_penalty = float(params["fatigue_penalty"])
    acwr_target = float(params["acwr_target"])

    wellness_by_week = {}
    for sess in sessions:
        date_key = str(sess.get("session_date") or "")[:10]
        w_val = sess.get("wellness_mean")
        if w_val is not None and date_key:
            wellness_by_week.setdefault(date_key[:7], []).append(float(w_val))

    series = []
    for row in weekly:
        week_start = str(row.get("week_start") or "")
        tsb = float(row.get("tsb") or 0.0)
        acwr = float(row.get("acwr") or 1.0)
        fi = float(row.get("fi_score") or 0.0)
        month_vals = wellness_by_week.get(week_start[:7], [])
        wellness = (sum(month_vals) / len(month_vals)) if month_vals else 3.5
        wellness_norm = (wellness - 1.0) / 4.0
        acwr_penalty = abs(acwr - acwr_target) * 18.0
        raw_score = (
            60.0
            + tsb * tsb_weight
            + (wellness_norm - 0.5) * 30.0 * wellness_weight
            - fi * 35.0 * fatigue_penalty
            - acwr_penalty
        )
        score = round(min(max(raw_score, 0.0), 100.0), 2)
        if score >= 70.0:
            zone = "green"
        elif score >= 45.0:
            zone = "yellow"
        else:
            zone = "red"
        series.append({
            "date": week_start,
            "value": score,
            "zone": zone,
            "label": f"Readiness {score:.1f}",
        })

    values = [point["value"] for point in series]
    return {
        "series": series,
        "summary": {
            "latest_readiness": values[-1] if values else 0.0,
            "mean_readiness": round(sum(values) / len(values), 2) if values else 0.0,
            "green_weeks": sum(1 for p in series if p["zone"] == "green"),
            "points": len(series),
        },
    }
"""

ROLLING_PROGRESSION_SOURCE = """import math

def compute(frames, params):
    sets_rows = frames["sets"].to_dicts()
    window_weeks = int(round(float(params["window_weeks"])))
    min_rpe = float(params["min_rpe"])
    deload_drop_pct = float(params["deload_drop_pct"])

    weekly_peak = {}
    for row in sets_rows:
        if row.get("status") not in ("completed", None, ""):
            continue
        rpe = row.get("rpe")
        if rpe is not None and float(rpe) < min_rpe:
            continue
        e1rm = float(row.get("e1rm_kg") or 0.0)
        if e1rm <= 0.0:
            continue
        week_idx = row.get("week_index")
        week_key = f"W{int(week_idx):03d}" if week_idx is not None else str(row.get("session_date") or "")[:10]
        if e1rm > weekly_peak.get(week_key, 0.0):
            weekly_peak[week_key] = e1rm

    ordered_keys = sorted(weekly_peak.keys())
    peaks = [weekly_peak[k] for k in ordered_keys]

    series = []
    for idx in range(len(ordered_keys)):
        start = max(0, idx - window_weeks + 1)
        win_vals = peaks[start : idx + 1]
        if len(win_vals) >= 2:
            rolling_med = sorted(win_vals)[len(win_vals) // 2]
            filtered = [
                (i, v)
                for i, v in enumerate(win_vals)
                if v >= rolling_med * (1.0 - deload_drop_pct)
            ]
        else:
            filtered = [(0, win_vals[0])]
        if len(filtered) < 2:
            slope = 0.0
        else:
            n = len(filtered)
            mean_x = sum(x for x, _ in filtered) / n
            mean_y = sum(y for _, y in filtered) / n
            num = sum((x - mean_x) * (y - mean_y) for x, y in filtered)
            den = sum((x - mean_x) ** 2 for x, _ in filtered)
            slope = round(num / den, 4) if den > 1e-9 else 0.0
        zone = "green" if slope > 0.25 else ("red" if slope < -0.25 else "yellow")
        series.append({
            "week": ordered_keys[idx],
            "date": ordered_keys[idx],
            "value": slope,
            "zone": zone,
            "label": f"{slope:+.2f} kg/wk",
        })

    values = [point["value"] for point in series]
    return {
        "series": series,
        "summary": {
            "latest_slope_kg_wk": values[-1] if values else 0.0,
            "mean_slope_kg_wk": round(sum(values) / len(values), 4) if values else 0.0,
            "peak_e1rm_kg": round(max(peaks), 2) if peaks else 0.0,
            "points": len(series),
        },
    }
"""

RECOVERY_DECAY_SOURCE = """import math

def compute(frames, params):
    rows = sorted(frames["weekly_loads"].to_dicts(), key=lambda r: r.get("week_start") or "")
    fitness_tau = float(params["fitness_tau_days"])
    fatigue_tau = float(params["fatigue_tau_days"])
    fatigue_gain = float(params["fatigue_gain"])

    decay_fit = math.exp(-7.0 / max(fitness_tau, 1.0))
    decay_fat = math.exp(-7.0 / max(fatigue_tau, 1.0))

    fitness = 0.0
    fatigue = 0.0
    series = []
    for row in rows:
        load = (
            float(row.get("systemic") or 0.0) * 0.6
            + float(row.get("neural") or 0.0) * 0.4
        )
        fitness = fitness * decay_fit + load * (1.0 - decay_fit)
        fatigue = fatigue * decay_fat + load * (1.0 - decay_fat)
        net_performance = round((fitness - fatigue_gain * fatigue) * 100.0, 3)
        if net_performance >= 0.0:
            zone = "green"
        elif net_performance >= -15.0:
            zone = "yellow"
        else:
            zone = "red"
        series.append({
            "date": str(row.get("week_start") or ""),
            "value": net_performance,
            "zone": zone,
            "label": f"Net {net_performance:+.1f}",
        })

    values = [point["value"] for point in series]
    return {
        "series": series,
        "summary": {
            "latest_net_readiness": values[-1] if values else 0.0,
            "min_net_readiness": min(values) if values else 0.0,
            "max_net_readiness": max(values) if values else 0.0,
            "points": len(series),
        },
    }
"""


def compute_definition_hash(
    source_code: str,
    parameters: list[dict[str, Any]],
    schema_version: str = SCHEMA_VERSION,
) -> str:
    canonical = json.dumps(
        {
            "schema_version": schema_version,
            "parameters": parameters,
            "source_code": source_code.strip(),
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _make_template(
    template_id: str,
    name: str,
    description: str,
    parameters: list[dict[str, Any]],
    source_code: str,
) -> dict[str, Any]:
    return {
        "id": template_id,
        "forked_from": template_id,
        "name": name,
        "description": description,
        "engine": "lambda_frame",
        "schema_version": SCHEMA_VERSION,
        "parameters": parameters,
        "source_code": source_code,
        "definition_hash": compute_definition_hash(source_code, parameters, SCHEMA_VERSION),
    }


BUILTIN_TEMPLATES: list[dict[str, Any]] = [
    _make_template(
        template_id="inol",
        name="Stimulus-Adjusted INOL",
        description="Weekly INOL scaled by athlete stimulus coefficient with configurable intensity floor and target thresholds.",
        parameters=[
            {"name": "stimulus_multiplier", "label": "Stimulus Multiplier", "default": 1.0, "min": 0.5, "max": 1.8, "step": 0.05, "unit": "x"},
            {"name": "intensity_floor", "label": "Intensity Floor", "default": 0.65, "min": 0.5, "max": 0.85, "step": 0.02, "unit": "%1RM"},
            {"name": "low_threshold", "label": "Low Zone Threshold", "default": 1.5, "min": 0.5, "max": 3.0, "step": 0.1, "unit": "INOL"},
            {"name": "cap_threshold", "label": "High Zone Cap", "default": 3.5, "min": 1.5, "max": 6.0, "step": 0.1, "unit": "INOL"},
        ],
        source_code=INOL_SOURCE,
    ),
    _make_template(
        template_id="fatigue_index",
        name="Weighted Fatigue Index",
        description="Four-dimension fatigue composite weighting axial, neural, peripheral, and systemic weekly stress.",
        parameters=[
            {"name": "axial_weight", "label": "Axial Weight", "default": 1.0, "min": 0.0, "max": 2.0, "step": 0.1, "unit": "wt"},
            {"name": "neural_weight", "label": "Neural Weight", "default": 1.2, "min": 0.0, "max": 2.0, "step": 0.1, "unit": "wt"},
            {"name": "peripheral_weight", "label": "Peripheral Weight", "default": 0.8, "min": 0.0, "max": 2.0, "step": 0.1, "unit": "wt"},
            {"name": "systemic_weight", "label": "Systemic Weight", "default": 1.0, "min": 0.0, "max": 2.0, "step": 0.1, "unit": "wt"},
            {"name": "alert_threshold", "label": "Alert Threshold", "default": 0.65, "min": 0.35, "max": 1.0, "step": 0.05, "unit": "score"},
        ],
        source_code=FATIGUE_INDEX_SOURCE,
    ),
    _make_template(
        template_id="readiness",
        name="Composite Readiness Score",
        description="Combines Training Stress Balance (TSB), ACWR deviation, fatigue score, and session wellness into a 0-100 readiness index.",
        parameters=[
            {"name": "tsb_weight", "label": "TSB Sensitivity", "default": 1.0, "min": 0.2, "max": 2.5, "step": 0.1, "unit": "pts"},
            {"name": "wellness_weight", "label": "Wellness Weight", "default": 1.0, "min": 0.0, "max": 2.0, "step": 0.1, "unit": "wt"},
            {"name": "fatigue_penalty", "label": "Fatigue Penalty", "default": 1.0, "min": 0.2, "max": 2.5, "step": 0.1, "unit": "wt"},
            {"name": "acwr_target", "label": "Target ACWR", "default": 1.05, "min": 0.8, "max": 1.35, "step": 0.05, "unit": "ratio"},
        ],
        source_code=READINESS_SOURCE,
    ),
    _make_template(
        template_id="rolling_progression",
        name="Rolling e1RM Progression",
        description="Rolling-window linear slope of weekly peak e1RM (kg/week) with automatic deload-drop filtering.",
        parameters=[
            {"name": "window_weeks", "label": "Rolling Window", "default": 4.0, "min": 2.0, "max": 12.0, "step": 1.0, "unit": "weeks"},
            {"name": "min_rpe", "label": "Minimum Set RPE", "default": 6.5, "min": 5.0, "max": 9.5, "step": 0.5, "unit": "RPE"},
            {"name": "deload_drop_pct", "label": "Deload Exclusion Drop", "default": 0.15, "min": 0.05, "max": 0.35, "step": 0.02, "unit": "ratio"},
        ],
        source_code=ROLLING_PROGRESSION_SOURCE,
    ),
    _make_template(
        template_id="recovery_decay",
        name="Custom Recovery Decay",
        description="Banister-style dual-exponential fitness-fatigue decay curve tuned by fitness and fatigue time constants.",
        parameters=[
            {"name": "fitness_tau_days", "label": "Fitness Decay Tau", "default": 35.0, "min": 14.0, "max": 60.0, "step": 1.0, "unit": "days"},
            {"name": "fatigue_tau_days", "label": "Fatigue Decay Tau", "default": 10.0, "min": 3.0, "max": 21.0, "step": 1.0, "unit": "days"},
            {"name": "fatigue_gain", "label": "Fatigue Gain Ratio", "default": 1.4, "min": 0.5, "max": 3.0, "step": 0.1, "unit": "x"},
        ],
        source_code=RECOVERY_DECAY_SOURCE,
    ),
]


def get_template(template_id: str) -> dict[str, Any] | None:
    for item in BUILTIN_TEMPLATES:
        if item["id"] == template_id:
            return item
    return None
