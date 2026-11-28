from __future__ import annotations

from typing import Any

try:
    import polars as pl
except ImportError:
    pl = None

SCHEMA_VERSION = "v1"
MAX_ROWS_PER_TABLE = 25000

SEMANTIC_SCHEMA_V1: dict[str, dict[str, str]] = {
    "sets": {
        "session_date": "string",
        "week_index": "int",
        "block_id": "string",
        "lift": "string",
        "exercise_name": "string",
        "kg": "float",
        "reps": "int",
        "rpe": "float",
        "status": "string",
        "e1rm_kg": "float",
        "rpe_table": "string",
    },
    "sessions": {
        "session_id": "string",
        "session_date": "string",
        "week_index": "int",
        "block_id": "string",
        "phase_name": "string",
        "session_rpe": "float",
        "body_weight_kg": "float",
        "wellness_mean": "float",
        "completed": "bool",
    },
    "weekly_loads": {
        "week_start": "string",
        "axial": "float",
        "neural": "float",
        "peripheral": "float",
        "systemic": "float",
        "raw_inol_squat": "float",
        "raw_inol_bench": "float",
        "raw_inol_deadlift": "float",
        "fi_score": "float",
        "tsb": "float",
        "acwr": "float",
    },
    "competitions": {
        "comp_date": "string",
        "squat_kg": "float",
        "bench_kg": "float",
        "deadlift_kg": "float",
        "total_kg": "float",
        "bw_kg": "float",
        "dots": "float",
        "exclude_from_calibration": "bool",
    },
    "glossary_versions": {
        "exercise_name": "string",
        "effective_from": "string",
        "effective_to": "string",
        "axial": "float",
        "neural": "float",
        "peripheral": "float",
        "systemic": "float",
        "lift_transfer": "json",
    },
}


class SchemaValidationError(ValueError):
    pass


class FrameTable:
    def __init__(self, columns: list[str], rows: list[dict[str, Any]]) -> None:
        self._columns = list(columns)
        self._rows = [dict(row) for row in rows]

    @property
    def columns(self) -> list[str]:
        return list(self._columns)

    @property
    def height(self) -> int:
        return len(self._rows)

    def __len__(self) -> int:
        return len(self._rows)

    def to_dicts(self) -> list[dict[str, Any]]:
        return [dict(row) for row in self._rows]

    def rows(self) -> list[tuple[Any, ...]]:
        return [tuple(row.get(col) for col in self._columns) for row in self._rows]

    def get_column(self, name: str) -> list[Any]:
        if name not in self._columns:
            raise KeyError(f"Unknown column: {name}")
        return [row.get(name) for row in self._rows]

    def sort(self, by: str, descending: bool = False) -> FrameTable:
        if by not in self._columns:
            raise KeyError(f"Unknown column: {by}")
        ordered = sorted(
            self._rows,
            key=lambda row: (row.get(by) is None, row.get(by)),
            reverse=descending,
        )
        return FrameTable(self._columns, ordered)


def _coerce_value(value: Any, col_type: str) -> Any:
    if value is None:
        return None
    if col_type == "string":
        return str(value)
    if col_type == "int":
        if isinstance(value, bool):
            raise SchemaValidationError("Boolean value cannot be coerced to int")
        return int(float(value))
    if col_type == "float":
        if isinstance(value, bool):
            raise SchemaValidationError("Boolean value cannot be coerced to float")
        return float(value)
    if col_type == "bool":
        if isinstance(value, bool):
            return value
        if isinstance(value, str):
            lowered = value.strip().lower()
            if lowered in ("true", "1", "yes"):
                return True
            if lowered in ("false", "0", "no"):
                return False
        return bool(value)
    if col_type == "json":
        if isinstance(value, (dict, list, str, int, float, bool)):
            return value
        return str(value)
    return value


def _normalize_table_rows(table_name: str, raw_rows: Any) -> list[dict[str, Any]]:
    schema = SEMANTIC_SCHEMA_V1[table_name]
    if raw_rows is None:
        return []
    if not isinstance(raw_rows, list):
        raise SchemaValidationError(f"Table '{table_name}' must be a list of records")
    if len(raw_rows) > MAX_ROWS_PER_TABLE:
        raise SchemaValidationError(
            f"Table '{table_name}' exceeds max row limit ({MAX_ROWS_PER_TABLE})"
        )
    normalized: list[dict[str, Any]] = []
    for idx, row in enumerate(raw_rows):
        if not isinstance(row, dict):
            raise SchemaValidationError(f"Table '{table_name}' row {idx} must be an object")
        record: dict[str, Any] = {}
        for col_name, col_type in schema.items():
            try:
                record[col_name] = _coerce_value(row.get(col_name), col_type)
            except (TypeError, ValueError) as exc:
                raise SchemaValidationError(
                    f"Table '{table_name}' row {idx} column '{col_name}' invalid: {exc}"
                ) from exc
        normalized.append(record)
    return normalized


def _build_frame(table_name: str, rows: list[dict[str, Any]]) -> Any:
    columns = list(SEMANTIC_SCHEMA_V1[table_name].keys())
    if pl is None:
        return FrameTable(columns, rows)
    if not rows:
        return pl.DataFrame({col: [] for col in columns})
    return pl.DataFrame(rows)


def normalize_semantic_frames(
    raw_frames: dict[str, Any] | None,
    schema_version: str = SCHEMA_VERSION,
) -> tuple[dict[str, Any], dict[str, list[dict[str, Any]]], dict[str, int]]:
    if schema_version != SCHEMA_VERSION:
        raise SchemaValidationError(f"Unsupported schema_version '{schema_version}'")
    source = raw_frames or {}
    if not isinstance(source, dict):
        raise SchemaValidationError("frames payload must be an object")
    unknown = set(source.keys()) - set(SEMANTIC_SCHEMA_V1.keys())
    if unknown:
        raise SchemaValidationError(f"Unknown semantic tables: {sorted(unknown)}")
    normalized_rows: dict[str, list[dict[str, Any]]] = {}
    frames: dict[str, Any] = {}
    row_counts: dict[str, int] = {}
    for table_name in SEMANTIC_SCHEMA_V1:
        rows = _normalize_table_rows(table_name, source.get(table_name, []))
        normalized_rows[table_name] = rows
        frames[table_name] = _build_frame(table_name, rows)
        row_counts[table_name] = len(rows)
    return frames, normalized_rows, row_counts


def describe_semantic_schema() -> dict[str, Any]:
    return {
        "schema_version": SCHEMA_VERSION,
        "max_rows_per_table": MAX_ROWS_PER_TABLE,
        "tables": {
            table_name: [
                {"name": col_name, "type": col_type}
                for col_name, col_type in columns.items()
            ]
            for table_name, columns in SEMANTIC_SCHEMA_V1.items()
        },
    }
