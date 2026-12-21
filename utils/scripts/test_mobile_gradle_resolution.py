import glob
import http.server
import os
import shutil
import socketserver
import stat
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path

import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]
APK_WORKFLOW = REPO_ROOT / ".github" / "workflows" / "mobile-apk.yml"
INIT_SCRIPT = REPO_ROOT / "src" / "mobile" / "scripts" / "ci-gradle-plugins.init.gradle"
WARM_SCRIPT = REPO_ROOT / "src" / "mobile" / "scripts" / "warm-gradle-plugins.sh"


def _find_local_java_home() -> str | None:
    env_home = os.environ.get("JAVA_HOME")
    if env_home and Path(env_home, "bin", "java").is_file():
        return env_home
    candidate = Path.home() / "Android" / "jdk"
    if (candidate / "bin" / "java").is_file():
        return str(candidate)
    return None


def _find_local_gradle_941() -> str | None:
    pattern = str(Path.home() / ".gradle" / "wrapper" / "dists" / "gradle-9.4.1-bin" / "*" / "gradle-9.4.1" / "bin" / "gradle")
    matches = sorted(glob.glob(pattern))
    return matches[0] if matches else None


class MobileGradleWorkflowContractTests(unittest.TestCase):
    def setUp(self) -> None:
        self.workflow = yaml.safe_load(APK_WORKFLOW.read_text())
        self.apk_steps = self.workflow["jobs"]["apk"]["steps"]

    def test_setup_gradle_is_sha_pinned_and_follows_prebuild(self) -> None:
        prebuild_idx = next(
            i for i, step in enumerate(self.apk_steps) if step.get("name") == "Generate Android project (signed)"
        )
        setup_matches = [
            (i, step)
            for i, step in enumerate(self.apk_steps)
            if str(step.get("uses", "")).startswith("gradle/actions/setup-gradle@")
        ]
        self.assertEqual(len(setup_matches), 1)
        setup_idx, setup_step = setup_matches[0]
        self.assertGreater(setup_idx, prebuild_idx)
        sha = setup_step["uses"].split("@", 1)[1]
        self.assertEqual(len(sha), 40)
        self.assertTrue(all(c in "0123456789abcdef" for c in sha))
        self.assertEqual(setup_step.get("if"), "steps.signing.outputs.signing_ready == 'true'")

    def test_warm_and_assemble_steps_use_init_script_and_extended_retries(self) -> None:
        warm_step = next((s for s in self.apk_steps if s.get("name") == "Resolve Gradle plugins"), None)
        self.assertIsNotNone(warm_step)
        self.assertEqual(warm_step.get("working-directory"), "src/mobile/android")
        self.assertIn("warm-gradle-plugins.sh", warm_step.get("run", ""))

        assemble_step = next(s for s in self.apk_steps if s.get("name") == "Assemble release APK")
        run_cmd = assemble_step.get("run", "")
        self.assertIn("--init-script ../scripts/ci-gradle-plugins.init.gradle", run_cmd)
        self.assertIn("-Dorg.gradle.internal.repository.max.tentatives=6", run_cmd)
        self.assertIn("-Dorg.gradle.internal.repository.initial.backoff=1000", run_cmd)

    def test_failure_diagnostic_probes_plugin_portal_and_maven_central(self) -> None:
        diag_step = next(
            (s for s in self.apk_steps if s.get("name") == "Diagnose Gradle repository connectivity"),
            None,
        )
        self.assertIsNotNone(diag_step)
        self.assertEqual(
            diag_step.get("if"),
            "failure() && steps.signing.outputs.signing_ready == 'true'",
        )
        run_cmd = diag_step.get("run", "")
        self.assertIn("https://plugins.gradle.org/m2/org/gradle/toolchains/foojay-resolver-convention", run_cmd)
        self.assertIn("https://repo.maven.apache.org/maven2/", run_cmd)


class WarmGradlePluginsScriptTests(unittest.TestCase):
    def _make_mock_gradlew(self, tmp: Path, script_body: str) -> tuple[Path, Path]:
        gradlew = tmp / "gradlew"
        calls_file = tmp / "calls.log"
        gradlew.write_text(script_body.replace("__CALLS_FILE__", str(calls_file)))
        gradlew.chmod(gradlew.stat().st_mode | stat.S_IXUSR)
        return gradlew, calls_file

    def _run_warm(self, gradlew: Path, *, max_attempts: int = 3) -> subprocess.CompletedProcess[str]:
        env = os.environ.copy()
        env["GRADLEW"] = str(gradlew)
        env["INIT_SCRIPT"] = str(INIT_SCRIPT)
        env["MAX_ATTEMPTS"] = str(max_attempts)
        env["RETRY_DELAYS"] = "0 0"
        return subprocess.run(
            ["bash", str(WARM_SCRIPT)],
            cwd=gradlew.parent,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_succeeds_on_first_attempt_with_expected_gradle_flags(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_str:
            tmp = Path(tmp_str)
            gradlew, calls_file = self._make_mock_gradlew(
                tmp,
                """#!/usr/bin/env bash
printf '%s\\n' "$*" >> "__CALLS_FILE__"
echo "BUILD SUCCESSFUL in 2s"
exit 0
""",
            )
            result = self._run_warm(gradlew)
            self.assertEqual(result.returncode, 0, result.stderr)
            calls = calls_file.read_text().splitlines()
            self.assertEqual(len(calls), 1)
            self.assertIn("help", calls[0])
            self.assertIn("--no-daemon", calls[0])
            self.assertIn(f"--init-script {INIT_SCRIPT}", calls[0])
            self.assertIn("-Dorg.gradle.internal.repository.max.tentatives=6", calls[0])
            self.assertIn("-Dorg.gradle.internal.repository.initial.backoff=1000", calls[0])

    def test_retries_transient_foojay_plugin_resolution_failure_and_succeeds(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_str:
            tmp = Path(tmp_str)
            gradlew, calls_file = self._make_mock_gradlew(
                tmp,
                """#!/usr/bin/env bash
printf '%s\\n' "$*" >> "__CALLS_FILE__"
count=$(wc -l < "__CALLS_FILE__")
if [ "$count" -eq 1 ]; then
  echo "Plugin [id: 'org.gradle.toolchains.foojay-resolver-convention', version: '1.0.0'] was not found in any of the following sources:" >&2
  exit 1
fi
echo "BUILD SUCCESSFUL in 2s"
exit 0
""",
            )
            result = self._run_warm(gradlew)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(len(calls_file.read_text().splitlines()), 2)

    def test_does_not_retry_non_transient_build_failure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_str:
            tmp = Path(tmp_str)
            gradlew, calls_file = self._make_mock_gradlew(
                tmp,
                """#!/usr/bin/env bash
printf '%s\\n' "$*" >> "__CALLS_FILE__"
echo "e: settings.gradle.kts:3:1: Expecting a top level declaration" >&2
exit 1
""",
            )
            result = self._run_warm(gradlew)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(len(calls_file.read_text().splitlines()), 1)

    def test_exhausts_attempts_on_persistent_429_failure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_str:
            tmp = Path(tmp_str)
            gradlew, calls_file = self._make_mock_gradlew(
                tmp,
                """#!/usr/bin/env bash
printf '%s\\n' "$*" >> "__CALLS_FILE__"
echo "Received status code 429 from server: Too Many Requests" >&2
exit 1
""",
            )
            result = self._run_warm(gradlew, max_attempts=3)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(len(calls_file.read_text().splitlines()), 3)


class GradleInitScriptIntegrationTests(unittest.TestCase):
    def test_init_script_bypasses_rate_limited_maven_repo_for_included_build_foojay_plugin(self) -> None:
        java_home = _find_local_java_home()
        gradle_bin = _find_local_gradle_941()
        if not java_home or not gradle_bin:
            self.skipTest("local JDK and Gradle 9.4.1 wrapper distribution are required")
        self.assertTrue(INIT_SCRIPT.is_file(), f"missing {INIT_SCRIPT}")

        hits: list[tuple[str, str]] = []

        class RateLimitedHandler(http.server.BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                hits.append(("GET", self.path))
                self.send_response(429)
                self.end_headers()
                self.wfile.write(b"Too Many Requests")

            def do_HEAD(self) -> None:
                hits.append(("HEAD", self.path))
                self.send_response(429)
                self.end_headers()

            def log_message(self, format: str, *args: object) -> None:
                return

        httpd = socketserver.TCPServer(("127.0.0.1", 0), RateLimitedHandler)
        port = httpd.server_address[1]
        threading.Thread(target=httpd.serve_forever, daemon=True).start()

        root = Path(tempfile.mkdtemp(prefix="gradle-foojay-repro-"))
        gradle_home = Path(tempfile.mkdtemp(prefix="gradle-foojay-home-"))
        try:
            included = root / "react-native-gradle-plugin"
            included.mkdir()
            (included / "settings.gradle.kts").write_text(
                f"""pluginManagement {{
    repositories {{
        maven {{
            name = "FakeMavenRepo"
            url = uri("http://127.0.0.1:{port}/maven2")
            isAllowInsecureProtocol = true
        }}
        google()
        gradlePluginPortal()
    }}
}}
plugins {{ id("org.gradle.toolchains.foojay-resolver-convention").version("1.0.0") }}
rootProject.name = "gradle-plugin-root"
"""
            )
            (included / "build.gradle.kts").write_text("")
            (root / "settings.gradle").write_text(
                """pluginManagement {
    includeBuild("react-native-gradle-plugin")
}
println "ROOT_PLUGIN_REPO_COUNT=${pluginManagement.repositories.size()}"
rootProject.name = "NoLift"
"""
            )
            (root / "build.gradle").write_text("")

            env = os.environ.copy()
            env["JAVA_HOME"] = java_home
            env["GRADLE_USER_HOME"] = str(gradle_home)

            without_init = subprocess.run(
                [gradle_bin, "help", "--no-daemon"],
                cwd=root,
                env=env,
                capture_output=True,
                text=True,
                timeout=90,
                check=False,
            )
            self.assertNotEqual(without_init.returncode, 0)
            self.assertIn(
                "Plugin [id: 'org.gradle.toolchains.foojay-resolver-convention', version: '1.0.0'] was not found",
                without_init.stderr,
            )
            self.assertGreaterEqual(len(hits), 1)

            hits.clear()
            with_init = subprocess.run(
                [gradle_bin, "help", "--no-daemon", "--init-script", str(INIT_SCRIPT)],
                cwd=root,
                env=env,
                capture_output=True,
                text=True,
                timeout=90,
                check=False,
            )
            self.assertEqual(with_init.returncode, 0, with_init.stderr)
            self.assertEqual(hits, [])
            self.assertIn("ROOT_PLUGIN_REPO_COUNT=2", with_init.stdout)
        finally:
            httpd.shutdown()
            httpd.server_close()
            shutil.rmtree(root, ignore_errors=True)
            shutil.rmtree(gradle_home, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
