import pathlib
import re
import sys
import unittest

import yaml

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO_ROOT / "utils" / "scripts"))

import ci_matrix


def glob_to_regex(pattern: str) -> re.Pattern[str]:
    regex = "^"
    index = 0
    length = len(pattern)
    while index < length:
        if pattern[index : index + 3] == "**/":
            regex += "(?:.*/)?"
            index += 3
        elif pattern[index : index + 2] == "**":
            regex += ".*"
            index += 2
        elif pattern[index] == "*":
            regex += "[^/]*"
            index += 1
        elif pattern[index] == "?":
            regex += "[^/]"
            index += 1
        else:
            regex += re.escape(pattern[index])
            index += 1
    regex += "$"
    return re.compile(regex)


def matched_filters(filters: dict[str, list[str]], paths: list[str]) -> set[str]:
    matched: set[str] = set()
    for name, patterns in filters.items():
        compiled = [glob_to_regex(pattern) for pattern in patterns]
        if any(regex.match(path) for path in paths for regex in compiled):
            matched.add(name)
    return matched


class CiMatrixTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.filters = yaml.safe_load((REPO_ROOT / ".github/image-filters.yml").read_text(encoding="utf-8"))
        cls.pr_workflow = yaml.safe_load((REPO_ROOT / ".github/workflows/pull-requests.yml").read_text(encoding="utf-8"))
        cls.deploy_workflow = yaml.safe_load((REPO_ROOT / ".github/workflows/build-images.yml").read_text(encoding="utf-8"))

    def test_every_target_has_packer_file_filter_and_directory(self) -> None:
        for target in ci_matrix.IMAGE_TARGETS:
            self.assertIn(target.image, self.filters)
            self.assertTrue((REPO_ROOT / "deploy" / "docker" / f"{target.image}.pkr.hcl").is_file(), target.image)
            self.assertTrue((REPO_ROOT / target.directory).is_dir(), target.directory)

    def test_all_ci_packer_images_are_registered(self) -> None:
        packer_images = {
            path.name.removesuffix(".pkr.hcl")
            for path in (REPO_ROOT / "deploy" / "docker").glob("powerlifting-*.pkr.hcl")
        }
        packer_images.discard("powerlifting-custom-frame-runner")
        self.assertEqual(packer_images, set(ci_matrix.TARGETS_BY_IMAGE))

    def test_frontend_only_change_only_builds_frontend(self) -> None:
        changed = matched_filters(self.filters, ["src/frontend/src/App.tsx"])
        self.assertEqual(changed, {"powerlifting-frontend", "node"})
        pr = ci_matrix.pr_outputs(changed, "fix/ui-copy")
        self.assertEqual(
            pr["matrix"],
            '[{"image":"powerlifting-frontend","kind":"node","directory":"src/frontend"}]',
        )
        deploy = ci_matrix.deploy_outputs("push", changed)
        self.assertEqual(deploy["frontend"], "true")
        self.assertEqual(deploy["backend"], "false")
        self.assertEqual(deploy["services"], "false")
        self.assertEqual(deploy["service_matrix"], "[]")

    def test_lobechat_change_is_selected_independently(self) -> None:
        changed = matched_filters(self.filters, ["deploy/docker/lobechat/Dockerfile"])
        self.assertIn("lobechat", changed)
        pr = ci_matrix.pr_outputs(changed, "fix/lobechat-s3")
        self.assertEqual(pr["lobechat"], "true")
        deploy = ci_matrix.deploy_outputs("push", changed)
        self.assertEqual(deploy["terraform"], "false")
        self.assertEqual(deploy["kubernetes"], "false")

    def test_backend_only_change_only_builds_backend(self) -> None:
        changed = matched_filters(self.filters, ["src/backend/src/server.ts"])
        self.assertEqual(changed, {"powerlifting-backend", "node"})
        pr = ci_matrix.pr_outputs(changed, "fix/api-route")
        self.assertEqual(
            pr["matrix"],
            '[{"image":"powerlifting-backend","kind":"node","directory":"src/backend"}]',
        )
        self.assertEqual(pr["backend_tests"], "true")
        deploy = ci_matrix.deploy_outputs("push", changed)
        self.assertEqual(deploy["backend"], "true")
        self.assertEqual(deploy["frontend"], "false")
        self.assertEqual(deploy["services"], "false")

    def test_single_rust_service_change_only_builds_that_service(self) -> None:
        changed = matched_filters(self.filters, ["src/services/imports/src/parse.rs"])
        self.assertEqual(changed, {"powerlifting-imports"})
        pr = ci_matrix.pr_outputs(changed, "fix/xlsx-formula-evaluation")
        self.assertEqual(
            pr["matrix"],
            '[{"image":"powerlifting-imports","kind":"rust","directory":"src/services/imports"}]',
        )
        deploy = ci_matrix.deploy_outputs("push", changed)
        self.assertEqual(deploy["backend"], "false")
        self.assertEqual(deploy["frontend"], "false")
        self.assertEqual(deploy["services"], "true")
        self.assertEqual(
            deploy["service_matrix"],
            '[{"image":"powerlifting-imports","repository":"powerlifting-imports"}]',
        )

    def test_single_go_service_change_only_builds_that_service(self) -> None:
        changed = matched_filters(self.filters, ["src/services/sessions/main.go"])
        self.assertEqual(changed, {"powerlifting-sessions"})
        pr = ci_matrix.pr_outputs(changed, "fix/sessions")
        self.assertEqual(
            pr["matrix"],
            '[{"image":"powerlifting-sessions","kind":"go","directory":"src/services/sessions"}]',
        )

    def test_shared_otel_change_only_builds_go_services(self) -> None:
        changed = matched_filters(self.filters, ["src/services/otel/otel.go"])
        go_images = {target.image for target in ci_matrix.SERVICE_TARGETS if target.kind == "go"}
        self.assertEqual(changed, go_images | {"otel"})
        pr = ci_matrix.pr_outputs(changed, "fix/otel")
        self.assertEqual(pr["shared_go"], '["src/services/otel"]')

    def test_shared_otel_rs_change_only_builds_rust_services(self) -> None:
        changed = matched_filters(self.filters, ["src/services/otel-rs/src/lib.rs"])
        self.assertEqual(changed, {"powerlifting-analytics", "powerlifting-rankings", "powerlifting-imports"})

    def test_shared_pdfdoc_change_only_builds_pdf_services(self) -> None:
        changed = matched_filters(self.filters, ["src/services/pdfdoc/pdfdoc.go"])
        self.assertEqual(changed, {"powerlifting-analytics-export", "powerlifting-export", "pdfdoc"})

    def test_single_packer_file_only_builds_matching_image(self) -> None:
        changed = matched_filters(self.filters, ["deploy/docker/powerlifting-assistant.pkr.hcl"])
        self.assertEqual(changed, {"powerlifting-assistant"})

    def test_import_prompt_only_builds_imports_service(self) -> None:
        changed = matched_filters(self.filters, ["src/services/imports/src/inference.rs"])
        self.assertEqual(changed, {"powerlifting-imports"})

    def test_runtime_mesh_builds_python_services_only(self) -> None:
        changed = matched_filters(self.filters, ["src/services/runtime/mesh.py"])
        self.assertEqual(changed, {"powerlifting-services", "powerlifting-coach-discord"})

    def test_analytics_ai_proto_builds_analytics_and_analytics_ai(self) -> None:
        changed = matched_filters(self.filters, ["src/services/analytics-ai/proto/reports.proto"])
        self.assertEqual(changed, {"powerlifting-analytics", "powerlifting-analytics-ai"})

    def test_operations_change_builds_real_consumers_only(self) -> None:
        changed = matched_filters(self.filters, ["src/services/operations/imports.json"])
        self.assertEqual(
            changed,
            {
                "powerlifting-backend",
                "powerlifting-services",
                "powerlifting-imports",
                "powerlifting-assistant",
                "node",
            },
        )

    def test_workflow_dispatch_modes(self) -> None:
        frontend_only = ci_matrix.deploy_outputs("workflow_dispatch", set(), frontend_only=True)
        self.assertEqual(frontend_only["frontend"], "true")
        self.assertEqual(frontend_only["backend"], "false")
        self.assertEqual(frontend_only["services"], "false")

        single_service = ci_matrix.deploy_outputs(
            "workflow_dispatch",
            set(),
            services_input="powerlifting-imports",
        )
        self.assertEqual(single_service["backend"], "false")
        self.assertEqual(single_service["frontend"], "false")
        self.assertEqual(single_service["services"], "true")
        self.assertEqual(
            single_service["service_matrix"],
            '[{"image":"powerlifting-imports","repository":"powerlifting-imports"}]',
        )

    def test_deploy_workflow_only_triggers_on_master_and_feature_branches(self) -> None:
        on_section = self.deploy_workflow.get("on", self.deploy_workflow.get(True))
        self.assertEqual(on_section["push"]["branches"], ["master", "feature/**"])


if __name__ == "__main__":
    unittest.main()
