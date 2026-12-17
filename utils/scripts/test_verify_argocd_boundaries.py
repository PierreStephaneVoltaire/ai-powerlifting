import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent

RESOURCE_RE = re.compile(r'^\s*resource\s+"([^"]+)"\s+"([^"]+)"\s*\{', re.MULTILINE)
PRIVATE_MARKER_RE = re.compile(r"nolift:private:([a-zA-Z0-9_]+)")

ALLOWED_NON_CORE_K8S_TYPES = {
    "kubernetes_config_map_v1",
    "kubernetes_namespace_v1",
    "kubernetes_persistent_volume_claim_v1",
    "kubernetes_secret_v1",
    "kubernetes_storage_class_v1",
}

ALLOWED_NON_K8S_PREFIXES = (
    "authentik_",
    "aws_",
    "random_",
    "tailscale_",
    "tls_",
)

ALLOWED_CORE_STACK_RESOURCES = {
    "deploy/terraform/k8s/core": {
        ("helm_release", "authentik_powerlifting"),
        ("helm_release", "cnpg"),
        ("helm_release", "runner_controller"),
        ("helm_release", "runner_scale_set"),
        ("kubectl_manifest", "authentik_postgres"),
        ("kubernetes_job_v1", "authentik_powerlifting_bootstrap_token"),
    },
    "deploy/terraform/k8s/perms": {
        ("kubernetes_service_account_v1", "runner"),
        ("kubernetes_cluster_role_binding_v1", "runner_cluster"),
    },
}

NON_CORE_STACKS = [
    ROOT / "deploy/terraform/k8s/core",
    ROOT / "deploy/terraform/k8s/perms",
    ROOT / "deploy/terraform/k8s/network",
    ROOT / "deploy/terraform/k8s/app",
    ROOT / "deploy/terraform/k8s/nodes",
    ROOT / "deploy/terraform/coach",
]

ALLOWED_CORE_HELM_RELEASES = {
    "core": {"authentik_powerlifting", "cnpg", "runner_controller", "runner_scale_set"},
    "mesh": {"base", "istiod", "cni", "ztunnel"},
    "argocd": {"argocd", "argocd_image_updater"},
}


def stack_resources(directory: pathlib.Path) -> list[tuple[str, str, str]]:
    found: list[tuple[str, str, str]] = []
    for path in sorted(directory.glob("*.tf")):
        for rtype, rname in RESOURCE_RE.findall(path.read_text(encoding="utf-8")):
            found.append((path.name, rtype, rname))
    return found


class ArgoCdBoundaryTests(unittest.TestCase):
    def test_only_core_services_secrets_configs_pvcs_namespaces_and_external_apis_in_terraform(self) -> None:
        violations: list[str] = []
        for stack in NON_CORE_STACKS:
            rel = str(stack.relative_to(ROOT))
            allowed_extra = ALLOWED_CORE_STACK_RESOURCES.get(rel, set())
            for filename, rtype, rname in stack_resources(stack):
                if rtype in ALLOWED_NON_CORE_K8S_TYPES:
                    continue
                if rtype.startswith(ALLOWED_NON_K8S_PREFIXES):
                    continue
                if (rtype, rname) in allowed_extra:
                    continue
                violations.append(f"{rel}/{filename}: {rtype}.{rname}")
        self.assertEqual(violations, [], "Non-core Kubernetes resources found in Terraform:\n" + "\n".join(violations))

    def test_only_core_helm_releases_in_terraform(self) -> None:
        for stack_name, allowed_names in ALLOWED_CORE_HELM_RELEASES.items():
            stack = ROOT / "deploy/terraform/k8s" / stack_name
            helm_names = {rname for _, rtype, rname in stack_resources(stack) if rtype == "helm_release"}
            self.assertEqual(helm_names, allowed_names, stack_name)

    def test_every_platform_helm_app_has_git_values_file(self) -> None:
        platform_tf = (ROOT / "deploy/terraform/k8s/argocd/platform.tf").read_text(encoding="utf-8")
        block = re.search(r"platform_helm_apps\s*=\s*\{(.*?)\n  \}", platform_tf, re.DOTALL)
        self.assertIsNotNone(block)
        apps = re.findall(r"^\s{4}([a-z0-9-]+)\s*=\s*\{", block.group(1), re.MULTILINE)
        self.assertEqual(set(apps), {"gateway", "dapr", "keda", "keda-http", "openbao", "vault-secrets-operator"})
        for app in apps:
            values_file = ROOT / "deploy/argocd/platform" / app / "values.yaml"
            self.assertTrue(values_file.is_file(), f"Missing {values_file}")

    def test_all_git_private_markers_are_mapped_in_mutations(self) -> None:
        mutations_tf = (ROOT / "deploy/terraform/k8s/argocd/mutations.tf").read_text(encoding="utf-8")
        block_match = re.search(r"private_values\s*=\s*\{(.*?)\n  \}", mutations_tf, re.DOTALL)
        self.assertIsNotNone(block_match)
        defined_keys = set(re.findall(r"^\s+([a-z0-9_]+)\s*=", block_match.group(1), re.MULTILINE))
        used_keys: set[str] = set()
        for path in (ROOT / "deploy/argocd").rglob("*.yaml"):
            used_keys.update(PRIVATE_MARKER_RE.findall(path.read_text(encoding="utf-8")))
        self.assertEqual(used_keys - defined_keys, set())


if __name__ == "__main__":
    unittest.main()
