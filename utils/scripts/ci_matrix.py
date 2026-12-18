import argparse
import json
import sys
from dataclasses import dataclass

from image_tag import image_tag


@dataclass(frozen=True)
class ImageTarget:
    image: str
    repository: str
    kind: str
    directory: str
    is_service: bool = True


IMAGE_TARGETS: tuple[ImageTarget, ...] = (
    ImageTarget("powerlifting-backend", "powerlifting-app-backend", "node", "src/backend", is_service=False),
    ImageTarget("powerlifting-frontend", "powerlifting-app-frontend", "node", "src/frontend", is_service=False),
    ImageTarget("powerlifting-services", "powerlifting-fns", "python", "src/services/runtime"),
    ImageTarget("powerlifting-analytics", "powerlifting-analytics", "rust", "src/services/analytics"),
    ImageTarget("powerlifting-rankings", "powerlifting-rankings", "rust", "src/services/rankings"),
    ImageTarget("powerlifting-analytics-ai", "powerlifting-analytics-ai", "go", "src/services/analytics-ai"),
    ImageTarget("powerlifting-analytics-export", "powerlifting-analytics-export", "go", "src/services/analytics-export"),
    ImageTarget("powerlifting-sessions", "powerlifting-sessions", "go", "src/services/sessions"),
    ImageTarget("powerlifting-program", "powerlifting-program", "go", "src/services/program"),
    ImageTarget("powerlifting-performance", "powerlifting-performance", "go", "src/services/performance"),
    ImageTarget("powerlifting-federation", "powerlifting-federation", "go", "src/services/federation"),
    ImageTarget("powerlifting-goals", "powerlifting-goals", "go", "src/services/goals"),
    ImageTarget("powerlifting-export", "powerlifting-export", "go", "src/services/export"),
    ImageTarget("powerlifting-imports", "powerlifting-imports", "rust", "src/services/imports"),
    ImageTarget("powerlifting-templates", "powerlifting-templates", "go", "src/services/templates"),
    ImageTarget("powerlifting-lift-profiles", "powerlifting-lift-profiles", "go", "src/services/lift_profiles"),
    ImageTarget("powerlifting-weight-log", "powerlifting-weight-log", "go", "src/services/weight_log"),
    ImageTarget("powerlifting-calculations", "powerlifting-calculations", "go", "src/services/calculations"),
    ImageTarget("powerlifting-competition", "powerlifting-competition", "go", "src/services/competition"),
    ImageTarget("powerlifting-profile", "powerlifting-profile", "go", "src/services/profile"),
    ImageTarget("powerlifting-glossary", "powerlifting-glossary", "go", "src/services/glossary"),
    ImageTarget("powerlifting-coach-discord", "powerlifting-coach-discord", "python", "src/services/coach_discord"),
    ImageTarget("powerlifting-assistant", "powerlifting-assistant", "go", "src/services/assistant"),
)

SERVICE_TARGETS: tuple[ImageTarget, ...] = tuple(target for target in IMAGE_TARGETS if target.is_service)
TARGETS_BY_IMAGE: dict[str, ImageTarget] = {target.image: target for target in IMAGE_TARGETS}


def parse_changed(raw: str) -> set[str]:
    text = raw.strip()
    if not text:
        return set()
    parsed = json.loads(text)
    if not isinstance(parsed, list):
        raise ValueError("changed filters must be a JSON array")
    return {str(item) for item in parsed}


def pr_outputs(changed: set[str], branch: str) -> dict[str, str]:
    images = [
        {"image": target.image, "kind": target.kind, "directory": target.directory}
        for target in IMAGE_TARGETS
        if target.image in changed
    ]
    shared_go = [
        directory
        for name, directory in (
            ("otel", "src/services/otel"),
            ("pdfdoc", "src/services/pdfdoc"),
            ("prompts", "src/services/prompts"),
        )
        if name in changed
    ]
    return {
        "matrix": json.dumps(images, separators=(",", ":")),
        "shared_go": json.dumps(shared_go, separators=(",", ":")),
        "lobechat": "true" if "lobechat" in changed else "false",
        "tag": image_tag(branch),
        "backend_tests": "true" if "powerlifting-backend" in changed else "false",
        "frontend_tests": "true" if "powerlifting-frontend" in changed else "false",
    }


def parse_service_selection(raw: str) -> list[ImageTarget]:
    names = [item.strip() for item in raw.split(",") if item.strip()]
    unknown = [name for name in names if name not in TARGETS_BY_IMAGE or not TARGETS_BY_IMAGE[name].is_service]
    if unknown:
        raise ValueError(f"Unknown service image(s): {', '.join(unknown)}")
    selected = set(names)
    return [target for target in SERVICE_TARGETS if target.image in selected]


def deploy_outputs(
    event_name: str,
    changed: set[str],
    *,
    backend_only: bool = False,
    frontend_only: bool = False,
    apply_terraform: bool = False,
    services_input: str = "",
) -> dict[str, str]:
    if event_name == "workflow_dispatch":
        selected_services = parse_service_selection(services_input)
        if selected_services:
            backend = False
            frontend = False
            service_targets = selected_services
            terraform = apply_terraform
            kubernetes = True
        elif frontend_only and not backend_only and not apply_terraform:
            backend = False
            frontend = True
            service_targets = []
            terraform = False
            kubernetes = False
        else:
            backend = not frontend_only or backend_only or apply_terraform
            frontend = not backend_only
            service_targets = list(SERVICE_TARGETS) if not frontend_only or backend_only or apply_terraform else []
            terraform = True
            kubernetes = True
    else:
        backend = "powerlifting-backend" in changed
        frontend = "powerlifting-frontend" in changed
        service_targets = [target for target in SERVICE_TARGETS if target.image in changed]
        terraform = "terraform" in changed
        kubernetes = "kubernetes" in changed

    service_matrix = [
        {"image": target.image, "repository": target.repository}
        for target in service_targets
    ]
    return {
        "backend": "true" if backend else "false",
        "frontend": "true" if frontend else "false",
        "services": "true" if service_matrix else "false",
        "service_matrix": json.dumps(service_matrix, separators=(",", ":")),
        "terraform": "true" if terraform else "false",
        "kubernetes": "true" if kubernetes else "false",
        "lobechat": "true" if "lobechat" in changed else "false",
    }


def write_outputs(outputs: dict[str, str], path: str | None) -> None:
    lines = [f"{key}={value}\n" for key, value in outputs.items()]
    if path:
        with open(path, "a", encoding="utf-8") as handle:
            handle.writelines(lines)
    else:
        sys.stdout.writelines(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    subparsers = parser.add_subparsers(dest="mode", required=True)

    pr_parser = subparsers.add_parser("pr")
    pr_parser.add_argument("--changed", default="[]")
    pr_parser.add_argument("--branch", required=True)
    pr_parser.add_argument("--github-output", default=None)

    deploy_parser = subparsers.add_parser("deploy")
    deploy_parser.add_argument("--event", required=True)
    deploy_parser.add_argument("--changed", default="[]")
    deploy_parser.add_argument("--backend-only", default="false")
    deploy_parser.add_argument("--frontend-only", default="false")
    deploy_parser.add_argument("--apply-terraform", default="false")
    deploy_parser.add_argument("--services", default="")
    deploy_parser.add_argument("--github-output", default=None)

    args = parser.parse_args(argv)
    if args.mode == "pr":
        outputs = pr_outputs(parse_changed(args.changed), args.branch)
    else:
        outputs = deploy_outputs(
            args.event,
            parse_changed(args.changed),
            backend_only=args.backend_only == "true",
            frontend_only=args.frontend_only == "true",
            apply_terraform=args.apply_terraform == "true",
            services_input=args.services,
        )
    write_outputs(outputs, args.github_output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
