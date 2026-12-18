import pathlib
import unittest

import yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
APP = ROOT / "deploy/argocd/app"


def documents(path):
    return list(yaml.safe_load_all(path.read_text()))


class ScalingConfigurationTests(unittest.TestCase):
    def test_scaling_and_gate_cover_the_same_deployments(self):
        objects = documents(APP / "idle-scaling.yaml")
        scaled = {item["spec"]["scaleTargetRef"]["name"]: item for item in objects if item["kind"] == "ScaledObject"}
        gate = documents(APP / "idle-gate.yaml")
        role = next(item for item in gate if item["kind"] == "Role")
        protected = set(role["rules"][0]["resourceNames"])
        self.assertEqual(set(scaled), protected | {"nolift-idle-gate"})
        self.assertEqual(set(role["rules"][0]["verbs"]), {"get", "list", "watch"})
        deployment = next(item for item in gate if item["kind"] == "Deployment")
        waits = deployment["spec"]["template"]["spec"]["initContainers"]
        status_waits = {item["name"]: item["args"] for item in waits if item["name"].startswith("wait-status-")}
        self.assertEqual(status_waits["wait-status-2"][2], "--for=jsonpath={.status.availableReplicas}")
        self.assertNotIn("wait-status-4", status_waits)
        for name in protected:
            desired = next(item for item in documents(APP / f"{name.removeprefix('pl-')}.yaml") if item["kind"] == "Deployment")["spec"]["replicas"]
            spec = scaled[name]["spec"]
            self.assertEqual((spec["minReplicaCount"], spec["maxReplicaCount"]), (desired, desired))
            self.assertEqual((spec["idleReplicaCount"], spec["cooldownPeriod"]), (0, 3600))
            self.assertTrue(any(f"--for=jsonpath={{.spec.replicas}}={desired}" in item["args"] and f"deployment/{name}" in item["args"] for item in waits))
            if name == "pl-assistant":
                self.assertFalse(any(f"deployment/{name}" in args for args in status_waits.values()))
            elif desired == 1:
                self.assertTrue(any(f"--for=jsonpath={{.status.availableReplicas}}=1" in args and f"deployment/{name}" in args for args in status_waits.values()))
            else:
                self.assertTrue(any(args[2] == "--for=jsonpath={.status.availableReplicas}" and f"deployment/{name}" in args for args in status_waits.values()))
            self.assertEqual({item["type"] for item in spec["triggers"]}, {"external-push", "postgresql"})

    def test_website_and_discord_wake_the_same_gate(self):
        scaling = documents(APP / "idle-scaling.yaml")
        route = next(item for item in scaling if item["kind"] == "InterceptorRoute")
        self.assertEqual(route["spec"]["target"], {"service": "nolift-idle-gate", "port": 8080})
        self.assertEqual(route["spec"]["timeouts"]["readiness"], "110s")
        oauth = next(item for item in documents(APP / "oauth2-proxy.yaml") if item["kind"] == "Deployment")
        args = oauth["spec"]["template"]["spec"]["containers"][0]["args"]
        self.assertIn("--upstream=http://keda-add-ons-http-interceptor-proxy.keda.svc.cluster.local:8080/", args)
        discord = next(item for item in documents(ROOT / "deploy/argocd/coach/discord.yaml") if item["kind"] == "Deployment")
        env = {item["name"]: item.get("value") for item in discord["spec"]["template"]["spec"]["containers"][0]["env"]}
        self.assertEqual(env["POWERLIFTING_WAKE_URL"], "http://keda-add-ons-http-interceptor-proxy.keda.svc.cluster.local:8080/__wake")

    def test_idle_gate_matches_edge_proxy_timeouts_and_body_size(self):
        gate = documents(APP / "idle-gate.yaml")
        config = next(item for item in gate if item["kind"] == "ConfigMap")["data"]["default.conf"]
        self.assertIn("client_max_body_size 500M;", config)
        self.assertIn("proxy_read_timeout 300s;", config)
        self.assertIn("proxy_send_timeout 300s;", config)


if __name__ == "__main__":
    unittest.main()
