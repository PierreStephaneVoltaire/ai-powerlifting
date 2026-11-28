from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
from pathlib import Path
from typing import Any

SAFE_SEGMENT_RE = re.compile(r"^[A-Za-z0-9:_-]{1,128}$")
REPORT_SCHEMA_VERSION = "v1"

if __package__:
    from .cohort import compute_cohort_percentiles, compute_spark_cohort_percentiles
    from .validation import (
        HOLDOUT_WEEKS_DEFAULT,
        PRIOR_PERTURBATION_DELTA,
        build_weekly_outcomes,
        evaluate_rolling_origin,
        run_prior_sensitivity_sweep,
    )
else:
    from cohort import compute_cohort_percentiles, compute_spark_cohort_percentiles
    from validation import (
        HOLDOUT_WEEKS_DEFAULT,
        PRIOR_PERTURBATION_DELTA,
        build_weekly_outcomes,
        evaluate_rolling_origin,
        run_prior_sensitivity_sweep,
    )


def _import_lambda_runner():
    repo_root = Path(__file__).resolve().parents[2]
    lambda_dir = repo_root / "src" / "lambda" / "custom-frame-runner"
    if str(lambda_dir) not in sys.path:
        sys.path.insert(0, str(lambda_dir))
    import runner as lambda_runner
    return lambda_runner


def build_report_card_s3_uri(data_bucket: str, athlete_pk: str, job_id: str) -> str:
    bucket = data_bucket.strip().strip("/")
    if not bucket or "/" in bucket:
        raise ValueError("Invalid data_bucket")
    if not SAFE_SEGMENT_RE.match(athlete_pk):
        raise ValueError("Invalid athlete_pk segment")
    if not SAFE_SEGMENT_RE.match(job_id):
        raise ValueError("Invalid job_id segment")
    return f"s3://{bucket}/custom-frames-output/{athlete_pk}/{job_id}/report_card.json"


def _derive_verdict(
    rolling_result: dict[str, Any],
    prior_sensitivity: dict[str, Any],
) -> dict[str, Any]:
    e1rm = rolling_result["outcomes"]["delta_e1rm_pct"]
    holdout_rho = e1rm.get("holdout_spearman_rho")
    overall_rho = e1rm.get("spearman_rho")
    hit_rate = e1rm.get("holdout_hit_rate") or e1rm.get("next_week_hit_rate")
    stability = prior_sensitivity.get("stability_grade", "unknown")

    if e1rm.get("status") != "ok":
        grade = "insufficient_data"
        summary = "Insufficient weekly history to validate predictive signal on holdout weeks."
    elif (holdout_rho is not None and abs(holdout_rho) >= 0.25) and stability != "sensitive":
        grade = "promising"
        summary = "Metric demonstrates measurable holdout rank association with next-week e1RM changes and stable prior sensitivity."
    elif overall_rho is not None and abs(overall_rho) >= 0.15:
        grade = "weak_signal"
        summary = "Metric shows modest historical association; monitor holdout drift before adopting for training adjustments."
    else:
        grade = "noisy"
        summary = "No consistent next-week predictive association detected on holdout split."

    return {
        "grade": grade,
        "summary": summary,
        "holdout_spearman_rho": holdout_rho,
        "next_week_hit_rate": hit_rate,
        "stability_grade": stability,
    }


def _extract_athlete_profile(
    frames: dict[str, list[dict[str, Any]]],
    explicit_profile: dict[str, Any] | None = None,
) -> dict[str, Any]:
    profile = dict(explicit_profile or {})
    comps = frames.get("competitions") or []
    if comps:
        latest = sorted(comps, key=lambda c: str(c.get("comp_date") or ""))[-1]
        for key in ("squat_kg", "bench_kg", "deadlift_kg", "total_kg", "dots"):
            profile.setdefault(key, latest.get(key))
    return profile


def build_report_card(
    athlete_pk: str,
    job_id: str,
    definition: dict[str, Any],
    frames: dict[str, list[dict[str, Any]]],
    params: dict[str, Any] | None = None,
    holdout_weeks: int = HOLDOUT_WEEKS_DEFAULT,
    prior_delta: float = PRIOR_PERTURBATION_DELTA,
    cohort_comparison: dict[str, Any] | None = None,
    rpe_table: str = "tuscherer",
) -> dict[str, Any]:
    lambda_runner = _import_lambda_runner()
    source_code = definition["source_code"]
    parameter_specs = definition.get("parameters") or definition.get("parameter_specs") or []
    schema_version = str(definition.get("schema_version") or "v1")

    def execute_series(target_frames: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
        result = lambda_runner.execute_frame(
            {
                "source_code": source_code,
                "parameter_specs": parameter_specs,
                "params": params or {},
                "frames": target_frames,
                "schema_version": schema_version,
                "include_sensitivity": False,
            }
        )
        return result["series"]

    base_execution = lambda_runner.execute_frame(
        {
            "source_code": source_code,
            "parameter_specs": parameter_specs,
            "params": params or {},
            "frames": frames,
            "schema_version": schema_version,
            "include_sensitivity": True,
        }
    )
    weekly_outcomes = build_weekly_outcomes(frames)
    rolling = evaluate_rolling_origin(
        base_execution["series"],
        weekly_outcomes,
        holdout_weeks=holdout_weeks,
    )
    prior_sensitivity = run_prior_sensitivity_sweep(
        execute_series,
        frames,
        weekly_outcomes,
        base_execution["series"],
        holdout_weeks=holdout_weeks,
        delta=prior_delta,
    )
    verdict = _derive_verdict(rolling, prior_sensitivity)

    return {
        "report_schema_version": REPORT_SCHEMA_VERSION,
        "schema_version": schema_version,
        "job_id": job_id,
        "athlete_pk": athlete_pk,
        "metric_id": definition.get("metric_id") or definition.get("id") or "custom",
        "version": int(definition.get("version") or 1),
        "definition_hash": base_execution["definition_hash"],
        "rpe_table": rpe_table,
        "params_used": base_execution["params_used"],
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "holdout_split": rolling["holdout_split"],
        "outcomes": rolling["outcomes"],
        "prior_sensitivity": prior_sensitivity,
        "parameter_sensitivity": base_execution["sensitivity"],
        "cohort_comparison": cohort_comparison
        or {"status": "skipped", "sample_size": 0, "percentiles": {}},
        "verdict": verdict,
        "row_counts": base_execution["row_counts"],
    }


def run_local_backtest(
    athlete_pk: str,
    job_id: str,
    definition: dict[str, Any],
    frames: dict[str, list[dict[str, Any]]],
    params: dict[str, Any] | None = None,
    cohort_rows: list[dict[str, Any]] | None = None,
    athlete_profile: dict[str, Any] | None = None,
    holdout_weeks: int = HOLDOUT_WEEKS_DEFAULT,
    prior_delta: float = PRIOR_PERTURBATION_DELTA,
    rpe_table: str = "tuscherer",
) -> dict[str, Any]:
    cohort_result = None
    if cohort_rows is not None:
        merged_profile = _extract_athlete_profile(frames, athlete_profile)
        cohort_result = compute_cohort_percentiles(cohort_rows, merged_profile)
    return build_report_card(
        athlete_pk=athlete_pk,
        job_id=job_id,
        definition=definition,
        frames=frames,
        params=params,
        holdout_weeks=holdout_weeks,
        prior_delta=prior_delta,
        cohort_comparison=cohort_result,
        rpe_table=rpe_table,
    )


def _load_spark_semantic_slice(spark: Any, input_uri: str) -> dict[str, list[dict[str, Any]]]:
    cleaned = input_uri.rstrip("/")
    if cleaned.endswith(".json"):
        text = "\n".join(row.value for row in spark.read.text(cleaned).collect())
        return json.loads(text)
    tables = ("sets", "sessions", "weekly_loads", "competitions", "glossary_versions")
    result: dict[str, list[dict[str, Any]]] = {}
    for table in tables:
        table_path = f"{cleaned}/{table}"
        try:
            df = spark.read.parquet(table_path)
            result[table] = [row.asDict(recursive=True) for row in df.collect()]
        except Exception:
            result[table] = []
    return result


def _write_report_card_s3(output_uri: str, report_card: dict[str, Any]) -> None:
    import boto3

    without_scheme = output_uri.removeprefix("s3://")
    bucket, key = without_scheme.split("/", 1)
    client = boto3.client("s3")
    client.put_object(
        Bucket=bucket,
        Key=key,
        Body=json.dumps(report_card, indent=2).encode("utf-8"),
        ContentType="application/json",
    )


def run_spark_job(args: argparse.Namespace) -> dict[str, Any]:
    from pyspark.sql import SparkSession

    spark = SparkSession.builder.appName(f"nolift-custom-frame-backtest-{args.job_id}").getOrCreate()
    try:
        def_text = "\n".join(row.value for row in spark.read.text(args.definition_uri).collect())
        definition_payload = json.loads(def_text)
        frames = _load_spark_semantic_slice(spark, args.input_uri)

        cohort_result = None
        if args.cohort_parquet_uri:
            cohort_df = spark.read.parquet(args.cohort_parquet_uri)
            athlete_profile = _extract_athlete_profile(
                frames,
                definition_payload.get("athlete_profile"),
            )
            cohort_result = compute_spark_cohort_percentiles(cohort_df, athlete_profile)

        report_card = build_report_card(
            athlete_pk=args.athlete_pk,
            job_id=args.job_id,
            definition=definition_payload.get("definition", definition_payload),
            frames=frames,
            params=definition_payload.get("params"),
            holdout_weeks=args.holdout_weeks,
            prior_delta=args.prior_delta,
            cohort_comparison=cohort_result,
            rpe_table=definition_payload.get("rpe_table", "tuscherer"),
        )
        output_uri = build_report_card_s3_uri(args.output_bucket, args.athlete_pk, args.job_id)
        report_card["output_uri"] = output_uri
        _write_report_card_s3(output_uri, report_card)
        return report_card
    finally:
        spark.stop()


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="custom-frames-backtest")
    parser.add_argument("--athlete-pk", required=True)
    parser.add_argument("--job-id", required=True)
    parser.add_argument("--input-uri", required=True)
    parser.add_argument("--definition-uri", required=True)
    parser.add_argument("--output-bucket", required=True)
    parser.add_argument("--cohort-parquet-uri", default=None)
    parser.add_argument("--holdout-weeks", type=int, default=HOLDOUT_WEEKS_DEFAULT)
    parser.add_argument("--prior-delta", type=float, default=PRIOR_PERTURBATION_DELTA)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    run_spark_job(args)


if __name__ == "__main__":
    main()
