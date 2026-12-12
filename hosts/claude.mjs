import { baseAgentType, canonicalJson, contentHash } from '../runtime/solo-ceo.mjs';
import { ContextError, isPlainObject as isObject } from '../runtime/solo-lib.mjs';
import { PREDICT_PROTOCOL, run } from '../runtime/solo-predict.mjs';
import { projectClaudeSettings } from '../runtime/claude-settings.mjs';
import { environment } from './environment.mjs';

const CLAUDE_ADAPTER = 'solo-claude/1';
const TAIL = 2000;
const parseJson = (text) => { try { return { value: JSON.parse(text) }; } catch (e) { return { problem: `the response is not JSON: ${e.message}` }; } };

export const CLAUDE_SYSTEM_PROMPT = 'You predict how one particular human will decide. The user message is a JSON decision payload. '
  + 'Follow its task instruction. Use only the payload: it is everything you know about this human and this decision. '
  + 'Report "selected" as an option id, "probabilities" with a number for every option id summing to 1, '
  + 'and "confidence" as a number from 0 to 1: how confident you are in this prediction overall.';

/** The JSON Schema the CEO model must answer in, built from the payload's own option ids. */
export function claudeSchema(payload) {
  const ids = payload.options.map((o) => o.id);
  return {
    type: 'object', additionalProperties: false, required: ['selected', 'probabilities', 'confidence'],
    properties: {
      selected: { type: 'string', enum: ids },
      probabilities: { type: 'object', additionalProperties: false, required: ids, properties: Object.fromEntries(ids.map((id) => [id, { type: 'number', minimum: 0, maximum: 1 }])) },
      confidence: { type: 'number', minimum: 0, maximum: 1 },
    },
  };
}

/** The isolated invocation: a fresh session with no tools, settings, plugins, hooks, MCP servers, CLAUDE.md, memory or history. */
export function claudeArgs(cfg, payload) {
  return [
    '-p', '--safe-mode', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence',
    '--output-format', 'json', '--json-schema', JSON.stringify(claudeSchema(payload)), '--system-prompt', CLAUDE_SYSTEM_PROMPT, '--model', String(cfg.model),
    ...(cfg.effort ? ['--effort', String(cfg.effort)] : []),
  ];
}

const invoke = (...args) => run(...args, environment());

const claudeVersion = async () => {
  const r = await invoke('claude', ['--version'], '', 10000);
  return r.code === 0 ? r.stdout.trim() : null;
};

async function callClaude(cfg, body, payload, timeoutMs) {
  const args = claudeArgs(cfg, payload);
  const serialized = canonicalJson({ program: 'claude', args, stdin: body });
  const [r, version] = await Promise.all([invoke('claude', args, body, timeoutMs), claudeVersion()]);
  const input = { serialized };
  if (r.timedOut) return { status: 'timeout', input };
  if (r.error) return { status: 'unavailable', errors: [r.error], input };
  const parsed = parseJson(r.stdout);
  if (parsed.problem) return { status: r.code === 0 ? 'invalid' : 'unavailable', errors: [r.code === 0 ? parsed.problem : `exited ${r.code}: ${(r.stderr || r.stdout).slice(-TAIL)}`], input };
  const out = parsed.value;
  if (out.is_error || !isObject(out.structured_output)) return { status: 'error', errors: [String(out.result ?? out.subtype ?? 'no structured output').slice(-TAIL)], input };
  const u = out.usage ?? {};
  const usage = Object.entries(out.modelUsage ?? {});
  if (usage.length !== 1) return { status: 'incompatible', errors: ['Claude did not report one model identity'], input };
  const model = usage[0][1]?.canonicalModel ?? usage[0][0];
  return {
    input,
    response: {
      protocol: PREDICT_PROTOCOL, status: 'ok', ...out.structured_output, probability_kind: 'self-reported', confidence_kind: 'self-reported',
      model: { id: model, version: model }, provider: out.provider ?? null,
      config: { adapter: CLAUDE_ADAPTER, requested_model: String(cfg.model), effort: cfg.effort ?? null, system_prompt: contentHash(CLAUDE_SYSTEM_PROMPT) },
      metadata: { claude_code_version: version },
      telemetry: {
        input_tokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), output_tokens: u.output_tokens ?? 0,
        latency_ms: out.duration_ms ?? null, cost_usd: out.total_cost_usd ?? null,
      },
    },
  };
}

const tools = new Map([
  ['Agent', 'spawn'], ['Task', 'spawn'], ['Skill', 'skill'], ['AskUserQuestion', 'question'], ['Bash', 'command'],
  ['Read', 'read'], ['Grep', 'read'], ['Glob', 'read'],
]);

const lifecycle = {
  PreToolUse: 'before', PostToolUse: 'after', PostToolUseFailure: 'after',
  UserPromptSubmit: 'context', SubagentStart: 'start', SubagentStop: 'finish', Stop: 'stop',
};

function normalize(input) {
  const tool = input.tool_input ?? {};
  const action = { kind: tools.get(input.tool_name) ?? 'edit' };
  if (action.kind === 'edit') action.paths = [tool.file_path ?? tool.notebook_path];
  if (action.kind === 'command') action.command = tool.command;
  if (action.kind === 'read') action.path = tool.file_path ?? tool.path;
  if (action.kind === 'spawn') action.children = [baseAgentType(tool.subagent_type || 'general-purpose')];
  if (action.kind === 'skill') action.skill = tool.skill ?? tool.command;
  return {
    kind: lifecycle[input.hook_event_name], action, cwd: input.cwd, session: input.session_id, call: input.tool_use_id,
    agent: input.agent_id ?? null, role: baseAgentType(input.agent_type), model: input.model,
    failed: input.hook_event_name === 'PostToolUseFailure', retry: input.stop_hook_active,
    message: input.last_assistant_message, transcript: input.agent_transcript_path,
  };
}

export const claude = {
  normalize, registerCommands,
  id: 'claude', version: CLAUDE_ADAPTER, environment, predict: callClaude,
  launch({ provider, model, effort }) {
    if (provider) throw new ContextError('Claude Code CLI cannot pin a provider independently');
    return ['claude', ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])];
  },
  capabilities: {
    binding: 'native', observedSettings: ['model'],
    nested: true, background: true, resume: true, interception: 'command hooks', questions: 'native', permissions: 'sandbox + hooks',
    isolatedPrediction: true, dispatch: ['nested', 'central'], cancellation: 'native', identity: 'agent + paired spawn',
    completion: 'Stop and SubagentStop', scheduling: 'CEO heartbeat', delegatedDecisions: true,
  },
};

function registerCommands(register) {
  register('claude-settings', {
    summary: 'print .claude/settings.json merged with the settings SoloFactory needs',
    usage: 'claude-settings [--local-servers] [--root DIR] [--json]',
    options: ['local-servers', 'root', 'json'], positionals: 0,
    help: () => 'Preview merged sandbox, ledger and tracker permissions. Use --local-servers for local verification servers. Review replacements before writing the file.',
  }, (opts, root) => {
    let result;
    try { result = projectClaudeSettings(root, { localServers: Boolean(opts['local-servers']) }); }
    catch (error) { throw new ContextError(error.message); }
    if (!opts.json) {
      for (const change of result.changed) console.error(`solo: replaces ${change.key}: ${JSON.stringify(change.from)} -> ${JSON.stringify(change.to)}`);
    }
    console.log(JSON.stringify(opts.json ? result : result.settings, null, 2));
  });
}
