import { ContextError } from '../runtime/solo-lib.mjs';
import { controlFiles, environment } from './environment.mjs';
import { verifyCodex, workspaceRules } from './codex-discovery.mjs';

function patchPaths(command) {
  const lines = String(command).trim().split(/\r?\n/);
  if (lines.shift() !== '*** Begin Patch' || lines.pop() !== '*** End Patch') return [];
  const paths = [];
  for (const line of lines) {
    if (!line.trimStart().startsWith('***')) continue;
    const match = line.match(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (\S+)$/);
    if (!match) return [];
    paths.push(match[1]);
  }
  return paths;
}

function tool(name, args) {
  if (name === 'Bash') return { kind: 'command', command: args.command, elevated: args.sandbox_permissions === 'require_escalated' };
  if (name === 'apply_patch') return { kind: 'edit', paths: patchPaths(args.command) };
  if (name === 'spawn_agent' && !args.fork_context && (args.fork_turns ?? 'none') === 'none' && /^solo_[a-z_]+$/.test(args.agent_type)) {
    return { kind: 'spawn', children: [args.agent_type.slice(5).replaceAll('_', '-')] };
  }
  if (['update_plan', 'wait_agent'].includes(name)) return { kind: 'inspect' };
  return { kind: 'unsupported' };
}

function normalize(input) {
  const base = { cwd: input.cwd, session: input.session_id, model: input.model };
  switch (input.hook_event_name) {
    case 'SessionStart':
    case 'UserPromptSubmit': return { ...base, session: input.agent_id ?? base.session, kind: 'context' };
    case 'PreToolUse':
    case 'PostToolUse': return {
      ...base, session: input.agent_id ?? base.session, sharedSession: !input.agent_id, call: input.tool_use_id,
      kind: input.hook_event_name === 'PreToolUse' ? 'before' : 'after', action: tool(input.tool_name, input.tool_input ?? {}),
    };
    case 'SubagentStart':
    case 'SubagentStop': return {
      ...base, kind: input.hook_event_name === 'SubagentStart' ? 'start' : 'finish', agent: input.agent_id,
      role: input.agent_type?.replace(/^solo_/, '').replaceAll('_', '-'), message: input.last_assistant_message, transcript: input.agent_transcript_path,
    };
    case 'Stop': return { ...base, kind: 'stop', message: input.last_assistant_message, retry: input.stop_hook_active };
    default: throw new ContextError('Unknown Codex event');
  }
}

function respond(event, { block, context }) {
  if (event === 'PreToolUse' && block) return { hookSpecificOutput: { hookEventName: event, permissionDecision: 'deny', permissionDecisionReason: block } };
  if (context) return { hookSpecificOutput: { hookEventName: event, additionalContext: context } };
  return block ? { decision: 'block', reason: block } : {};
}

export const codex = {
  id: 'codex', version: 'solo-codex/1', normalize, respond, canDelegate: true, environment, controlFiles, verify: verifyCodex,
  launch({ provider, model, effort }, scope) {
    const rules = Object.entries(workspaceRules(scope)).map(([path, mode]) => `${JSON.stringify(path)}="${mode}"`);
    return ['codex', '--strict-config', '-c', 'agents.enabled=false', '-c', 'approval_policy="never"', '-c', 'default_permissions="solo"',
      '-c', 'permissions.solo.extends=":read-only"', '-c', `permissions.solo.filesystem={":workspace_roots"={${rules.join(',')}}}`,
      ...(provider ? ['-c', `model_provider=${JSON.stringify(provider)}`] : []), ...(model ? ['--model', model] : []),
      ...(effort ? ['-c', `model_reasoning_effort=${JSON.stringify(effort)}`] : [])];
  },
  capabilities: {
    binding: 'operator', observedSettings: ['model'],
    nested: false, background: true, resume: false, interception: 'trusted command hooks', questions: 'terminal', permissions: 'profile + hooks',
    isolatedPrediction: false, dispatch: ['central'], cancellation: 'operator', identity: 'session + child when reported',
    completion: 'Stop and SubagentStop', scheduling: 'supervised', delegatedDecisions: false,
  },
  guidance: 'Use $solo-ceo and $solo-<skill>. Dispatch fresh solo_<role> agents from a bound manager. Report help to the CTO. Use a new primary session for writes.',
  files({ roles, command }) {
    const events = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'SubagentStart', 'SubagentStop', 'Stop'];
    const hooks = Object.fromEntries(events.map((event) => [event, [{ hooks: [{ type: 'command', command: command(event), timeout: 60 }] }]]));
    const files = {
      '.codex/hooks.json': JSON.stringify({ hooks }, null, 2),
      '.codex/config.toml': `approval_policy = "never"
default_permissions = "solo"

[permissions.solo]
extends = ":read-only"

[permissions.solo.filesystem.":workspace_roots"]
${Object.entries(workspaceRules([])).map(([path, mode]) => `${JSON.stringify(path)} = "${mode}"`).join('\n')}
`,
    };
    for (const { role, description, prompt } of roles) {
      const name = 'solo_' + role.replaceAll('-', '_');
      files[`.codex/agents/${name}.toml`] = `name = "${name}"\ndescription = ${JSON.stringify(description)}\ndeveloper_instructions = ${JSON.stringify(prompt)}\n`;
    }
    return files;
  },
};
