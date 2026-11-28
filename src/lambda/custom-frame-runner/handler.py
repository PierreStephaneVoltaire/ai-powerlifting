from __future__ import annotations

import json
from typing import Any

if __package__:
    from .runner import (
        FrameOutputError,
        OutputLimitError,
        ParameterValidationError,
        execute_frame,
    )
    from .sandbox import SandboxViolationError
    from .semantic import SchemaValidationError
else:
    from runner import (
        FrameOutputError,
        OutputLimitError,
        ParameterValidationError,
        execute_frame,
    )
    from sandbox import SandboxViolationError
    from semantic import SchemaValidationError


def _extract_payload(event: Any) -> dict[str, Any]:
    if isinstance(event, dict) and "body" in event and isinstance(event["body"], str):
        parsed = json.loads(event["body"])
        if not isinstance(parsed, dict):
            raise SchemaValidationError("Event body must decode to a JSON object")
        return parsed
    if isinstance(event, dict):
        return event
    raise SchemaValidationError("Event must be a JSON object")


def lambda_handler(event: Any, _context: Any = None) -> dict[str, Any]:
    try:
        payload = _extract_payload(event)
        result = execute_frame(payload)
        return {"statusCode": 200, "data": result, "error": None}
    except SandboxViolationError as exc:
        return {"statusCode": 400, "data": None, "error": {"code": "SANDBOX_VIOLATION", "message": str(exc)}}
    except ParameterValidationError as exc:
        return {"statusCode": 400, "data": None, "error": {"code": "INVALID_PARAMETERS", "message": str(exc)}}
    except SchemaValidationError as exc:
        return {"statusCode": 400, "data": None, "error": {"code": "SCHEMA_ERROR", "message": str(exc)}}
    except OutputLimitError as exc:
        return {"statusCode": 413, "data": None, "error": {"code": "OUTPUT_LIMIT_EXCEEDED", "message": str(exc)}}
    except FrameOutputError as exc:
        return {"statusCode": 422, "data": None, "error": {"code": "INVALID_OUTPUT", "message": str(exc)}}
    except Exception as exc:
        return {"statusCode": 422, "data": None, "error": {"code": "EXECUTION_ERROR", "message": str(exc)}}
