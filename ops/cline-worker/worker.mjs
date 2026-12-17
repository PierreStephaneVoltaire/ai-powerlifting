import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const EXCLUDED_BASENAMES = new Set(["peaking_plan_v11.xlsx"]);
const VALID_BRANCH = /^[A-Za-z0-9._/-]+$/;
const FALLBACK_SUMMARY = "Cline finished without a summary.";

function intFromEnv(value, fallback) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function loadConfig(env = process.env) {
  const repoDir = env.CLINE_REPO_DIR || process.cwd();
  const worktreeRoot = env.CLINE_WORKTREE_ROOT || path.dirname(repoDir);
  return {
    dispatcherUrl: (env.CLINE_DISPATCHER_URL || "").replace(/\/+$/, ""),
    workerToken: env.CLINE_WORKER_TOKEN || "",
    repoDir,
    worktreeRoot,
    workerId: env.CLINE_WORKER_ID || os.hostname(),
    clineBin: env.CLINE_BIN || "cline",
    provider: env.CLINE_PROVIDER || "litellm-synthetic",
    model: env.CLINE_MODEL || "synthetic/deepseek-v4.1-flash-1017",
    pollIntervalMs: intFromEnv(env.CLINE_POLL_INTERVAL_MS, 10000),
    heartbeatIntervalMs: intFromEnv(env.CLINE_HEARTBEAT_INTERVAL_MS, 60000),
  };
}

export function validateBranch(branch) {
  if (typeof branch !== "string" || branch.length === 0) {
    return false;
  }
  if (branch === "master" || branch === "main") {
    return false;
  }
  if (branch.startsWith("-")) {
    return false;
  }
  if (branch.includes("..")) {
    return false;
  }
  if (/\s/.test(branch)) {
    return false;
  }
  if (!VALID_BRANCH.test(branch)) {
    return false;
  }
  if (branch.startsWith("/") || branch.endsWith("/") || branch.includes("//")) {
    return false;
  }
  return true;
}

function sanitizeJobId(jobId) {
  const raw = String(jobId ?? "").trim();
  const cleaned = raw
    .replace(/[^A-Za-z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "job";
}

export function buildWorktreePath(worktreeRoot, jobId) {
  return path.join(worktreeRoot, `wt-${sanitizeJobId(jobId)}`);
}

export function buildClineArgs({ provider, model, worktreePath, prompt }) {
  return ["-y", "--json", "-P", provider, "-m", model, "-c", worktreePath, prompt];
}

function summaryFromObject(value, depth = 0) {
  if (!value || typeof value !== "object" || Array.isArray(value) || depth > 2) {
    return "";
  }
  for (const key of ["summary", "text", "result", "message", "content", "output", "completion_result"]) {
    const candidate = value[key];
    if (typeof candidate === "string" && candidate.trim() !== "") {
      return candidate.trim();
    }
  }
  for (const key of ["data", "run_result", "result", "payload"]) {
    const nested = summaryFromObject(value[key], depth + 1);
    if (nested !== "") {
      return nested;
    }
  }
  return "";
}

function parseJsonLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    const start = line.indexOf("{");
    if (start > 0) {
      try {
        return JSON.parse(line.slice(start));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function parseClineOutput(stdout) {
  if (typeof stdout !== "string") {
    return "";
  }
  let found = false;
  let summary = "";
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "") {
      continue;
    }
    const parsed = parseJsonLine(line);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      continue;
    }
    const kind = String(parsed.type ?? parsed.event ?? parsed.kind ?? "").toLowerCase();
    if (kind !== "run_result" && kind !== "done") {
      continue;
    }
    found = true;
    summary = summaryFromObject(parsed);
  }
  return found ? summary : "";
}

function extractPrUrl(stdout) {
  if (typeof stdout !== "string") {
    return "";
  }
  const match = stdout.match(/https?:\/\/\S+\/pull\/\d+/);
  if (match) {
    return match[0];
  }
  return stdout.trim().split(/\s+/).find((part) => /^https?:\/\//.test(part)) ?? "";
}

function statusPaths(line) {
  const trimmed = line.trimEnd();
  if (trimmed.trim() === "") {
    return [];
  }
  let file = trimmed.slice(3).trim();
  if (file.startsWith('"') && file.endsWith('"')) {
    try {
      file = JSON.parse(file);
    } catch {
      file = file.slice(1, -1);
    }
  }
  if (file.includes(" -> ")) {
    return file.split(" -> ").map((part) => part.trim().replace(/^"|"$/g, ""));
  }
  return [file.replace(/^"|"$/g, "")];
}

function isExcluded(filePath) {
  const normalized = filePath.replace(/\\/g, "/");
  const base = normalized.split("/").pop() ?? normalized;
  return EXCLUDED_BASENAMES.has(base);
}

function hasCommitableChanges(statusOutput) {
  if (typeof statusOutput !== "string") {
    return false;
  }
  for (const line of statusOutput.split(/\r?\n/)) {
    for (const filePath of statusPaths(line)) {
      if (filePath !== "" && !isExcluded(filePath)) {
        return true;
      }
    }
  }
  return false;
}

function issueNumber(job) {
  const value = Number(job?.issue_number);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function commitMessage(job) {
  const issue = issueNumber(job);
  return issue > 0 ? `Cline changes for issue #${issue}` : `Cline changes for job ${job.id}`;
}

function prTitle(job) {
  const promptLine =
    String(job?.prompt ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? "";
  const title = promptLine.slice(0, 72).trim();
  if (title !== "") {
    return title;
  }
  const issue = issueNumber(job);
  if (issue > 0) {
    return `Cline changes for issue #${issue}`;
  }
  return `Cline changes for ${job.branch}`;
}

function prBody(job, summary) {
  const lines = [summary || FALLBACK_SUMMARY];
  const issue = issueNumber(job);
  if (issue > 0) {
    lines.push("", `Closes #${issue}`);
  }
  return lines.join("\n");
}

function issueCommentBody(prUrl, summary) {
  return [`Cline opened a draft PR: ${prUrl}`, "", summary || FALLBACK_SUMMARY].join("\n");
}

function dispatcherUrlFor(config, route) {
  const base = String(config.dispatcherUrl ?? "").replace(/\/+$/, "");
  const normalized = route.startsWith("/") ? route : `/${route}`;
  if (base.endsWith("/_cline-worker") && normalized.startsWith("/worker/")) {
    return `${base}${normalized.slice("/worker".length)}`;
  }
  return `${base}${normalized}`;
}

function defaultHttp(config) {
  return async (route, body) => {
    if (!config.dispatcherUrl) {
      throw new Error("CLINE_DISPATCHER_URL is required");
    }
    if (!config.workerToken) {
      throw new Error("CLINE_WORKER_TOKEN is required");
    }
    const response = await fetch(dispatcherUrlFor(config, route), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.workerToken}`,
      },
      body: JSON.stringify(body ?? {}),
    });
    if (response.status === 204) {
      return null;
    }
    const text = await response.text();
    let parsed = null;
    if (text.trim() !== "") {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    if (!response.ok) {
      const detail = parsed?.error || text.trim() || response.statusText;
      throw new Error(`dispatcher ${route} failed: ${response.status}${detail ? ` ${detail}` : ""}`);
    }
    return parsed;
  };
}

async function defaultExec(command, args, options = {}) {
  const { stdout, stderr } = await execFileAsync(command, args, {
    ...options,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return { stdout, stderr };
}

export function createDeps(config, overrides = {}) {
  const http = overrides.http ?? defaultHttp(config);
  const exec = overrides.exec ?? defaultExec;
  return {
    config,
    exec,
    http,
    claim:
      overrides.claim ??
      (async () => http("/worker/claim", { worker_id: config.workerId })),
    heartbeat:
      overrides.heartbeat ??
      (async (jobId, worktreePath) =>
        http("/worker/heartbeat", {
          job_id: jobId,
          worker_id: config.workerId,
          worktree_path: worktreePath,
        })),
    complete:
      overrides.complete ??
      (async (jobId, result = {}) =>
        http("/worker/complete", {
          job_id: jobId,
          worker_id: config.workerId,
          status: result.status,
          pr_url: result.pr_url ?? "",
          summary: result.summary ?? "",
          error: result.error ?? "",
        })),
  };
}

export async function processJob(job, deps) {
  const config = deps.config;
  let heartbeatTimer = null;
  let worktreePath = null;
  try {
    if (!validateBranch(job?.branch)) {
      throw new Error(`Invalid branch: ${job?.branch}`);
    }
    worktreePath = buildWorktreePath(config.worktreeRoot, job.id);
    await deps.exec("git", ["-C", config.repoDir, "fetch", "origin", "master"]);
    await deps.exec("git", [
      "-C",
      config.repoDir,
      "worktree",
      "add",
      worktreePath,
      "-b",
      job.branch,
      "origin/master",
    ]);
    heartbeatTimer = setInterval(() => {
      Promise.resolve()
        .then(() => deps.heartbeat(job.id, worktreePath))
        .catch(() => {});
    }, config.heartbeatIntervalMs);
    const clineArgs = buildClineArgs({
      provider: config.provider,
      model: config.model,
      worktreePath,
      prompt: job.prompt ?? "",
    });
    const clineResult = await deps.exec(config.clineBin, clineArgs, {
      cwd: worktreePath,
      env: { ...process.env, CLINE_TRUST_WORKSPACE: "1" },
    });
    const summary = parseClineOutput(clineResult?.stdout ?? "") || FALLBACK_SUMMARY;
    const statusResult = await deps.exec("git", ["-C", worktreePath, "status", "--porcelain"]);
    await deps.exec("git", ["-C", worktreePath, "diff", "--stat"]);
    if (hasCommitableChanges(statusResult?.stdout ?? "")) {
      await deps.exec("git", [
        "-C",
        worktreePath,
        "add",
        "-A",
        "--",
        ".",
        ":(exclude)peaking_plan_v11.xlsx",
        ":(exclude,glob)**/peaking_plan_v11.xlsx",
      ]);
      await deps.exec("git", ["-C", worktreePath, "commit", "-m", commitMessage(job)]);
    }
    await deps.exec("git", ["-C", worktreePath, "push", "origin", job.branch]);
    const issue = issueNumber(job);
    const prResult = await deps.exec(
      "gh",
      [
        "pr",
        "create",
        "--draft",
        "--base",
        "master",
        "--head",
        job.branch,
        "--title",
        prTitle(job),
        "--body",
        prBody(job, summary),
      ],
      { cwd: worktreePath },
    );
    const prUrl = extractPrUrl(prResult?.stdout ?? "");
    if (!prUrl) {
      throw new Error("gh pr create did not return a pull request URL");
    }
    if (issue > 0) {
      await deps.exec(
        "gh",
        ["issue", "comment", String(issue), "--body", issueCommentBody(prUrl, summary)],
        { cwd: worktreePath },
      );
    }
    await deps.complete(job.id, { status: "pr_opened", pr_url: prUrl, summary });
    return { status: "pr_opened", pr_url: prUrl, summary };
  } catch (error) {
    const message = errorMessage(error);
    await deps.complete(job.id, { status: "failed", error: message });
    throw error;
  } finally {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }
}

export async function pollOnce(config, deps) {
  const job = await deps.claim(config);
  if (!job) {
    return null;
  }
  return processJob(job, deps);
}

async function main() {
  const config = loadConfig();
  if (!config.dispatcherUrl) {
    throw new Error("CLINE_DISPATCHER_URL is required");
  }
  if (!config.workerToken) {
    throw new Error("CLINE_WORKER_TOKEN is required");
  }
  const deps = createDeps(config);
  while (true) {
    try {
      await pollOnce(config, deps);
    } catch (error) {
      console.error(`[cline-worker] ${errorMessage(error)}`);
    }
    await delay(config.pollIntervalMs);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(errorMessage(error));
    process.exitCode = 1;
  });
}
