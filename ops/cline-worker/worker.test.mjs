import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import {
  buildClineArgs,
  buildWorktreePath,
  createDeps,
  loadConfig,
  parseClineOutput,
  pollOnce,
  processJob,
  validateBranch,
} from "./worker.mjs";

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function baseConfig(overrides = {}) {
  return {
    dispatcherUrl: "http://dispatcher.test",
    workerToken: "worker-token",
    repoDir: "/repo/ai-powerlifting",
    worktreeRoot: "/repo",
    workerId: "worker-test",
    clineBin: "cline",
    provider: "litellm-synthetic",
    model: "synthetic/deepseek-v4.1-flash-1017",
    pollIntervalMs: 1000,
    heartbeatIntervalMs: 10,
    ...overrides,
  };
}

function baseJob(overrides = {}) {
  return {
    id: "job-42",
    issue_number: 42,
    branch: "fix/issue-42",
    prompt: "Fix the failing analytics test",
    ...overrides,
  };
}

test("validateBranch accepts safe branches", () => {
  for (const branch of [
    "fix/issue-42",
    "chore/update_deps",
    "k8s/adr-0028",
    "ui/foo.v2",
    "docs/change-log",
  ]) {
    assert.equal(validateBranch(branch), true, branch);
  }
});

test("validateBranch rejects protected, unsafe, and malformed branches", () => {
  for (const branch of [
    "",
    "master",
    "main",
    "-rf",
    "--force",
    "fix/../master",
    "fix/../../etc",
    "fix issue",
    "fix\tissue",
    "fix\nissue",
    "fix;rm -rf",
    "fix?x",
    "fix:foo",
    "fix\\x",
    "fix@bar",
    null,
    undefined,
  ]) {
    assert.equal(validateBranch(branch), false, String(branch));
  }
});

test("buildWorktreePath creates a safe wt- path under the root", () => {
  assert.equal(buildWorktreePath("/tmp/worktrees", "abc-123"), path.join("/tmp/worktrees", "wt-abc-123"));
  const traversal = buildWorktreePath("/tmp/worktrees", "../../etc/passwd");
  assert.equal(path.dirname(traversal), "/tmp/worktrees");
  assert.match(path.basename(traversal), /^wt-[A-Za-z0-9_-]+$/);
  assert.ok(!traversal.includes(".."));
  const empty = buildWorktreePath("/tmp/worktrees", "");
  assert.equal(path.dirname(empty), "/tmp/worktrees");
  assert.match(path.basename(empty), /^wt-[A-Za-z0-9_-]+$/);
});

test("buildClineArgs never passes a timeout flag", () => {
  const args = buildClineArgs({
    provider: "litellm-synthetic",
    model: "synthetic/deepseek-v4.1-flash-1017",
    worktreePath: "/tmp/worktrees/wt-job-1",
    prompt: "Do the thing",
  });
  assert.deepEqual(args, [
    "-y",
    "--json",
    "-P",
    "litellm-synthetic",
    "-m",
    "synthetic/deepseek-v4.1-flash-1017",
    "-c",
    "/tmp/worktrees/wt-job-1",
    "Do the thing",
  ]);
  assert.equal(args.includes("-t"), false);
  assert.equal(args.includes("--timeout"), false);
  assert.equal(args.some((arg) => String(arg).toLowerCase().includes("timeout")), false);
});

test("parseClineOutput returns the last run_result or done summary safely", () => {
  const stdout = [
    "not json at all",
    JSON.stringify({ type: "task_started", message: "working" }),
    JSON.stringify({ type: "run_result", summary: "first summary" }),
    JSON.stringify({ type: "done", text: "final summary" }),
    JSON.stringify({ type: "log", message: "ignored" }),
  ].join("\n");
  assert.equal(parseClineOutput(stdout), "final summary");
  assert.equal(parseClineOutput('{"event":"run_result","data":{"summary":"nested"}}'), "nested");
  assert.equal(parseClineOutput('{"type":"done","result":{"text":"nested result"}}'), "nested result");
  assert.equal(parseClineOutput('prefix {"type":"done","summary":"prefixed"}'), "prefixed");
  assert.equal(parseClineOutput('{"type":"done","summary":{"bad":true}}'), "");
  assert.equal(parseClineOutput("no matching lines"), "");
  assert.equal(parseClineOutput(null), "");
});

test("loadConfig applies defaults and environment overrides", () => {
  const defaults = loadConfig({});
  assert.equal(defaults.dispatcherUrl, "");
  assert.equal(defaults.workerToken, "");
  assert.equal(defaults.repoDir, process.cwd());
  assert.equal(defaults.worktreeRoot, path.dirname(process.cwd()));
  assert.equal(defaults.clineBin, "cline");
  assert.equal(defaults.provider, "litellm-synthetic");
  assert.equal(defaults.model, "synthetic/deepseek-v4.1-flash-1017");
  assert.equal(defaults.pollIntervalMs, 10000);
  assert.equal(defaults.heartbeatIntervalMs, 60000);
  const configured = loadConfig({
    CLINE_DISPATCHER_URL: "https://chat.example/_cline-worker/",
    CLINE_WORKER_TOKEN: "tok",
    CLINE_REPO_DIR: "/srv/ai-powerlifting",
    CLINE_WORKER_ID: "host-1",
    CLINE_BIN: "/usr/local/bin/cline",
    CLINE_PROVIDER: "litellm-openrouter-free",
    CLINE_MODEL: "openrouter/muse-ember-1.1-free",
    CLINE_POLL_INTERVAL_MS: "2500",
    CLINE_HEARTBEAT_INTERVAL_MS: "1500",
  });
  assert.equal(configured.dispatcherUrl, "https://chat.example/_cline-worker");
  assert.equal(configured.workerToken, "tok");
  assert.equal(configured.repoDir, "/srv/ai-powerlifting");
  assert.equal(configured.worktreeRoot, "/srv");
  assert.equal(configured.workerId, "host-1");
  assert.equal(configured.clineBin, "/usr/local/bin/cline");
  assert.equal(configured.provider, "litellm-openrouter-free");
  assert.equal(configured.model, "openrouter/muse-ember-1.1-free");
  assert.equal(configured.pollIntervalMs, 2500);
  assert.equal(configured.heartbeatIntervalMs, 1500);
});

test("processJob opens a draft PR, comments on the issue, and completes pr_opened", async () => {
  const config = baseConfig();
  const job = baseJob();
  const worktreePath = buildWorktreePath(config.worktreeRoot, job.id);
  const calls = [];
  const requests = [];
  const exec = async (command, args, options = {}) => {
    calls.push({ command, args, options });
    if (command === config.clineBin) {
      await delay(35);
      return {
        stdout: [
          JSON.stringify({ type: "task_started", message: "working" }),
          JSON.stringify({ type: "run_result", summary: "Implemented the analytics fix" }),
          JSON.stringify({ type: "done", text: "Implemented the analytics fix" }),
        ].join("\n"),
        stderr: "",
      };
    }
    if (command === "git" && args.includes("status")) {
      return { stdout: " M src/frontend/app.tsx\n?? peaking_plan_v11.xlsx\n", stderr: "" };
    }
    if (command === "git" && args.includes("diff")) {
      return { stdout: " src/frontend/app.tsx | 2 +-\n", stderr: "" };
    }
    if (command === "gh" && args[0] === "pr" && args[1] === "create") {
      return {
        stdout: "https://github.com/PierreStephaneVoltaire/ai-powerlifting/pull/901\n",
        stderr: "",
      };
    }
    return { stdout: "", stderr: "" };
  };
  const http = async (route, body) => {
    requests.push({ route, body });
    return {};
  };
  const deps = createDeps(config, { exec, http });
  const result = await processJob(job, deps);
  const prUrl = "https://github.com/PierreStephaneVoltaire/ai-powerlifting/pull/901";
  assert.deepEqual(result, {
    status: "pr_opened",
    pr_url: prUrl,
    summary: "Implemented the analytics fix",
  });
  const gitArgs = calls.filter((call) => call.command === "git").map((call) => call.args);
  assert.ok(
    gitArgs.some((args) => JSON.stringify(args) === JSON.stringify(["-C", config.repoDir, "fetch", "origin", "master"])),
  );
  assert.ok(
    gitArgs.some(
      (args) =>
        JSON.stringify(args) ===
        JSON.stringify([
          "-C",
          config.repoDir,
          "worktree",
          "add",
          worktreePath,
          "-b",
          job.branch,
          "origin/master",
        ]),
    ),
  );
  const clineCall = calls.find((call) => call.command === config.clineBin);
  assert.ok(clineCall);
  assert.deepEqual(
    clineCall.args,
    buildClineArgs({
      provider: config.provider,
      model: config.model,
      worktreePath,
      prompt: job.prompt,
    }),
  );
  assert.equal(clineCall.options.cwd, worktreePath);
  assert.equal(clineCall.options.env.CLINE_TRUST_WORKSPACE, "1");
  assert.equal(clineCall.args.includes("-t"), false);
  assert.equal(clineCall.args.includes("--timeout"), false);
  const addCall = gitArgs.find((args) => args[2] === "add");
  assert.ok(addCall);
  assert.ok(addCall.includes(":(exclude)peaking_plan_v11.xlsx"));
  const commitCall = gitArgs.find((args) => args.includes("commit"));
  assert.ok(commitCall);
  assert.match(commitCall.join(" "), /#42/);
  assert.ok(
    gitArgs.some(
      (args) => JSON.stringify(args) === JSON.stringify(["-C", worktreePath, "push", "origin", job.branch]),
    ),
  );
  const prCall = calls.find(
    (call) => call.command === "gh" && call.args[0] === "pr" && call.args[1] === "create",
  );
  assert.ok(prCall);
  assert.ok(prCall.args.includes("--draft"));
  const prBodyIndex = prCall.args.indexOf("--body");
  const prBody = prCall.args[prBodyIndex + 1];
  assert.match(prBody, /Implemented the analytics fix/);
  assert.match(prBody, /Closes #42/);
  assert.equal(prCall.args.includes("--merge"), false);
  assert.equal(
    calls.some(
      (call) => call.command === "gh" && call.args[0] === "pr" && call.args[1] === "merge",
    ),
    false,
  );
  const commentCall = calls.find(
    (call) => call.command === "gh" && call.args[0] === "issue" && call.args[1] === "comment",
  );
  assert.ok(commentCall);
  assert.equal(commentCall.args[2], "42");
  const commentBody = commentCall.args[commentCall.args.indexOf("--body") + 1];
  assert.match(commentBody, /pull\/901/);
  assert.match(commentBody, /Implemented the analytics fix/);
  const heartbeats = requests.filter((request) => request.route === "/worker/heartbeat");
  assert.ok(heartbeats.length >= 1);
  assert.deepEqual(heartbeats[0].body, {
    job_id: job.id,
    worker_id: config.workerId,
    worktree_path: worktreePath,
  });
  const completes = requests.filter((request) => request.route === "/worker/complete");
  assert.equal(completes.length, 1);
  assert.deepEqual(completes[0].body, {
    job_id: job.id,
    worker_id: config.workerId,
    status: "pr_opened",
    pr_url: prUrl,
    summary: "Implemented the analytics fix",
    error: "",
  });
  const heartbeatCount = heartbeats.length;
  await delay(35);
  assert.equal(
    requests.filter((request) => request.route === "/worker/heartbeat").length,
    heartbeatCount,
  );
});

test("processJob reports failed and clears heartbeat timer when cline fails", async () => {
  const config = baseConfig({ heartbeatIntervalMs: 10 });
  const job = baseJob();
  const calls = [];
  const requests = [];
  const exec = async (command, args, options = {}) => {
    calls.push({ command, args, options });
    if (command === config.clineBin) {
      await delay(35);
      throw new Error("cline exited with code 1");
    }
    return { stdout: "", stderr: "" };
  };
  const http = async (route, body) => {
    requests.push({ route, body });
    return {};
  };
  const deps = createDeps(config, { exec, http });
  await assert.rejects(() => processJob(job, deps), /cline exited with code 1/);
  const heartbeats = requests.filter((request) => request.route === "/worker/heartbeat");
  assert.ok(heartbeats.length >= 1);
  const completes = requests.filter((request) => request.route === "/worker/complete");
  assert.equal(completes.length, 1);
  assert.equal(completes[0].body.status, "failed");
  assert.match(completes[0].body.error, /cline exited with code 1/);
  assert.equal(completes[0].body.job_id, job.id);
  assert.equal(completes[0].body.worker_id, config.workerId);
  assert.equal(calls.some((call) => call.command === "gh"), false);
  const heartbeatCount = heartbeats.length;
  await delay(35);
  assert.equal(
    requests.filter((request) => request.route === "/worker/heartbeat").length,
    heartbeatCount,
  );
});

test("processJob rejects protected branches and reports failed without running commands", async () => {
  const config = baseConfig();
  const calls = [];
  const requests = [];
  const deps = createDeps(config, {
    exec: async (command, args, options = {}) => {
      calls.push({ command, args, options });
      return { stdout: "", stderr: "" };
    },
    http: async (route, body) => {
      requests.push({ route, body });
      return {};
    },
  });
  await assert.rejects(() => processJob(baseJob({ branch: "master" }), deps), /Invalid branch/);
  assert.equal(calls.length, 0);
  const completes = requests.filter((request) => request.route === "/worker/complete");
  assert.equal(completes.length, 1);
  assert.equal(completes[0].body.status, "failed");
  assert.match(completes[0].body.error, /Invalid branch/);
});

test("processJob skips excluded-only changes and omits issue references when issue_number is zero", async () => {
  const config = baseConfig();
  const job = baseJob({ id: "job-7", issue_number: 0, branch: "chore/cleanup" });
  const calls = [];
  const requests = [];
  const exec = async (command, args, options = {}) => {
    calls.push({ command, args, options });
    if (command === config.clineBin) {
      return { stdout: '{"type":"done","text":"Cleanup finished"}\n', stderr: "" };
    }
    if (command === "git" && args.includes("status")) {
      return { stdout: "?? peaking_plan_v11.xlsx\n", stderr: "" };
    }
    if (command === "gh" && args[0] === "pr" && args[1] === "create") {
      return {
        stdout: "https://github.com/PierreStephaneVoltaire/ai-powerlifting/pull/902\n",
        stderr: "",
      };
    }
    return { stdout: "", stderr: "" };
  };
  const http = async (route, body) => {
    requests.push({ route, body });
    return {};
  };
  const deps = createDeps(config, { exec, http });
  const result = await processJob(job, deps);
  assert.equal(result.status, "pr_opened");
  assert.equal(result.summary, "Cleanup finished");
  const gitArgs = calls.filter((call) => call.command === "git").map((call) => call.args);
  assert.equal(gitArgs.some((args) => args[2] === "add"), false);
  assert.equal(gitArgs.some((args) => args[2] === "commit"), false);
  assert.ok(gitArgs.some((args) => args.includes("push")));
  const prCall = calls.find(
    (call) => call.command === "gh" && call.args[0] === "pr" && call.args[1] === "create",
  );
  assert.ok(prCall);
  const prBody = prCall.args[prCall.args.indexOf("--body") + 1];
  assert.equal(prBody.includes("Closes #"), false);
  assert.equal(
    calls.some((call) => call.command === "gh" && call.args[0] === "issue"),
    false,
  );
  const completes = requests.filter((request) => request.route === "/worker/complete");
  assert.equal(completes.length, 1);
  assert.equal(completes[0].body.status, "pr_opened");
});

test("pollOnce claims and processes a job", async () => {
  const config = baseConfig();
  const job = baseJob({ id: "job-9", issue_number: 0, branch: "chore/claimed" });
  const calls = [];
  const requests = [];
  const exec = async (command, args, options = {}) => {
    calls.push({ command, args, options });
    if (command === config.clineBin) {
      return { stdout: '{"type":"run_result","summary":"Claimed work done"}\n', stderr: "" };
    }
    if (command === "gh" && args[0] === "pr" && args[1] === "create") {
      return {
        stdout: "https://github.com/PierreStephaneVoltaire/ai-powerlifting/pull/903\n",
        stderr: "",
      };
    }
    return { stdout: "", stderr: "" };
  };
  const http = async (route, body) => {
    requests.push({ route, body });
    if (route === "/worker/claim") {
      return job;
    }
    return {};
  };
  const deps = createDeps(config, { exec, http });
  const result = await pollOnce(config, deps);
  assert.equal(result.status, "pr_opened");
  assert.equal(result.summary, "Claimed work done");
  const claim = requests.find((request) => request.route === "/worker/claim");
  assert.deepEqual(claim.body, { worker_id: config.workerId });
  assert.ok(calls.some((call) => call.command === config.clineBin));
  const completes = requests.filter((request) => request.route === "/worker/complete");
  assert.equal(completes.length, 1);
  assert.equal(completes[0].body.status, "pr_opened");
});

test("pollOnce returns null when no job is claimable", async () => {
  const config = baseConfig();
  const requests = [];
  let execCalls = 0;
  const deps = createDeps(config, {
    exec: async () => {
      execCalls += 1;
      return { stdout: "", stderr: "" };
    },
    http: async (route, body) => {
      requests.push({ route, body });
      return null;
    },
  });
  const result = await pollOnce(config, deps);
  assert.equal(result, null);
  assert.equal(execCalls, 0);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].route, "/worker/claim");
});
