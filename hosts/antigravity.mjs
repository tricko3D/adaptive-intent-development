import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ContextError, HOST_FILE, HOST_LOCK, HOST_NEXT, LEDGER_FILES, SOLO_VERSION, WORKTREES_DIR, findProjectRoot, ledgerRoot } from '../runtime/solo-lib.mjs';
import { controlFiles, environment } from './environment.mjs';

export function permissions(root) {
  const dir = join(root, WORKTREES_DIR);
  const roots = [root, ...(existsSync(dir) ? readdirSync(dir).map((name) => join(dir, name)) : [])];
  if (roots.some((path) => /[\r\n()*]/.test(path))) throw new ContextError('Cannot represent this workspace with native permission rules');
  const protectedWrites = [...LEDGER_FILES, HOST_FILE, HOST_LOCK, HOST_NEXT, '.agent-dev/operation', '.agent-dev/evidence',
    '.agent-dev/interop', '.agent-dev/runs', '.agent-dev/predictors.yaml', '.agent-dev/delegation.yaml', '.agent-dev/mission.md',
    '.agent-dev/backlog.yaml', '.agents', '.codex', '.opencode', '.claude', ...controlFiles];
  return {
    ask: ['write_file(*)'],
    deny: ['command(*)', 'mcp(*)', 'read_url(*)', ...roots.flatMap((base) => [
      ...['.git', '.agent-dev/ceo'].map((name) => `read_file(${join(base, name)})`),
      ...protectedWrites.map((name) => `write_file(${join(base, name)})`),
    ])],
  };
}

export function workerSettings(root, home = homedir()) {
  const file = join(home, '.gemini/antigravity-cli/settings.json');
  const rules = permissions(root);
  if (existsSync(file)) {
    const saved = JSON.parse(readFileSync(file, 'utf8')).permissions;
    for (const key of ['ask', 'deny']) {
      if (saved?.[key] === undefined) continue;
      if (!Array.isArray(saved[key]) || saved[key].some((rule) => typeof rule !== 'string')) throw new ContextError('Unexpected Antigravity permission format');
      rules[key] = [...new Set([...saved[key], ...rules[key]])];
    }
  }
  return { toolPermission: 'strict', permissions: rules };
}

function tool({ name, args = {} } = {}) {
  if (name === 'read_file') return { kind: 'read', path: args.Path };
  if (['write_file', 'edit_file'].includes(name) && !args.ArtifactMetadata) return { kind: 'edit', paths: [args.Path] };
  if (name === 'run_command' && !args.IsDaemon) return { kind: 'command', command: args.CommandLine, elevated: args.BypassSandbox };
  if (name === 'invoke_subagent' && Array.isArray(args.Subagents) && args.Subagents.every((s) => !s.Workspace && /^solo-[a-z-]+$/.test(s.TypeName))) {
    return { kind: 'spawn', children: args.Subagents.map((s) => s.TypeName.slice(5)) };
  }
  return { kind: 'unsupported' };
}

function normalize(input, root) {
  if (input.workspacePaths?.length !== 1 || realpathSync(input.workspacePaths[0]) !== root) throw new ContextError('Mount only the selected SoloFactory workspace');
  const base = { cwd: input.cwd, session: input.conversationId, model: input.modelName };
  switch (input.hookEventName) {
    case 'SessionStart':
    case 'PreInvocation': return { ...base, kind: 'context', incremental: input.hookEventName === 'PreInvocation' };
    case 'PreToolUse':
    case 'PostToolUse': return {
      ...base, call: input.toolCall?.id, kind: input.hookEventName === 'PreToolUse' ? 'before' : 'after',
      action: tool(input.toolCall), failed: Boolean(input.error),
    };
    case 'Stop': return { ...base, kind: 'stop', retry: input.continuationActive || !input.fullyIdle || input.terminationReason !== 'NO_TOOL_CALL' };
    default: throw new ContextError('Unknown Antigravity event');
  }
}

function respond(event, { block, context }, normalized) {
  if (event === 'PostToolUse') return {};
  if (event === 'PreInvocation') {
    if (block) return { terminationBehavior: 'terminate', injectSteps: [{ errorMessage: { userMessage: block } }] };
    if (!context) return {};
  }
  if (event === 'PreToolUse') {
    if (block) return { decision: 'deny', reason: block };
    return { decision: ['edit', 'spawn', 'command'].includes(normalized?.action?.kind) ? 'force_ask' : 'allow' };
  }
  if (event === 'Stop') return block ? { decision: 'continue', reason: block } : { decision: 'stop' };
  return { injectSteps: [{ systemMessage: { systemMessage: context ?? block } }] };
}

export const antigravity = {
  id: 'antigravity', version: 'solo-antigravity/1', normalize, respond, canDelegate: true, environment, controlFiles, permissions,
  plugin: {
    manifest: { name: 'solofactory', displayName: 'SoloFactory', version: SOLO_VERSION, description: 'An engineering organization supervised by the human.' },
    root(input) {
      if (!Array.isArray(input.workspacePaths)) throw new ContextError('Missing workspace roots');
      const roots = input.workspacePaths.map((path) => realpathSync(path));
      const projects = roots.map(findProjectRoot);
      if (!projects.some(Boolean)) return null;
      if (roots.length !== 1 || ledgerRoot(projects[0]) !== roots[0]) throw new ContextError('Mount only the selected SoloFactory workspace');
      return roots[0];
    },
    passthrough: (event) => event === 'PreToolUse' ? { decision: 'allow' } : {},
    directory() {
      const list = JSON.parse(execFileSync('agy', ['plugin', 'list', '--json'], { encoding: 'utf8', timeout: 15000 }));
      const plugin = list.find((p) => p.name === 'solofactory' && p.enabled);
      if (!plugin) throw new ContextError('No enabled SoloFactory plugin in Antigravity');
      return realpathSync(plugin.path);
    },
  },
  launch({ provider, model, effort }, scope, root) {
    if (provider) throw new ContextError('Antigravity CLI cannot pin a provider independently');
    return ['agy', '--sandbox', '--settings', JSON.stringify(root ? workerSettings(root) : { toolPermission: 'strict' }),
      ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])];
  },
  capabilities: {
    binding: 'operator', observedSettings: ['model'],
    nested: false, background: true, resume: false, interception: 'workspace hooks', questions: 'terminal', permissions: 'tool lists + hooks',
    isolatedPrediction: false, dispatch: ['central'], cancellation: 'operator', identity: 'conversation only',
    completion: 'Stop + operator evidence review', scheduling: 'supervised', delegatedDecisions: false,
  },
  guidance: 'Use /solo-ceo and /solo-<skill>. Use custom solo-<role> agents for read-only reports. Route help through the CTO. Artifacts and chat do not grant approval.',
  files({ roles, command, bundled, ceo }) {
    const handler = (name) => ({ type: 'command', command: command(name) });
    const files = {
      '.agents/agents/solo-ceo.md': `---
name: solo-ceo
description: "Route product work and hand decisions to the human through SoloFactory."
tools:
  - read_file
  - invoke_subagent
subagent: false
mainAgent: true
model: inherit
---

Use the CEO role only after the human binds the session. Route formal decisions through the operator's terminal.

${bundled ? ceo : 'Load .agents/skills/solo-ceo/SKILL.md and its execution guide.'}
`,
      '.agents/hooks.json': JSON.stringify({ solofactory: {
        SessionStart: [handler('SessionStart')], PreInvocation: [handler('PreInvocation')],
        PreToolUse: [{ matcher: '*', hooks: [handler('PreToolUse')] }],
        PostToolUse: [{ matcher: 'edit_file|write_file', hooks: [handler('PostToolUse')] }], Stop: [handler('Stop')],
      } }, null, 2),
    };
    for (const { role, description, prompt } of roles) {
      files[`.agents/agents/solo-${role}.md`] = `---
name: solo-${role}
description: ${JSON.stringify(description)}
tools:
  - read_file
subagent: true
mainAgent: false
model: inherit
---

${prompt}
`;
    }
    return files;
  },
};
