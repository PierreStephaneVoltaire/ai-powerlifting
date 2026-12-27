import hashlib
import json
import os
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPT = REPO_ROOT / "utils" / "scripts" / "publish-mobile-release.sh"
APK_WORKFLOW = REPO_ROOT / ".github" / "workflows" / "mobile-apk.yml"
IOS_WORKFLOW = REPO_ROOT / ".github" / "workflows" / "mobile-ios.yml"
FULL_SHA = "0123456789abcdef0123456789abcdef01234567"
SHORT_SHA = FULL_SHA[:7]
EXPECTED_TAG = f"mobile-{FULL_SHA}"


class PublishMobileReleaseTests(unittest.TestCase):
    def _make_workspace(self, tmp: Path, *, artifact_names: list[str], revision: str | None = FULL_SHA) -> tuple[Path, Path, Path]:
        artifact_dir = tmp / "artifact"
        artifact_dir.mkdir()
        stage_dir = tmp / "stage"
        bin_dir = tmp / "bin"
        bin_dir.mkdir()
        for name in artifact_names:
            (artifact_dir / name).write_bytes(f"payload:{name}".encode())
        if revision is not None:
            (artifact_dir / "SOURCE_REVISION").write_text(f"{revision}\n")
        return artifact_dir, stage_dir, bin_dir

    def _install_mock_gh(self, bin_dir: Path, log_file: Path, state_file: Path) -> None:
        mock_gh = bin_dir / "gh"
        mock_gh.write_text(
            f"""#!/usr/bin/env python3
import json
import sys
from pathlib import Path

log_file = Path({str(log_file)!r})
state_file = Path({str(state_file)!r})
args = sys.argv[1:]

with log_file.open("a") as f:
    f.write(json.dumps(args) + "\\n")

state = json.loads(state_file.read_text()) if state_file.exists() else {{}}

if args[:2] == ["release", "view"]:
    mode = state.get("view_mode", "exists_or_404")
    if mode == "forbidden":
        sys.stderr.write("HTTP 403: Resource not accessible by integration\\n")
        sys.exit(1)
    if state.get("race_first_view_404"):
        state["race_first_view_404"] = False
        state_file.write_text(json.dumps(state))
        sys.stderr.write("release not found\\n")
        sys.exit(1)
    if state.get("release_exists"):
        print(json.dumps({{
            "tagName": args[2],
            "targetCommitish": state.get("target_commitish", ""),
        }}))
        sys.exit(0)
    sys.stderr.write("release not found\\n")
    sys.exit(1)

if args[:2] == ["release", "create"]:
    if state.get("race_create_422"):
        state["race_create_422"] = False
        state["release_exists"] = True
        state_file.write_text(json.dumps(state))
        sys.stderr.write("HTTP 422: Validation Failed (already_exists)\\n")
        sys.exit(1)
    state["release_exists"] = True
    state["target_commitish"] = args[args.index("--target") + 1]
    state_file.write_text(json.dumps(state))
    print(f"https://github.com/example/repo/releases/tag/{{args[2]}}")
    sys.exit(0)

if args[:2] == ["release", "upload"]:
    sys.exit(0)

sys.stderr.write(f"unexpected gh invocation: {{args}}\\n")
sys.exit(2)
"""
        )
        mock_gh.chmod(mock_gh.stat().st_mode | stat.S_IXUSR)

    def _run_script(
        self,
        *,
        artifact_dir: Path,
        stage_dir: Path,
        bin_dir: Path,
        asset_glob: str,
        prefix: str,
        ext: str,
    ) -> subprocess.CompletedProcess[str]:
        env = os.environ.copy()
        env.update(
            {
                "PATH": f"{bin_dir}:{env['PATH']}",
                "GITHUB_REPOSITORY": "owner/repo",
                "ARTIFACT_DIR": str(artifact_dir),
                "ASSET_GLOB": asset_glob,
                "RELEASE_ASSET_PREFIX": prefix,
                "RELEASE_ASSET_EXT": ext,
                "STAGE_DIR": str(stage_dir),
                "MAX_ATTEMPTS": "2",
            }
        )
        return subprocess.run(
            ["bash", str(SCRIPT)],
            env=env,
            text=True,
            capture_output=True,
            check=False,
        )

    def test_creates_release_and_uploads_deterministic_apk_with_sha256(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            tmp = Path(raw)
            log_file = tmp / "gh.log"
            state_file = tmp / "state.json"
            state_file.write_text(json.dumps({"release_exists": False}))
            artifact_dir, stage_dir, bin_dir = self._make_workspace(
                tmp, artifact_names=[f"nolift-preview-{SHORT_SHA}-202612201200.apk"]
            )
            self._install_mock_gh(bin_dir, log_file, state_file)

            proc = self._run_script(
                artifact_dir=artifact_dir,
                stage_dir=stage_dir,
                bin_dir=bin_dir,
                asset_glob="nolift-preview-*.apk",
                prefix="nolift-android",
                ext="apk",
            )
            self.assertEqual(proc.returncode, 0, proc.stderr)

            calls = [json.loads(line) for line in log_file.read_text().splitlines()]
            self.assertEqual(calls[0][:3], ["release", "view", EXPECTED_TAG])
            self.assertEqual(calls[1][:3], ["release", "create", EXPECTED_TAG])
            self.assertEqual(calls[1][calls[1].index("--title") + 1], SHORT_SHA)
            self.assertEqual(calls[1][calls[1].index("--target") + 1], FULL_SHA)
            self.assertIn("--prerelease", calls[1])
            self.assertIn("--latest=false", calls[1])

            upload = calls[2]
            self.assertEqual(upload[:3], ["release", "upload", EXPECTED_TAG])
            self.assertIn("--clobber", upload)
            staged_apk = stage_dir / f"nolift-android-{SHORT_SHA}.apk"
            staged_sha = stage_dir / f"nolift-android-{SHORT_SHA}.apk.sha256"
            self.assertIn(str(staged_apk), upload)
            self.assertIn(str(staged_sha), upload)
            expected_digest = hashlib.sha256(staged_apk.read_bytes()).hexdigest()
            self.assertEqual(
                staged_sha.read_text().strip(),
                f"{expected_digest}  nolift-android-{SHORT_SHA}.apk",
            )

    def test_rerun_reuses_existing_release_without_recreating(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            tmp = Path(raw)
            log_file = tmp / "gh.log"
            state_file = tmp / "state.json"
            state_file.write_text(
                json.dumps({"release_exists": True, "target_commitish": FULL_SHA})
            )
            artifact_dir, stage_dir, bin_dir = self._make_workspace(
                tmp, artifact_names=[f"nolift-preview-ios-unsigned-{SHORT_SHA}-202612201205.ipa"]
            )
            self._install_mock_gh(bin_dir, log_file, state_file)

            proc = self._run_script(
                artifact_dir=artifact_dir,
                stage_dir=stage_dir,
                bin_dir=bin_dir,
                asset_glob="nolift-preview-ios-*.ipa",
                prefix="nolift-ios-unsigned",
                ext="ipa",
            )
            self.assertEqual(proc.returncode, 0, proc.stderr)
            calls = [json.loads(line) for line in log_file.read_text().splitlines()]
            self.assertEqual([c[1] for c in calls], ["view", "upload"])
            self.assertIn("--clobber", calls[1])

    def test_handles_concurrent_create_race_422(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            tmp = Path(raw)
            log_file = tmp / "gh.log"
            state_file = tmp / "state.json"
            state_file.write_text(
                json.dumps(
                    {
                        "release_exists": False,
                        "race_first_view_404": True,
                        "race_create_422": True,
                        "target_commitish": FULL_SHA,
                    }
                )
            )
            artifact_dir, stage_dir, bin_dir = self._make_workspace(
                tmp, artifact_names=[f"nolift-preview-{SHORT_SHA}-202612201200.apk"]
            )
            self._install_mock_gh(bin_dir, log_file, state_file)

            proc = self._run_script(
                artifact_dir=artifact_dir,
                stage_dir=stage_dir,
                bin_dir=bin_dir,
                asset_glob="nolift-preview-*.apk",
                prefix="nolift-android",
                ext="apk",
            )
            self.assertEqual(proc.returncode, 0, proc.stderr)
            calls = [json.loads(line) for line in log_file.read_text().splitlines()]
            self.assertEqual([c[1] for c in calls], ["view", "create", "view", "upload"])

    def test_fails_on_target_commit_mismatch(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            tmp = Path(raw)
            log_file = tmp / "gh.log"
            state_file = tmp / "state.json"
            state_file.write_text(
                json.dumps(
                    {
                        "release_exists": True,
                        "target_commitish": "f" * 40,
                    }
                )
            )
            artifact_dir, stage_dir, bin_dir = self._make_workspace(
                tmp, artifact_names=[f"nolift-preview-{SHORT_SHA}-202612201200.apk"]
            )
            self._install_mock_gh(bin_dir, log_file, state_file)

            proc = self._run_script(
                artifact_dir=artifact_dir,
                stage_dir=stage_dir,
                bin_dir=bin_dir,
                asset_glob="nolift-preview-*.apk",
                prefix="nolift-android",
                ext="apk",
            )
            self.assertNotEqual(proc.returncode, 0)
            self.assertIn("expected", proc.stderr)

    def test_fails_on_view_permission_error_without_creating(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            tmp = Path(raw)
            log_file = tmp / "gh.log"
            state_file = tmp / "state.json"
            state_file.write_text(json.dumps({"view_mode": "forbidden"}))
            artifact_dir, stage_dir, bin_dir = self._make_workspace(
                tmp, artifact_names=[f"nolift-preview-{SHORT_SHA}-202612201200.apk"]
            )
            self._install_mock_gh(bin_dir, log_file, state_file)

            proc = self._run_script(
                artifact_dir=artifact_dir,
                stage_dir=stage_dir,
                bin_dir=bin_dir,
                asset_glob="nolift-preview-*.apk",
                prefix="nolift-android",
                ext="apk",
            )
            self.assertNotEqual(proc.returncode, 0)
            calls = [json.loads(line) for line in log_file.read_text().splitlines()]
            self.assertEqual([c[1] for c in calls], ["view"])

    def test_fails_on_missing_or_ambiguous_artifacts(self) -> None:
        for names in ([], ["nolift-preview-a.apk", "nolift-preview-b.apk"]):
            with tempfile.TemporaryDirectory() as raw:
                tmp = Path(raw)
                artifact_dir, stage_dir, bin_dir = self._make_workspace(tmp, artifact_names=names)
                self._install_mock_gh(bin_dir, tmp / "gh.log", tmp / "state.json")
                proc = self._run_script(
                    artifact_dir=artifact_dir,
                    stage_dir=stage_dir,
                    bin_dir=bin_dir,
                    asset_glob="nolift-preview-*.apk",
                    prefix="nolift-android",
                    ext="apk",
                )
                self.assertNotEqual(proc.returncode, 0)

    def test_fails_on_invalid_source_revision(self) -> None:
        for rev in (None, "not-a-sha", SHORT_SHA):
            with tempfile.TemporaryDirectory() as raw:
                tmp = Path(raw)
                artifact_dir, stage_dir, bin_dir = self._make_workspace(
                    tmp,
                    artifact_names=[f"nolift-preview-{SHORT_SHA}-202612201200.apk"],
                    revision=rev,
                )
                self._install_mock_gh(bin_dir, tmp / "gh.log", tmp / "state.json")
                proc = self._run_script(
                    artifact_dir=artifact_dir,
                    stage_dir=stage_dir,
                    bin_dir=bin_dir,
                    asset_glob="nolift-preview-*.apk",
                    prefix="nolift-android",
                    ext="apk",
                )
                self.assertNotEqual(proc.returncode, 0)


class MobileWorkflowContractTests(unittest.TestCase):
    def _load(self, path: Path) -> dict:
        return yaml.safe_load(path.read_text())

    def test_android_and_ios_release_jobs_are_safe_and_consistent(self) -> None:
        cases = [
            (APK_WORKFLOW, "apk", "nolift-preview-apk", "nolift-android", "apk"),
            (IOS_WORKFLOW, "ios-preview", "nolift-preview-ios", "nolift-ios-", "ipa"),
        ]
        for path, build_job, artifact_name, prefix_start, ext in cases:
            wf = self._load(path)
            self.assertEqual(wf["permissions"], {"contents": "read"})
            jobs = wf["jobs"]
            for job_name, job in jobs.items():
                if job_name == "release":
                    self.assertEqual(job.get("permissions"), {"contents": "write"})
                else:
                    self.assertNotEqual(job.get("permissions", {}).get("contents"), "write")

            build_steps = jobs[build_job]["steps"]
            upload_steps = [
                s for s in build_steps if str(s.get("uses", "")).startswith("actions/upload-artifact@")
            ]
            self.assertEqual(len(upload_steps), 1)
            self.assertEqual(upload_steps[0]["with"]["name"], artifact_name)
            self.assertEqual(upload_steps[0]["with"]["if-no-files-found"], "error")
            self.assertIn("github.ref == 'refs/heads/master'", upload_steps[0]["if"])
            if build_job == "apk":
                self.assertIn("steps.signing.outputs.signing_ready == 'true'", upload_steps[0]["if"])

            publish_meta_steps = [s for s in build_steps if s.get("id") == "publish_meta"]
            self.assertEqual(len(publish_meta_steps), 1)
            self.assertIn("github.ref == 'refs/heads/master'", publish_meta_steps[0]["if"])
            if build_job == "apk":
                self.assertIn("steps.signing.outputs.signing_ready == 'true'", publish_meta_steps[0]["if"])

            on_section = wf.get("on", wf.get(True))
            self.assertEqual(on_section["push"]["branches"], ["feature/**", "master"])

            build_condition = jobs[build_job]["if"]
            self.assertIn("github.ref == 'refs/heads/master'", build_condition)
            self.assertIn("startsWith(github.ref, 'refs/heads/feature/')", build_condition)
            self.assertIn("github.event_name == 'workflow_dispatch'", build_condition)
            self.assertIn("github.event_name == 'push'", build_condition)
            if build_job == "apk":
                self.assertIn("github.actor == github.repository_owner", build_condition)
                self.assertIn("github.triggering_actor == github.repository_owner", build_condition)
            else:
                self.assertNotIn("github.actor == github.repository_owner", build_condition)
                self.assertNotIn("github.triggering_actor == github.repository_owner", build_condition)
            self.assertNotIn("pull_request", build_condition)

            for job_name, job in jobs.items():
                download_steps = [
                    s for s in job.get("steps", []) if str(s.get("uses", "")).startswith("actions/download-artifact@")
                ]
                if download_steps:
                    self.assertIn(
                        "github.ref == 'refs/heads/master'",
                        job.get("if", ""),
                        f"{path.name} job {job_name} downloads artifact without master ref gate",
                    )

            rel = jobs["release"]
            if build_job == "apk":
                self.assertEqual(rel["needs"], build_job)
                self.assertEqual(
                    rel["concurrency"]["group"],
                    f"mobile-release-${{{{ needs.{build_job}.outputs.commit_sha }}}}",
                )
            else:
                self.assertEqual(rel["needs"], ["ios-preview", "ios-preview-fallback"])
                self.assertEqual(
                    rel["concurrency"]["group"],
                    "mobile-release-${{ needs.ios-preview.outputs.commit_sha || needs.ios-preview-fallback.outputs.commit_sha }}",
                )
                fallback = jobs["ios-preview-fallback"]
                self.assertEqual(fallback["runs-on"], "macos-15-intel")
                self.assertEqual(fallback["needs"], "ios-preview")
                fallback_condition = fallback["if"]
                self.assertIn("always()", fallback_condition)
                self.assertIn("needs.ios-preview.outputs.build_started != 'true'", fallback_condition)
                self.assertIn("needs.ios-preview.result == 'cancelled'", fallback_condition)
                self.assertIn("needs.ios-preview.result == 'failure'", fallback_condition)
                xcode_steps = [
                    s for s in fallback["steps"]
                    if "/Applications/Xcode_26*.app" in s.get("run", "")
                    and "xcode-select" in s.get("run", "")
                ]
                self.assertEqual(len(xcode_steps), 1)
            self.assertFalse(rel["concurrency"]["cancel-in-progress"])
            condition = rel["if"]
            self.assertIn("github.ref == 'refs/heads/master'", condition)
            self.assertIn("github.event_name == 'workflow_dispatch'", condition)
            self.assertIn("github.event_name == 'push'", condition)
            self.assertIn("github.actor == github.repository_owner", condition)
            self.assertIn("github.triggering_actor == github.repository_owner", condition)
            self.assertNotIn("pull_request", condition)

            checkout = rel["steps"][0]
            self.assertEqual(checkout["with"]["persist-credentials"], False)

            publish = rel["steps"][2]
            self.assertEqual(publish["run"], "bash utils/scripts/publish-mobile-release.sh")
            self.assertTrue(publish["env"]["RELEASE_ASSET_PREFIX"].startswith(prefix_start))
            self.assertEqual(publish["env"]["RELEASE_ASSET_EXT"], ext)
            self.assertEqual(set(publish["env"].keys()), {
                "GH_TOKEN",
                "GITHUB_REPOSITORY",
                "ARTIFACT_DIR",
                "ASSET_GLOB",
                "RELEASE_ASSET_PREFIX",
                "RELEASE_ASSET_EXT",
            })

    def test_android_release_requires_signing_ready(self) -> None:
        wf = self._load(APK_WORKFLOW)
        self.assertIn("needs.apk.outputs.signing_ready == 'true'", wf["jobs"]["release"]["if"])

    def test_android_pr_checks_preserved_without_artifact_or_emulator_on_other_branches(self) -> None:
        wf = self._load(APK_WORKFLOW)
        on_section = wf.get("on", wf.get(True))
        self.assertIn("pull_request", on_section)
        checks = wf["jobs"]["checks"]
        self.assertNotIn("if", checks)
        upload_steps = [
            s for s in checks["steps"] if str(s.get("uses", "")).startswith("actions/upload-artifact@")
        ]
        self.assertEqual(upload_steps, [])
        smoke_condition = wf["jobs"]["emulator-smoke"]["if"]
        self.assertIn("github.event_name == 'workflow_dispatch'", smoke_condition)
        self.assertIn("github.ref == 'refs/heads/master'", smoke_condition)

    def test_ios_workflow_has_no_pull_request_artifact_trigger(self) -> None:
        wf = self._load(IOS_WORKFLOW)
        on_section = wf.get("on", wf.get(True))
        self.assertNotIn("pull_request", on_section)


if __name__ == "__main__":
    unittest.main()
