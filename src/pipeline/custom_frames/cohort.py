from __future__ import annotations

from typing import Any

MIN_EXACT_COHORT_SAMPLE = 25


def classify_dots_band(dots: float | None) -> str:
    if dots is None or dots <= 0:
        return "unranked"
    if dots < 300.0:
        return "<300"
    if dots < 350.0:
        return "300-350"
    if dots < 400.0:
        return "350-400"
    if dots < 450.0:
        return "400-450"
    if dots < 500.0:
        return "450-500"
    return "500+"


def _percentile_rank(values: list[float], target: float | None) -> float | None:
    if target is None or not values:
        return None
    below_or_equal = sum(1 for v in values if v <= target)
    return round((below_or_equal / len(values)) * 100.0, 2)


def compute_cohort_percentiles(
    cohort_rows: list[dict[str, Any]],
    athlete_profile: dict[str, Any],
) -> dict[str, Any]:
    sex = str(athlete_profile.get("sex") or "").strip().upper()
    equipment = str(athlete_profile.get("equipment") or "Raw").strip()
    weight_class = str(athlete_profile.get("weight_class") or "").strip()
    dots = athlete_profile.get("dots")
    dots_val = float(dots) if dots is not None else None
    dots_band = classify_dots_band(dots_val)

    if not cohort_rows:
        return {
            "status": "unavailable",
            "cohort_filters": {
                "sex": sex or None,
                "equipment": equipment,
                "weight_class": weight_class or None,
                "dots_band": dots_band,
            },
            "sample_size": 0,
            "fallback_broadened": False,
            "percentiles": {},
        }

    base_matched = [
        row
        for row in cohort_rows
        if (not sex or str(row.get("sex") or "").strip().upper() == sex)
        and (not equipment or str(row.get("equipment") or "").strip().lower() == equipment.lower())
        and (not weight_class or str(row.get("weight_class") or "").strip() == weight_class)
    ]

    exact_matched = [
        row
        for row in base_matched
        if dots_band == "unranked" or classify_dots_band(_safe_float(row.get("dots"))) == dots_band
    ]

    fallback_broadened = False
    selected = exact_matched
    if len(exact_matched) < MIN_EXACT_COHORT_SAMPLE and len(base_matched) > len(exact_matched):
        selected = base_matched
        fallback_broadened = True

    if not selected:
        return {
            "status": "no_matching_cohort",
            "cohort_filters": {
                "sex": sex or None,
                "equipment": equipment,
                "weight_class": weight_class or None,
                "dots_band": dots_band,
            },
            "sample_size": 0,
            "fallback_broadened": fallback_broadened,
            "percentiles": {},
        }

    metrics_map = {
        "squat_kg": _safe_float(athlete_profile.get("squat_kg")),
        "bench_kg": _safe_float(athlete_profile.get("bench_kg")),
        "deadlift_kg": _safe_float(athlete_profile.get("deadlift_kg")),
        "total_kg": _safe_float(athlete_profile.get("total_kg")),
        "dots": dots_val,
    }
    percentiles: dict[str, float | None] = {}
    cohort_medians: dict[str, float | None] = {}
    for field, target in metrics_map.items():
        vals = sorted(v for v in (_safe_float(r.get(field)) for r in selected) if v is not None)
        percentiles[field] = _percentile_rank(vals, target)
        cohort_medians[field] = round(vals[len(vals) // 2], 2) if vals else None

    return {
        "status": "ok",
        "cohort_filters": {
            "sex": sex or None,
            "equipment": equipment,
            "weight_class": weight_class or None,
            "dots_band": dots_band,
        },
        "sample_size": len(selected),
        "fallback_broadened": fallback_broadened,
        "percentiles": percentiles,
        "cohort_medians": cohort_medians,
    }


def compute_spark_cohort_percentiles(
    spark_df: Any,
    athlete_profile: dict[str, Any],
) -> dict[str, Any]:
    from pyspark.sql import functions as F

    sex = str(athlete_profile.get("sex") or "").strip().upper()
    equipment = str(athlete_profile.get("equipment") or "Raw").strip()
    weight_class = str(athlete_profile.get("weight_class") or "").strip()
    dots_val = _safe_float(athlete_profile.get("dots"))
    dots_band = classify_dots_band(dots_val)

    filtered = spark_df
    if sex:
        filtered = filtered.filter(F.upper(F.col("sex")) == sex)
    if equipment:
        filtered = filtered.filter(F.lower(F.col("equipment")) == equipment.lower())
    if weight_class:
        filtered = filtered.filter(F.col("weight_class") == weight_class)

    band_bounds = {
        "<300": (0.0, 300.0),
        "300-350": (300.0, 350.0),
        "350-400": (350.0, 400.0),
        "400-450": (400.0, 450.0),
        "450-500": (450.0, 500.0),
        "500+": (500.0, 10000.0),
    }

    fallback_broadened = False
    band_df = filtered
    if dots_band in band_bounds:
        low, high = band_bounds[dots_band]
        band_df = filtered.filter((F.col("dots") >= low) & (F.col("dots") < high))

    sample_size = band_df.count()
    active_df = band_df
    if sample_size < MIN_EXACT_COHORT_SAMPLE:
        broad_count = filtered.count()
        if broad_count > sample_size:
            active_df = filtered
            sample_size = broad_count
            fallback_broadened = True

    if sample_size == 0:
        return {
            "status": "no_matching_cohort",
            "cohort_filters": {
                "sex": sex or None,
                "equipment": equipment,
                "weight_class": weight_class or None,
                "dots_band": dots_band,
            },
            "sample_size": 0,
            "fallback_broadened": fallback_broadened,
            "percentiles": {},
        }

    metrics_map = {
        "squat_kg": _safe_float(athlete_profile.get("squat_kg")),
        "bench_kg": _safe_float(athlete_profile.get("bench_kg")),
        "deadlift_kg": _safe_float(athlete_profile.get("deadlift_kg")),
        "total_kg": _safe_float(athlete_profile.get("total_kg")),
        "dots": dots_val,
    }
    agg_exprs = []
    for field, target in metrics_map.items():
        if target is not None:
            agg_exprs.append(
                (F.avg(F.when(F.col(field) <= F.lit(target), 1.0).otherwise(0.0)) * 100.0).alias(f"pct_{field}")
            )
        agg_exprs.append(F.expr(f"percentile_approx({field}, 0.5)").alias(f"med_{field}"))

    row = active_df.agg(*agg_exprs).collect()[0].asDict()
    percentiles = {
        field: round(float(row[f"pct_{field}"]), 2) if row.get(f"pct_{field}") is not None else None
        for field in metrics_map
    }
    cohort_medians = {
        field: round(float(row[f"med_{field}"]), 2) if row.get(f"med_{field}") is not None else None
        for field in metrics_map
    }
    return {
        "status": "ok",
        "cohort_filters": {
            "sex": sex or None,
            "equipment": equipment,
            "weight_class": weight_class or None,
            "dots_band": dots_band,
        },
        "sample_size": int(sample_size),
        "fallback_broadened": fallback_broadened,
        "percentiles": percentiles,
        "cohort_medians": cohort_medians,
    }


def _safe_float(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None
