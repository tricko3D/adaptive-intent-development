import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContextError, PREDICTOR_SLOTS, predictionsFile } from './solo-lib.mjs';
import {
  appendLog, canonicalJson, contentHash, latestPacket, packetSettled, predictorConfig, predictorInputFile, readDecision, readPayload, slotAttempts,
  stampPredictions, storeContent,
} from './solo-ceo.mjs';

export const PREDICT_PROTOCOL = 'solo-predict/1';
export const CLAUDE_ADAPTER = 'solo-claude/1';
export const SIGNAL_KINDS = ['native', 'self-reported'];
export const RESPONSE_STATUSES = ['ok', 'error', 'incompatible'];
const TELEMETRY_COUNTS = ['input_tokens', 'output_tokens'];
const TELEMETRY_AMOUNTS = ['latency_ms', 'cost_usd'];
const PROBABILITY_SUM_TOLERANCE = 0.01;
const TAIL = 2000;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isUnit = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

/** The exact bytes every predictor receives: the protocol, the payload hash, and the canonical payload itself. */
export const requestEnvelope = (payloadHash, payload) => canonicalJson({ protocol: PREDICT_PROTOCOL, payload_hash: payloadHash, payload });

/**
 * Check a predictor's response against the payload it was given. Nothing is filled in: a signal the predictor
 * did not report stays absent.
 */
export function validateResponse(response, payload, payloadHash) {
  const problems = [];
  if (!isObject(response)) return { status: 'invalid', problems: ['the response is not a JSON object'] };
  if (response.protocol !== undefined && response.protocol !== PREDICT_PROTOCOL) problems.push(`protocol must be ${PREDICT_PROTOCOL}`);
  if (response.payload_hash !== undefined && response.payload_hash !== payloadHash) problems.push('payload_hash does not match the payload sent');
  const status = response.status ?? 'ok';
  if (!RESPONSE_STATUSES.includes(status)) problems.push(`status must be one of ${RESPONSE_STATUSES.join(', ')}`);
  if (status !== 'ok') {
    return problems.length ? { status: 'invalid', problems } : { status, error: isObject(response.error) ? response.error : { message: String(response.error ?? status) } };
  }
  const ids = payload.options.map((o) => o.id);
  if (!ids.includes(response.selected)) problems.push(`selected must be one of the option ids ${ids.join(', ')}`);
  const out = { selected: response.selected };
  if (response.probabilities !== undefined && response.probabilities !== null) {
    const p = response.probabilities;
    if (!isObject(p) || Object.keys(p).length !== ids.length || ids.some((id) => !(id in p))) problems.push(`probabilities give exactly one number per option id: ${ids.join(', ')}`);
    else if (Object.values(p).some((v) => !isUnit(v))) problems.push('each probability is a number from 0 to 1');
    else if (Math.abs(Object.values(p).reduce((a, b) => a + b, 0) - 1) > PROBABILITY_SUM_TOLERANCE) problems.push('probabilities must sum to 1');
    if (!SIGNAL_KINDS.includes(response.probability_kind)) problems.push(`probability_kind says whether the probabilities are ${SIGNAL_KINDS.join(' or ')}`);
    out.probabilities = p; out.probability_kind = response.probability_kind;
  }
  if (response.confidence !== undefined && response.confidence !== null) {
    if (!isUnit(response.confidence)) problems.push('confidence is a number from 0 to 1');
    if (!SIGNAL_KINDS.includes(response.confidence_kind)) problems.push(`confidence_kind says whether the confidence is ${SIGNAL_KINDS.join(' or ')}`);
    out.confidence = response.confidence; out.confidence_kind = response.confidence_kind;
  }
  if (!isObject(response.model) || typeof response.model.id !== 'string' || !response.model.id.trim() || typeof response.model.version !== 'string' || !response.model.version.trim()) {
    problems.push('model names the model\'s id and version');
  } else out.model = { id: response.model.id, version: response.model.version };
  for (const k of ['config', 'metadata']) {
    if (response[k] !== undefined && response[k] !== null && !isObject(response[k])) problems.push(`${k} is a JSON object`);
    else if (response[k]) out[k] = response[k];
  }
  if (response.telemetry !== undefined && response.telemetry !== null) {
    const t = response.telemetry;
    if (!isObject(t)) problems.push('telemetry is a JSON object');
    else {
      for (const k of TELEMETRY_COUNTS) if (t[k] !== undefined && t[k] !== null && !(Number.isInteger(t[k]) && t[k] >= 0)) problems.push(`telemetry.${k} is a whole number of 0 or more`);
      for (const k of TELEMETRY_AMOUNTS) if (t[k] !== undefined && t[k] !== null && !(typeof t[k] === 'number' && Number.isFinite(t[k]) && t[k] >= 0)) problems.push(`telemetry.${k} is a number of 0 or more`);
      out.telemetry = t;
    }
  }
  return problems.length ? { status: 'invalid', problems } : { status: 'ok', prediction: out };
}

/** Which slot, model, version, configuration, task and context policy produced a prediction; predictions are only ever compared within one. */
export function cohortOf(slot, transport, prediction, payload) {
  return contentHash(canonicalJson({
    slot, transport, model: prediction.model, config: prediction.config ?? null, task: payload.task?.version ?? null, context_policy: payload.context_policy ?? null,
  })).slice(0, 'sha256:'.length + 16);
}

const ISOLATED_ENV_DROP = /^(CLAUDE_PROJECT_DIR|CLAUDE_PLUGIN_ROOT|CLAUDE_PLUGIN_DATA|CLAUDE_ENV_FILE|CLAUDECODE|CLAUDE_CODE_ENTRYPOINT|CLAUDE_CODE_SSE_PORT)$/;
const isolatedEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !ISOLATED_ENV_DROP.test(k)));

/** Run a program with `input` on stdin in an empty directory of its own, so the project is never its working context. */
function run(program, args, input, timeoutMs) {
  const cwd = mkdtempSync(join(tmpdir(), 'solo-predict-'));
  return new Promise((resolvePromise) => {
    let stdout = ''; let stderr = ''; let timedOut = false; let settled = false;
    const done = (r) => { if (settled) return; settled = true; clearTimeout(timer); rmSync(cwd, { recursive: true, force: true }); resolvePromise(r); };
    let child;
    try { child = spawn(program, args, { cwd, env: isolatedEnv(), stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { done({ error: e.message }); return; }
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (e) => done({ error: e.message }));
    child.on('close', (code) => done({ code, stdout, stderr, timedOut }));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

const parseJson = (text) => { try { return { value: JSON.parse(text) }; } catch (e) { return { problem: `the response is not JSON: ${e.message}` }; } };

async function callCommand(cfg, body, timeoutMs) {
  const [program, ...args] = cfg.command.map(String);
  const r = await run(program, args, body, timeoutMs);
  if (r.timedOut) return { status: 'timeout' };
  if (r.error) return { status: 'unavailable', errors: [r.error] };
  if (r.code !== 0) return { status: 'unavailable', errors: [`exited ${r.code}: ${r.stderr.slice(-TAIL)}`] };
  const parsed = parseJson(r.stdout);
  return parsed.problem ? { status: 'invalid', errors: [parsed.problem] } : { response: parsed.value };
}

async function callHttp(cfg, body, timeoutMs) {
  const headers = { 'content-type': 'application/json' };
  for (const [name, variable] of Object.entries(cfg.headers ?? {})) {
    if (process.env[variable] === undefined) return { status: 'unavailable', errors: [`environment variable ${variable} for header ${name} is not set`] };
    headers[name] = process.env[variable];
  }
  let res;
  try { res = await fetch(cfg.url, { method: 'POST', headers, body, signal: AbortSignal.timeout(timeoutMs) }); } catch (e) {
    return e.name === 'TimeoutError' ? { status: 'timeout' } : { status: 'unavailable', errors: [e.cause?.message ?? e.message] };
  }
  const text = await res.text();
  const parsed = parseJson(text);
  if (!res.ok && (parsed.problem || !isObject(parsed.value) || !parsed.value.status)) return { status: 'unavailable', errors: [`HTTP ${res.status}: ${text.slice(-TAIL)}`] };
  return parsed.problem ? { status: 'invalid', errors: [parsed.problem] } : { response: parsed.value };
}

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

const claudeVersion = async () => {
  const r = await run('claude', ['--version'], '', 10000);
  return r.code === 0 ? r.stdout.trim() : null;
};

async function callClaude(cfg, body, payload, timeoutMs) {
  const args = claudeArgs(cfg, payload);
  const serialized = canonicalJson({ program: 'claude', args, stdin: body });
  const [r, version] = await Promise.all([run('claude', args, body, timeoutMs), claudeVersion()]);
  const input = { serialized };
  if (r.timedOut) return { status: 'timeout', input };
  if (r.error) return { status: 'unavailable', errors: [r.error], input };
  const parsed = parseJson(r.stdout);
  if (parsed.problem) return { status: r.code === 0 ? 'invalid' : 'unavailable', errors: [r.code === 0 ? parsed.problem : `exited ${r.code}: ${(r.stderr || r.stdout).slice(-TAIL)}`], input };
  const out = parsed.value;
  if (out.is_error || !isObject(out.structured_output)) return { status: 'error', errors: [String(out.result ?? out.subtype ?? 'no structured output').slice(-TAIL)], input };
  const u = out.usage ?? {};
  const model = Object.values(out.modelUsage ?? {})[0]?.canonicalModel ?? Object.keys(out.modelUsage ?? {})[0] ?? String(cfg.model);
  return {
    input,
    response: {
      protocol: PREDICT_PROTOCOL, status: 'ok', ...out.structured_output, probability_kind: 'self-reported', confidence_kind: 'self-reported',
      model: { id: model, version: model },
      config: { adapter: CLAUDE_ADAPTER, requested_model: String(cfg.model), effort: cfg.effort ?? null, system_prompt: contentHash(CLAUDE_SYSTEM_PROMPT) },
      metadata: { claude_code_version: version },
      telemetry: {
        input_tokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), output_tokens: u.output_tokens ?? 0,
        latency_ms: out.duration_ms ?? null, cost_usd: out.total_cost_usd ?? null,
      },
    },
  };
}

/** Send the envelope to one predictor and turn whatever happens into one record; a failure is recorded, never replaced. */
export async function predictWith(slot, cfg, body, payload, payloadHash) {
  const started = performance.now();
  const timeoutMs = cfg.timeout_seconds * 1000;
  let call;
  if (cfg.problems?.length) call = { status: 'unavailable', errors: cfg.problems.map((p) => `configuration: ${p}`) };
  else if (cfg.transport === 'claude') call = await callClaude(cfg, body, payload, timeoutMs);
  else if (cfg.transport === 'command') call = await callCommand(cfg, body, timeoutMs);
  else call = await callHttp(cfg, body, timeoutMs);
  const latency = Math.round(performance.now() - started);
  const serialized = call.input?.serialized ?? body;
  const harness = { transport: cfg.transport ?? null, latency_ms: latency, timeout_seconds: cfg.timeout_seconds ?? null, request_sha256: contentHash(body), input: { sha256: contentHash(serialized), stored: call.input ? predictorInputFile(contentHash(serialized)) : null } };
  if (!call.response) return { record: { predictor: slot, status: call.status, errors: call.errors ?? [], harness }, input: call.input };
  const checked = validateResponse(call.response, payload, payloadHash);
  if (checked.status !== 'ok') return { record: { predictor: slot, status: checked.status, errors: checked.problems ?? [], error: checked.error ?? null, harness }, input: call.input };
  const prediction = checked.prediction;
  return { record: { predictor: slot, status: 'ok', ...prediction, cohort: cohortOf(slot, cfg.transport, prediction, payload), harness }, input: call.input };
}

/**
 * Trusted runtime only: send one opened decision's immutable payload, byte for byte, to every configured predictor
 * at once, and record each result in that predictor's own log. A predictor that already succeeded on this payload is
 * not asked again; one that failed may be retried until the human answers. A record written after an answer never counts.
 */
export async function dispatchPredictions(root, id, { write = appendLog } = {}) {
  const packet = latestPacket(root, id);
  if (!packet) throw new ContextError(`${id} has no opened packet; run "solo-check decision open ${id}" first`);
  if (readDecision(root, id)?.hash !== packet.packet_hash) throw new ContextError(`${id} changed since its packet was opened; open it again first`);
  if (!packet.payload_hash) throw new ContextError(`${id} was opened before payloads existed; open it again so it gets one`);
  if (packetSettled(root, packet)) throw new ContextError(`${id} is already answered or decided; a prediction now would not be prospective`);
  const { payload } = readPayload(root, packet.payload_hash);
  const body = requestEnvelope(packet.payload_hash, payload);
  const config = predictorConfig(root);
  const due = PREDICTOR_SLOTS.filter((slot) => config.slots[slot] && !slotAttempts(root, slot, packet.payload_hash).ok);
  const results = await Promise.all(due.map((slot) => predictWith(slot, config.slots[slot], body, payload, packet.payload_hash)));
  const records = results.map(({ record, input }) => {
    if (input) storeContent(root, record.harness.input.stored, input.serialized);
    return write(root, predictionsFile(record.predictor), { decision: id, packet_hash: packet.packet_hash, payload_hash: packet.payload_hash, payload_revision: packet.payload_revision, ...record });
  });
  stampPredictions(root, write);
  return { decision: id, payload_hash: packet.payload_hash, dispatched: records.map((r) => ({ slot: r.predictor, status: r.status })) };
}
