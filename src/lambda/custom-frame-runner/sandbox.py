from __future__ import annotations

import ast
import importlib
import math
import statistics
from typing import Any, Callable

MAX_SOURCE_BYTES = 32768

APPROVED_ROOT_MODULES = frozenset({"polars", "numpy", "scipy", "math", "statistics"})
APPROVED_IMPORT_PATHS = frozenset(
    {
        "polars",
        "numpy",
        "scipy",
        "scipy.stats",
        "math",
        "statistics",
    }
)

FORBIDDEN_NAMES = frozenset(
    {
        "eval",
        "exec",
        "compile",
        "open",
        "__import__",
        "input",
        "breakpoint",
        "globals",
        "locals",
        "vars",
        "dir",
        "getattr",
        "setattr",
        "delattr",
        "hasattr",
        "memoryview",
        "object",
        "type",
        "super",
        "classmethod",
        "staticmethod",
        "property",
        "help",
        "exit",
        "quit",
        "os",
        "sys",
        "subprocess",
        "socket",
        "urllib",
        "http",
        "pathlib",
        "shutil",
        "ctypes",
        "importlib",
        "builtins",
        "pickle",
        "boto3",
        "botocore",
        "requests",
    }
)

FORBIDDEN_NODE_TYPES = (
    ast.Global,
    ast.Nonlocal,
    ast.ClassDef,
    ast.AsyncFunctionDef,
    ast.AsyncFor,
    ast.AsyncWith,
    ast.Await,
    ast.Yield,
    ast.YieldFrom,
    ast.Delete,
)


class SandboxViolationError(ValueError):
    pass


def _is_approved_import(module_name: str) -> bool:
    if module_name in APPROVED_IMPORT_PATHS:
        return True
    root = module_name.split(".", 1)[0]
    if root in ("math", "statistics", "polars", "numpy"):
        return module_name == root
    if module_name == "scipy.stats":
        return True
    return False


def _validate_ast_tree(tree: ast.Module) -> None:
    compute_fn: ast.FunctionDef | None = None
    for top_node in tree.body:
        if isinstance(top_node, ast.FunctionDef) and top_node.name == "compute":
            compute_fn = top_node
    if compute_fn is None:
        raise SandboxViolationError("Frame source must define top-level def compute(frames, params)")
    positional_count = len(compute_fn.args.posonlyargs) + len(compute_fn.args.args)
    if positional_count != 2 or compute_fn.args.vararg is not None or compute_fn.args.kwarg is not None:
        raise SandboxViolationError("compute must accept exactly two arguments: (frames, params)")

    for node in ast.walk(tree):
        if isinstance(node, FORBIDDEN_NODE_TYPES):
            raise SandboxViolationError(f"Disallowed Python construct: {type(node).__name__}")
        if isinstance(node, ast.Import):
            for alias in node.names:
                if not _is_approved_import(alias.name):
                    raise SandboxViolationError(f"Import of '{alias.name}' is not allowed")
        elif isinstance(node, ast.ImportFrom):
            if node.level and node.level > 0:
                raise SandboxViolationError("Relative imports are not allowed")
            module = node.module or ""
            if any(alias.name == "*" for alias in node.names):
                raise SandboxViolationError("Wildcard imports are not allowed")
            if module == "scipy":
                for alias in node.names:
                    if alias.name != "stats":
                        raise SandboxViolationError(f"Import 'from scipy import {alias.name}' is not allowed")
            elif not _is_approved_import(module):
                raise SandboxViolationError(f"Import from '{module}' is not allowed")
        elif isinstance(node, ast.Name):
            if node.id in FORBIDDEN_NAMES:
                raise SandboxViolationError(f"Use of forbidden identifier '{node.id}' is not allowed")
            if node.id.startswith("__") or node.id.endswith("__"):
                raise SandboxViolationError(f"Use of dunder identifier '{node.id}' is not allowed")
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("__") or node.attr.endswith("__"):
                raise SandboxViolationError(f"Access to dunder attribute '{node.attr}' is not allowed")
            if node.attr in ("format", "format_map"):
                raise SandboxViolationError(f"Access to attribute '{node.attr}' is not allowed")
            if node.attr in ("_rows", "_columns") and isinstance(node.ctx, ast.Store):
                raise SandboxViolationError(f"Mutation of internal attribute '{node.attr}' is not allowed")
        elif isinstance(node, ast.FunctionDef):
            if node.name.startswith("__") or node.name.endswith("__"):
                raise SandboxViolationError(f"Dunder function name '{node.name}' is not allowed")
            if node.decorator_list:
                raise SandboxViolationError("Function decorators are not allowed")


def validate_ast(source_code: str) -> ast.Module:
    if not isinstance(source_code, str) or not source_code.strip():
        raise SandboxViolationError("Frame source_code must be a non-empty string")
    if len(source_code.encode("utf-8")) > MAX_SOURCE_BYTES:
        raise SandboxViolationError(f"Frame source_code exceeds {MAX_SOURCE_BYTES} byte limit")
    try:
        tree = ast.parse(source_code, filename="<custom_frame>", mode="exec")
    except SyntaxError as exc:
        raise SandboxViolationError(f"Syntax error on line {exc.lineno}: {exc.msg}") from exc
    _validate_ast_tree(tree)
    return tree


def _safe_import(
    name: str,
    globals_: dict[str, Any] | None = None,
    locals_: dict[str, Any] | None = None,
    fromlist: tuple[str, ...] = (),
    level: int = 0,
) -> Any:
    if level != 0:
        raise SandboxViolationError("Relative imports are not allowed")
    if name == "scipy" and fromlist:
        for item in fromlist:
            if item != "stats":
                raise SandboxViolationError(f"Import 'from scipy import {item}' is not allowed")
    elif not _is_approved_import(name):
        raise SandboxViolationError(f"Import of '{name}' is not allowed")
    try:
        return importlib.import_module(name)
    except ImportError as exc:
        raise SandboxViolationError(f"Approved module '{name}' is unavailable in runtime") from exc


def _build_safe_builtins() -> dict[str, Any]:
    return {
        "__import__": _safe_import,
        "abs": abs,
        "all": all,
        "any": any,
        "bool": bool,
        "dict": dict,
        "enumerate": enumerate,
        "filter": filter,
        "float": float,
        "frozenset": frozenset,
        "int": int,
        "isinstance": isinstance,
        "len": len,
        "list": list,
        "map": map,
        "max": max,
        "min": min,
        "pow": pow,
        "range": range,
        "reversed": reversed,
        "round": round,
        "set": set,
        "sorted": sorted,
        "str": str,
        "sum": sum,
        "tuple": tuple,
        "zip": zip,
        "None": None,
        "True": True,
        "False": False,
        "Exception": Exception,
        "ValueError": ValueError,
        "ZeroDivisionError": ZeroDivisionError,
        "KeyError": KeyError,
        "TypeError": TypeError,
    }


def compile_sandboxed_compute(source_code: str) -> Callable[[dict[str, Any], dict[str, Any]], dict[str, Any]]:
    tree = validate_ast(source_code)
    code_obj = compile(tree, filename="<custom_frame>", mode="exec")
    namespace: dict[str, Any] = {
        "__builtins__": _build_safe_builtins(),
        "math": math,
        "statistics": statistics,
    }
    exec(code_obj, namespace, namespace)
    compute_fn = namespace.get("compute")
    if not callable(compute_fn):
        raise SandboxViolationError("Compiled frame did not export callable compute(frames, params)")
    return compute_fn
