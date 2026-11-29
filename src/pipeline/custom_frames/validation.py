from __future__ import annotations

import copy
import math
from typing import Any, Callable

HOLDOUT_WEEKS_DEFAULT = 20
MIN_TRAIN_WEEKS = 8
PRIOR_PERTURBATION_DELTA = 0.15


def average_ranks(values: list[float]) -> list[float]:
    indexed = sorted(enumerate(values), key=lambda pair: pair[1])
    ranks = [0.0] * len(values)
    i = 0
    while i < len(indexed):
        j = i
        while j + 1 < len(indexed) and indexed[j + 1][1] == indexed[i][1]:
            j += 1
        avg = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            ranks[indexed[k][0]] = avg
        i = j + 1
    return ranks


def pearson_corr(xs: list[float], ys: list[float]) -> float | None:
    if len(xs) < 3 or len(xs) != len(ys):
        return None
    n = len(xs)
    mean_x = sum(xs) / n
    mean_y = sum(ys) / n
    num = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys))
    den_x = math.sqrt(sum((x - mean_x) ** 2 for x in xs))
    den_y = math.sqrt(sum((y - mean_y) ** 2 for y in ys))
    if den_x <= 1e-12 or den_y <= 1e-12:
        return None
    return num / (den_x * den_y)


def spearman_corr(xs: list[float], ys: list[float]) -> float | None:
    if len(xs) < 3 or len(xs) != len(ys):
        return None
    return pearson_corr(average_ranks(xs), average_ranks(ys))


def split_time_blocked_holdout(
    ordered_keys: list[str],
    holdout_weeks: int = HOLDOUT_WEEKS_DEFAULT,
    min_train_weeks: int = MIN_TRAIN_WEEKS,
) -> dict[str, Any]:
    total = len(ordered_keys)
    if total < 6:
        return {
            "status": "insufficient_data",
            "total_weeks": total,
            "requested_holdout_weeks": holdout_weeks,
            "train_keys": ordered_keys,
            "holdout_keys": [],
            "train_weeks": total,
            "holdout_weeks": 0,
            "holdout_start": None,
            "holdout_end": None,
            "holdout_warning": "Fewer than 6 weekly observations; rolling-origin holdout cannot be scored reliably.",
        }

    if total >= min_train_weeks + holdout_weeks:
        actual_holdout = holdout_weeks
        warning = None
    else:
        actual_holdout = max(3, min(holdout_weeks, total // 3))
        warning = (
            f"Only {total} weekly observations available (need {min_train_weeks + holdout_weeks} "
            f"for full {holdout_weeks}-week holdout); evaluated on latest {actual_holdout}-week holdout."
        )

    split_idx = total - actual_holdout
    train_keys = ordered_keys[:split_idx]
    holdout_keys = ordered_keys[split_idx:]
    return {
        "status": "ok",
        "total_weeks": total,
        "requested_holdout_weeks": holdout_weeks,
        "train_keys": train_keys,
        "holdout_keys": holdout_keys,
        "train_weeks": len(train_keys),
        "holdout_weeks": len(holdout_keys),
        "holdout_start": holdout_keys[0] if holdout_keys else None,
        "holdout_end": holdout_keys[-1] if holdout_keys else None,
        "holdout_warning": warning,
    }


def _week_key_from_row(row: dict[str, Any]) -> str | None:
    if row.get("week_start"):
        return str(row["week_start"])[:10]
    if row.get("session_date"):
        return str(row["session_date"])[:10]
    if row.get("week_index") is not None:
        return f"W{int(row['week_index']):03d}"
    return None


def build_weekly_outcomes(frames: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    sets_rows = frames.get("sets") or []
    sessions_rows = frames.get("sessions") or []

    grouped_sets: dict[str, list[dict[str, Any]]] = {}
    for row in sets_rows:
        key = _week_key_from_row(row)
        if key:
            grouped_sets.setdefault(key, []).append(row)

    session_rpe_by_key: dict[str, list[float]] = {}
    for sess in sessions_rows:
        key = _week_key_from_row(sess)
        rpe = sess.get("session_rpe")
        if key and rpe is not None:
            session_rpe_by_key.setdefault(key, []).append(float(rpe))

    ordered_keys = sorted(set(grouped_sets.keys()) | set(session_rpe_by_key.keys()))
    raw_weeks: list[dict[str, Any]] = []
    for key in ordered_keys:
        week_sets = grouped_sets.get(key, [])
        completed_e1rms = [
            float(s["e1rm_kg"])
            for s in week_sets
            if s.get("status") not in ("failed", "skipped") and s.get("e1rm_kg") is not None and float(s["e1rm_kg"]) > 0
        ]
        peak_e1rm = max(completed_e1rms) if completed_e1rms else None
        rpes = [float(s["rpe"]) for s in week_sets if s.get("rpe") is not None]
        if not rpes:
            rpes = session_rpe_by_key.get(key, [])
        mean_rpe = (sum(rpes) / len(rpes)) if rpes else None
        attempted = [s for s in week_sets if s.get("status") in ("completed", "failed", None, "")]
        failed = [s for s in attempted if s.get("status") == "failed"]
        failed_rate = (len(failed) / len(attempted)) if attempted else 0.0
        raw_weeks.append(
            {
                "key": key,
                "peak_e1rm": peak_e1rm,
                "mean_rpe": mean_rpe,
                "failed_set_rate": round(failed_rate, 4),
            }
        )

    outcomes: list[dict[str, Any]] = []
    for idx in range(len(raw_weeks) - 1):
        curr = raw_weeks[idx]
        nxt = raw_weeks[idx + 1]
        delta_e1rm_pct = None
        if curr["peak_e1rm"] and nxt["peak_e1rm"] and curr["peak_e1rm"] > 0:
            delta_e1rm_pct = round((nxt["peak_e1rm"] - curr["peak_e1rm"]) / curr["peak_e1rm"], 6)
        rpe_drift = None
        if curr["mean_rpe"] is not None and nxt["mean_rpe"] is not None:
            rpe_drift = round(nxt["mean_rpe"] - curr["mean_rpe"], 4)
        outcomes.append(
            {
                "key": curr["key"],
                "next_key": nxt["key"],
                "next_delta_e1rm_pct": delta_e1rm_pct,
                "next_rpe_drift": rpe_drift,
                "next_failed_set_rate": nxt["failed_set_rate"],
            }
        )
    return outcomes


def _score_target(
    aligned: list[tuple[str, float, float]],
    holdout_set: set[str],
    positive_is_favorable: bool = True,
) -> dict[str, Any]:
    if len(aligned) < 4:
        return {
            "status": "insufficient_data",
            "sample_size": len(aligned),
            "holdout_sample_size": 0,
            "spearman_rho": None,
            "pearson_r": None,
            "train_spearman_rho": None,
            "holdout_spearman_rho": None,
            "calibration_drift": None,
            "next_week_hit_rate": None,
            "holdout_hit_rate": None,
        }

    all_x = [row[1] for row in aligned]
    all_y = [row[2] for row in aligned]
    train_rows = [row for row in aligned if row[0] not in holdout_set]
    holdout_rows = [row for row in aligned if row[0] in holdout_set]

    overall_rho = spearman_corr(all_x, all_y)
    overall_r = pearson_corr(all_x, all_y)
    train_rho = spearman_corr([r[1] for r in train_rows], [r[2] for r in train_rows])
    holdout_rho = spearman_corr([r[1] for r in holdout_rows], [r[2] for r in holdout_rows])

    hits_total = 0
    scored_total = 0
    hits_holdout = 0
    scored_holdout = 0
    for idx in range(2, len(aligned)):
        prefix_x = sorted(row[1] for row in aligned[: idx + 1])
        running_median = prefix_x[len(prefix_x) // 2]
        key, metric_val, outcome_val = aligned[idx]
        predicted_high = metric_val >= running_median
        outcome_high = outcome_val >= 0.0 if positive_is_favorable else outcome_val > 0.0
        is_hit = predicted_high == outcome_high
        scored_total += 1
        if is_hit:
            hits_total += 1
        if key in holdout_set:
            scored_holdout += 1
            if is_hit:
                hits_holdout += 1

    drift = None
    if train_rho is not None and holdout_rho is not None:
        drift = round(abs(train_rho - holdout_rho), 4)

    return {
        "status": "ok",
        "sample_size": len(aligned),
        "holdout_sample_size": len(holdout_rows),
        "spearman_rho": round(overall_rho, 4) if overall_rho is not None else None,
        "pearson_r": round(overall_r, 4) if overall_r is not None else None,
        "train_spearman_rho": round(train_rho, 4) if train_rho is not None else None,
        "holdout_spearman_rho": round(holdout_rho, 4) if holdout_rho is not None else None,
        "calibration_drift": drift,
        "next_week_hit_rate": round(hits_total / scored_total, 4) if scored_total else None,
        "holdout_hit_rate": round(hits_holdout / scored_holdout, 4) if scored_holdout else None,
    }


def evaluate_rolling_origin(
    metric_series: list[dict[str, Any]],
    weekly_outcomes: list[dict[str, Any]],
    holdout_weeks: int = HOLDOUT_WEEKS_DEFAULT,
) -> dict[str, Any]:
    outcome_by_key = {row["key"]: row for row in weekly_outcomes}
    ordered_keys: list[str] = []
    metric_by_key: dict[str, float] = {}
    for point in metric_series:
        key = str(point.get("date") or point.get("week") or "")
        if not key or key not in outcome_by_key:
            continue
        if key not in metric_by_key:
            ordered_keys.append(key)
        metric_by_key[key] = float(point["value"])

    ordered_keys = sorted(ordered_keys)
    split = split_time_blocked_holdout(ordered_keys, holdout_weeks=holdout_weeks)
    holdout_set = set(split["holdout_keys"])

    e1rm_aligned = [
        (k, metric_by_key[k], float(outcome_by_key[k]["next_delta_e1rm_pct"]))
        for k in ordered_keys
        if outcome_by_key[k]["next_delta_e1rm_pct"] is not None
    ]
    rpe_aligned = [
        (k, metric_by_key[k], float(outcome_by_key[k]["next_rpe_drift"]))
        for k in ordered_keys
        if outcome_by_key[k]["next_rpe_drift"] is not None
    ]
    failed_aligned = [
        (k, metric_by_key[k], float(outcome_by_key[k]["next_failed_set_rate"]))
        for k in ordered_keys
        if outcome_by_key[k]["next_failed_set_rate"] is not None
    ]

    return {
        "holdout_split": {
            "status": split["status"],
            "total_weeks": split["total_weeks"],
            "requested_holdout_weeks": split["requested_holdout_weeks"],
            "train_weeks": split["train_weeks"],
            "holdout_weeks": split["holdout_weeks"],
            "holdout_start": split["holdout_start"],
            "holdout_end": split["holdout_end"],
            "holdout_warning": split["holdout_warning"],
        },
        "outcomes": {
            "delta_e1rm_pct": _score_target(e1rm_aligned, holdout_set, positive_is_favorable=True),
            "rpe_drift": _score_target(rpe_aligned, holdout_set, positive_is_favorable=False),
            "failed_set_rate": _score_target(failed_aligned, holdout_set, positive_is_favorable=False),
        },
    }


def perturb_glossary_priors(
    frames: dict[str, list[dict[str, Any]]],
    shift: float,
) -> dict[str, list[dict[str, Any]]]:
    perturbed = copy.deepcopy(frames)
    dimensions = ("axial", "neural", "peripheral", "systemic")
    for row in perturbed.get("glossary_versions", []):
        for dim in dimensions:
            if row.get(dim) is not None:
                row[dim] = round(min(max(float(row[dim]) + shift, 0.0), 1.5), 4)
    for row in perturbed.get("weekly_loads", []):
        for dim in dimensions:
            if row.get(dim) is not None:
                row[dim] = round(min(max(float(row[dim]) + shift, 0.0), 1.5), 4)
        if row.get("fi_score") is not None:
            row["fi_score"] = round(min(max(float(row["fi_score"]) + shift * 0.5, 0.0), 1.5), 4)
    return perturbed


def run_prior_sensitivity_sweep(
    execute_series_fn: Callable[[dict[str, list[dict[str, Any]]]], list[dict[str, Any]]],
    frames: dict[str, list[dict[str, Any]]],
    weekly_outcomes: list[dict[str, Any]],
    base_series: list[dict[str, Any]],
    holdout_weeks: int = HOLDOUT_WEEKS_DEFAULT,
    delta: float = PRIOR_PERTURBATION_DELTA,
) -> dict[str, Any]:
    shifts = (-delta, 0.0, delta)
    rhos: list[float] = []
    hit_rates: list[float] = []
    max_series_shift = 0.0
    runs: list[dict[str, Any]] = []

    for shift in shifts:
        candidate_frames = frames if shift == 0.0 else perturb_glossary_priors(frames, shift)
        candidate_series = base_series if shift == 0.0 else execute_series_fn(candidate_frames)
        eval_res = evaluate_rolling_origin(candidate_series, weekly_outcomes, holdout_weeks=holdout_weeks)
        e1rm_metrics = eval_res["outcomes"]["delta_e1rm_pct"]
        rho = e1rm_metrics.get("spearman_rho")
        hit = e1rm_metrics.get("next_week_hit_rate")
        if rho is not None:
            rhos.append(rho)
        if hit is not None:
            hit_rates.append(hit)
        if shift != 0.0 and len(candidate_series) == len(base_series):
            for base_pt, pert_pt in zip(base_series, candidate_series):
                diff = abs(float(pert_pt["value"]) - float(base_pt["value"]))
                if diff > max_series_shift:
                    max_series_shift = diff
        runs.append(
            {
                "prior_shift": round(shift, 3),
                "spearman_rho": rho,
                "next_week_hit_rate": hit,
            }
        )

    rho_spread = round(max(rhos) - min(rhos), 4) if len(rhos) >= 2 else 0.0
    hit_spread = round(max(hit_rates) - min(hit_rates), 4) if len(hit_rates) >= 2 else 0.0
    if rho_spread <= 0.08:
        stability_grade = "stable"
    elif rho_spread <= 0.18:
        stability_grade = "moderate"
    else:
        stability_grade = "sensitive"

    return {
        "delta": delta,
        "runs": runs,
        "min_spearman_rho": round(min(rhos), 4) if rhos else None,
        "max_spearman_rho": round(max(rhos), 4) if rhos else None,
        "rho_spread": rho_spread,
        "hit_rate_spread": hit_spread,
        "max_series_shift": round(max_series_shift, 4),
        "stability_grade": stability_grade,
    }
