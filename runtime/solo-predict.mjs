import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContextError, PREDICTOR_SLOTS, predictionsFile } from './solo-lib.mjs';
import {
  appendLog, canonicalJson, contentHash, frozenDecision, latestPacket, packetSettled, predictorConfig, predictorInputFile, readDecision, slotAttempts,
  stampPredictions, storeContent,
} from './solo-ceo.mjs';

export const PREDICT_PROTOCOL = 'solo-predict/1';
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
    slot, transport, execution: prediction.execution ?? null, model: prediction.model, config: prediction.config ?? null, task: payload.task?.version ?? null, context_policy: payload.context_policy ?? null,
  })).slice(0, 'sha256:'.length + 16);
}

/** Run a program with `input` on stdin in an empty directory of its own, so the project is never its working context. */
export function run(program, args, input, timeoutMs, env) {
  const cwd = mkdtempSync(join(tmpdir(), 'solo-predict-'));
  return new Promise((resolvePromise) => {
    let stdout = ''; let stderr = ''; let timedOut = false; let settled = false;
    const done = (r) => { if (settled) return; settled = true; clearTimeout(timer); rmSync(cwd, { recursive: true, force: true }); resolvePromise(r); };
    let child; let timer;
    try { child = spawn(program, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { done({ error: e.message }); return; }
    timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (e) => done({ error: e.message }));
    child.on('close', (code) => done({ code, stdout, stderr, timedOut }));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

const parseJson = (text) => { try { return { value: JSON.parse(text) }; } catch (e) { return { problem: `the response is not JSON: ${e.message}` }; } };

async function callCommand(cfg, body, timeoutMs, env) {
  const [program, ...args] = cfg.command.map(String);
  const r = await run(program, args, body, timeoutMs, env);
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
  let res, text;
  try {
    res = await fetch(cfg.url, { method: 'POST', headers, body, signal: AbortSignal.timeout(timeoutMs) });
    text = await res.text();
  } catch (e) {
    return e.name === 'TimeoutError' ? { status: 'timeout' } : { status: 'unavailable', errors: [e.cause?.message ?? e.message] };
  }
  const parsed = parseJson(text);
  if (!res.ok && !['error', 'incompatible'].includes(parsed.value?.status)) return { status: 'unavailable', errors: [`HTTP ${res.status}: ${text.slice(-TAIL)}`] };
  return parsed.problem ? { status: 'invalid', errors: [parsed.problem] } : { response: parsed.value };
}

/** Send the envelope to one predictor and turn whatever happens into one record; a failure is recorded, never replaced. */
export async function predictWith(slot, cfg, body, payload, payloadHash, adapter) {
  const env = adapter?.environment?.() ?? process.env;
  const started = performance.now();
  const timeoutMs = cfg.timeout_seconds * 1000;
  let call;
  if (cfg.problems?.length) call = { status: 'unavailable', errors: cfg.problems.map((p) => `configuration: ${p}`) };
  else if (cfg.host && cfg.host !== adapter?.id) call = { status: 'incompatible', errors: ['Execution host differs from the pinned host'] };
  else if (cfg.transport === 'command') call = await callCommand(cfg, body, timeoutMs, env);
  else if (cfg.transport === 'http') call = await callHttp(cfg, body, timeoutMs);
  else if (!adapter?.predict || (cfg.transport !== 'host' && cfg.transport !== adapter.id)) {
    call = { status: 'unavailable', errors: [`No isolated ${cfg.host ?? cfg.transport} predictor on ${adapter?.id ?? 'this host'}. No model was substituted.`] };
  } else {
    try { call = await adapter.predict(cfg, body, payload, timeoutMs); }
    catch (error) { call = { status: 'unavailable', errors: [error.message] }; }
  }
  const latency = Math.round(performance.now() - started);
  const serialized = call.input?.serialized ?? body;
  const harness = { host: adapter?.id ?? null, adapter: adapter?.version ?? null, transport: cfg.transport ?? null, latency_ms: latency, timeout_seconds: cfg.timeout_seconds ?? null, request_sha256: contentHash(body), input: { sha256: contentHash(serialized), stored: call.input ? predictorInputFile(contentHash(serialized)) : null } };
  if (!call.response) return { record: { predictor: slot, status: call.status, errors: call.errors ?? [], harness }, input: call.input };
  const checked = validateResponse(call.response, payload, payloadHash);
  if (checked.status !== 'ok') return { record: { predictor: slot, status: checked.status, errors: checked.problems ?? [], error: checked.error ?? null, harness }, input: call.input };
  const prediction = checked.prediction;
  const providers = [call.response.provider, call.response.model.provider, prediction.config?.provider].filter((v) => v != null);
  if (new Set(providers).size > 1 || providers.some((p) => typeof p !== 'string' || !p.trim())) {
    return { record: { predictor: slot, status: 'invalid', errors: ['ambiguous provider identity'], harness }, input: call.input };
  }
  const provider = providers[0] ?? null;
  if ((cfg.provider && provider !== cfg.provider) || (cfg.model_id && prediction.model.id !== cfg.model_id)) {
    return { record: { predictor: slot, status: 'incompatible', errors: ['reported provider or model differs from the pinned identity'], harness }, input: call.input };
  }
  prediction.execution = {
    host: harness.host, adapter: harness.adapter, provider, model: prediction.model, inference: prediction.config ?? null,
  };
  return { record: { predictor: slot, status: 'ok', ...prediction, cohort: cohortOf(slot, cfg.transport, prediction, payload), harness }, input: call.input };
}

/**
 * Trusted runtime only: send one opened decision's immutable payload, byte for byte, to every configured predictor
 * at once, and record each result in that predictor's own log. A predictor that already succeeded on this payload is
 * not asked again; one that failed may be retried until the human answers. A record written after an answer never counts.
 */
export async function dispatchPredictions(root, id, { write = appendLog, adapter } = {}) {
  const packet = latestPacket(root, id);
  if (!packet) throw new ContextError(`${id} has no opened packet; run "solo-check decision open ${id}" first`);
  if (readDecision(root, id)?.hash !== packet.packet_hash) throw new ContextError(`${id} changed since its packet was opened; open it again first`);
  if (!packet.payload_hash) throw new ContextError(`${id} was opened before payloads existed; open it again so it gets one`);
  if (packetSettled(root, packet)) throw new ContextError(`${id} is already answered or decided; a prediction now would not be prospective`);
  const payload = frozenDecision(root, packet);
  const body = requestEnvelope(packet.payload_hash, payload);
  const config = predictorConfig(root);
  const due = PREDICTOR_SLOTS.filter((slot) => config.slots[slot] && !slotAttempts(root, slot, packet.payload_hash).ok);
  const results = await Promise.all(due.map((slot) => predictWith(slot, config.slots[slot], body, payload, packet.payload_hash, adapter)));
  const records = results.map(({ record, input }) => {
    if (input) storeContent(root, record.harness.input.stored, input.serialized);
    return write(root, predictionsFile(record.predictor), { decision: id, packet_hash: packet.packet_hash, payload_hash: packet.payload_hash, payload_revision: packet.payload_revision, ...record });
  });
  stampPredictions(root, write);
  return { decision: id, payload_hash: packet.payload_hash, dispatched: records.map((r) => ({ slot: r.predictor, status: r.status })) };
}
