#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AGENTS_SRC = path.join(ROOT, '.agents', 'agents');

const MODEL_MAP = {
  opus: {
    gemini: 'gemini-4-carbon',
    codex: { model: 'gpt-6.3-astra', effort: 'high' },
    opencode: 'litellm-opencode/opencode/gpt-6-luna',
  },
  sonnet: {
    gemini: 'gemini-4-hydrogen',
    codex: { model: 'gpt-6.2-sol', effort: 'medium' },
    opencode: 'litellm-opencode/opencode/glm-5.4',
  },
  haiku: {
    gemini: 'gemini-4-neon',
    codex: { model: 'gpt-6-luna', effort: 'low' },
    opencode: 'litellm-opencode/opencode/deepseek-v4.1-flash',
  },
};

const AGENT_OVERRIDES = {
  'ui-ux-tester': {
    codex: { model: 'gpt-6.1-terra', effort: 'medium' },
    geminiExtraTools: ['mcp_*'],
  },
};

const CLAUDE_TO_GEMINI_TOOLS = {
  Read: ['read_file', 'list_directory'],
  Write: ['write_file'],
  Edit: ['replace'],
  Grep: ['grep_search'],
  Glob: ['glob'],
  Bash: ['run_shell_command'],
  WebFetch: ['web_fetch'],
  WebSearch: ['google_web_search'],
};

function parseAgent(raw) {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error('Missing YAML frontmatter');
  const fm = {};
  for (const line of m[1].split('\n')) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    fm[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  const tools = (fm.tools || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  return {
    name: fm.name,
    description: fm.description,
    model: fm.model || 'sonnet',
    tools,
    body: m[2],
  };
}

function writeCleanDir(dir, files) {
  fs.mkdirSync(dir, { recursive: true });
  for (const entry of fs.readdirSync(dir)) {
    if (!(entry in files)) fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
  }
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), content);
  }
}

function ensureSymlink(linkPath, target) {
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  try {
    if (fs.lstatSync(linkPath).isSymbolicLink() && fs.readlinkSync(linkPath) === target) return;
    fs.rmSync(linkPath, { recursive: true, force: true });
  } catch {}
  fs.symlinkSync(target, linkPath);
}

function writeJson(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2) + '\n');
}

function tomlTripleQuote(str) {
  return `"""\n${str.replace(/\\/g, '\\\\').replace(/"""/g, '\\"\\"\\"').trimStart()}\n"""`;
}

const geminiFiles = {};
const codexFiles = {};
const opencodeFiles = {};

for (const file of fs.readdirSync(AGENTS_SRC).filter((f) => f.endsWith('.md')).sort()) {
  const slug = file.slice(0, -3);
  const raw = fs.readFileSync(path.join(AGENTS_SRC, file), 'utf8');
  const agent = parseAgent(raw);
  const tier = MODEL_MAP[agent.model];
  if (!tier) throw new Error(`Unknown model "${agent.model}" in ${file}`);
  const override = AGENT_OVERRIDES[slug] || {};

  const geminiTools = [
    ...new Set([
      ...agent.tools.flatMap((t) => CLAUDE_TO_GEMINI_TOOLS[t] || []),
      ...(override.geminiExtraTools || []),
    ]),
  ];
  geminiFiles[file] = [
    '---',
    `name: ${agent.name}`,
    `description: ${agent.description}`,
    'kind: local',
    'tools:',
    ...geminiTools.map((t) => `  - ${t}`),
    `model: ${override.gemini || tier.gemini}`,
    '---',
    agent.body,
  ].join('\n');

  const codexCfg = override.codex || tier.codex;
  const canWrite = agent.tools.includes('Write') || agent.tools.includes('Edit');
  const sandbox = canWrite ? 'workspace-write' : 'read-only';
  const desc = agent.description.startsWith('"') ? agent.description : JSON.stringify(agent.description);
  codexFiles[`${slug}.toml`] = [
    `name = ${JSON.stringify(agent.name)}`,
    `description = ${desc}`,
    `model = ${JSON.stringify(codexCfg.model)}`,
    `model_reasoning_effort = ${JSON.stringify(codexCfg.effort)}`,
    `sandbox_mode = ${JSON.stringify(sandbox)}`,
    `developer_instructions = ${tomlTripleQuote(agent.body)}`,
    '',
  ].join('\n');

  const ocPerms = [];
  if (!canWrite) ocPerms.push('  edit: deny', '  write: deny');
  if (!agent.tools.includes('Bash')) ocPerms.push('  bash: deny');
  const ocModel = override.opencode ?? tier.opencode;
  opencodeFiles[file] = [
    '---',
    `description: ${agent.description}`,
    'mode: subagent',
    ...(ocModel ? [`model: ${ocModel}`] : []),
    ...(ocPerms.length ? ['permission:', ...ocPerms] : []),
    '---',
    agent.body,
  ].join('\n');
}

ensureSymlink(path.join(ROOT, '.claude', 'agents'), '../.agents/agents');
ensureSymlink(path.join(ROOT, '.claude', 'skills'), '../.agents/skills');
ensureSymlink(path.join(ROOT, '.cline', 'skills'), '../.agents/skills');
ensureSymlink(path.join(ROOT, '.cline', 'hooks', 'PreToolUse.sh'), '../../.agents/hooks/block-pr-merge.sh');
ensureSymlink(path.join(ROOT, '.clinerules', 'hooks', 'PreToolUse'), '../../.agents/hooks/block-pr-merge.sh');

writeCleanDir(path.join(ROOT, '.gemini', 'agents'), geminiFiles);
writeCleanDir(path.join(ROOT, '.codex', 'agents'), codexFiles);
writeCleanDir(path.join(ROOT, '.opencode', 'agents'), opencodeFiles);

writeJson(path.join(ROOT, '.claude', 'settings.json'), {
  permissions: { deny: ['Bash(gh pr merge)', 'Bash(gh pr merge:*)'] },
  hooks: {
    PreToolUse: [
      {
        matcher: 'Bash',
        hooks: [{ type: 'command', command: '"$CLAUDE_PROJECT_DIR"/.agents/hooks/block-pr-merge.sh' }],
      },
    ],
  },
});

writeJson(path.join(ROOT, '.gemini', 'settings.json'), {
  hooks: {
    BeforeTool: [
      {
        matcher: 'run_shell_command',
        hooks: [{ type: 'command', command: '"$GEMINI_PROJECT_DIR"/.agents/hooks/block-pr-merge.sh' }],
      },
    ],
  },
});

writeJson(path.join(ROOT, '.codex', 'hooks.json'), {
  description: 'NoLift workspace guardrails: block merging GitHub pull requests.',
  hooks: {
    PreToolUse: [
      {
        matcher: 'Bash',
        hooks: [
          {
            type: 'command',
            command: '"$(git rev-parse --show-toplevel)/.agents/hooks/block-pr-merge.sh"',
            timeout: 10,
          },
        ],
      },
    ],
  },
});
