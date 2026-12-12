import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { canonicalJson, contentHash } from '../runtime/solo-ceo.mjs';
import { isPlainObject } from '../runtime/solo-lib.mjs';
import { PREDICT_PROTOCOL, run } from '../runtime/solo-predict.mjs';

const version = '1.19.6';
export const predictionPrompt = 'Predict the human decision using only this JSON envelope and its task instruction. Return only a JSON object with selected (option id), probabilities (one number per option id summing to 1) and confidence (number from 0 to 1).';
const unavailable = (message) => ({ status: 'unavailable', errors: [message] });
const only = (object, keys) => isPlainObject(object) && Object.keys(object).every((key) => keys.includes(key));

function providerConfig(file, cfg) {
  if (!file || !isAbsolute(file) || !/^[\w.-]+$/.test(cfg.provider ?? '') || !/^[\w.:/@+-]+$/.test(cfg.model ?? '')) return null;
  if (cfg.effort != null) return null;
  let config;
  try { config = JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
  if (!isPlainObject(config) || Object.keys(config).length !== 1 || !isPlainObject(config.provider)
    || Object.keys(config.provider).length !== 1 || !Object.hasOwn(config.provider, cfg.provider)) return null;
  const provider = config.provider[cfg.provider];
  if (!only(provider, ['name', 'npm', 'options', 'models']) || provider.npm !== '@ai-sdk/openai-compatible' ||
    !only(provider.options, ['baseURL', 'apiKey']) || !only(provider.models, [cfg.model]) ||
    !only(provider.models[cfg.model], ['id', 'name', 'limit'])) return null;
  const { baseURL, apiKey } = provider.options;
  if (typeof baseURL !== 'string' || !URL.canParse(baseURL)) return null;
  const url = new URL(baseURL);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
  if (apiKey !== undefined && !/^\{env:SOLO_PREDICT_[A-Z0-9_]+\}$/.test(apiKey)) return null;
  if ((provider.models[cfg.model].id ?? cfg.model) !== (cfg.model_id ?? cfg.model)) return null;
  const serialized = canonicalJson(config);
  if (/\{(?:file|env):/.test(canonicalJson({ ...provider, options: { baseURL } }))) return null;
  return { provider: config.provider, hash: contentHash(serialized) };
}

function environment(home, config, variables) {
  const env = {
    PATH: variables.PATH, HOME: home, USERPROFILE: home,
    XDG_CACHE_HOME: join(home, 'cache'), XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data'), XDG_STATE_HOME: join(home, 'state'),
    OPENCODE_CONFIG_CONTENT: JSON.stringify(config), OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_DISABLE_DEFAULT_PLUGINS: '1', OPENCODE_DISABLE_EXTERNAL_SKILLS: '1', OPENCODE_DISABLE_CLAUDE_CODE: '1',
    OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOCOMPACT: '1', npm_config_offline: 'true',
  };
  for (const [, name] of env.OPENCODE_CONFIG_CONTENT.matchAll(/\{env:(SOLO_PREDICT_[A-Z0-9_]+)\}/g)) {
    if (!variables[name]) throw new Error('Missing predictor credential');
    env[name] = variables[name];
  }
  return env;
}

export function predictionResult(stdout, observed, request, configHash) {
  const events = stdout.trim().split('\n').map((line) => JSON.parse(line));
  if (events.map((e) => e.type).join(',') !== 'step_start,text,step_finish' ||
      events.some((e) => e.sessionID !== observed.session || e.part.messageID !== events[0].part.messageID) ||
      events[2].part.reason !== 'stop' || observed.provider !== request.provider || observed.model !== request.id ||
      observed.variant !== request.variant || !observed.session) return unavailable('Expected one isolated, attributable OpenCode response');
  const { selected, probabilities, confidence } = JSON.parse(events[1].part.text);
  const { session, provider, model, ...inference } = observed;
  const usage = events[2].part.tokens;
  return {
    input: { serialized: canonicalJson({ system: request.system, message: request.body, tools: [], model, provider, inference }) },
    response: {
      protocol: PREDICT_PROTOCOL, status: 'ok', selected, probabilities, confidence,
      probability_kind: 'self-reported', confidence_kind: 'self-reported',
      model: { id: model, version: model }, provider,
      config: { ...inference, requested_model: request.model, opencode_version: version, provider_config: configHash, system_prompt: contentHash(request.system) },
      telemetry: { input_tokens: usage?.input, output_tokens: usage?.output, cost_usd: events[2].part.cost },
    },
  };
}

export async function predictOpenCode(cfg, body, payload, timeoutMs, { program = 'opencode', variables = process.env } = {}) {
  const selected = providerConfig(variables.SOLO_OPENCODE_PREDICT_CONFIG, cfg);
  if (!selected) return unavailable('OpenCode isolation requires a dedicated SOLO_OPENCODE_PREDICT_CONFIG with the pinned compatible provider and model, without a variant');
  const home = mkdtempSync(join(tmpdir(), 'solo-opencode-'));
  try {
    const model = cfg.provider + '/' + cfg.model;
    const permission = { '*': 'deny' };
    const config = {
      enabled_providers: [cfg.provider], provider: selected.provider, model, small_model: model, permission,
      snapshot: false, share: 'disabled', autoupdate: false, compaction: { auto: false, prune: false },
      agent: { 'solo-predict': { mode: 'primary', description: 'One isolated decision prediction', permission } },
      plugin: [new URL('./opencode-isolation.mjs', import.meta.url).href],
    };
    const env = environment(home, config, variables);
    const start = performance.now();
    const check = await run(program, ['--version'], '', Math.min(timeoutMs, 10000), environment(home, {}, variables));
    if (check.code !== 0 || check.stdout.trim() !== version) return unavailable('Isolated predictions require OpenCode ' + version);
    const request = {
      system: predictionPrompt, body, provider: cfg.provider, model: cfg.model, id: cfg.model_id ?? cfg.model,
      variant: null, nonce: randomUUID(),
    };
    writeFileSync(join(home, 'request.json'), JSON.stringify(request), { flag: 'wx', mode: 0o600 });
    const args = ['run', '--format', 'json', '--agent', 'solo-predict', '--model', model, '--title', 'Prediction'];
    const remaining = Math.floor(timeoutMs - (performance.now() - start));
    if (remaining <= 0) return { status: 'timeout' };
    const result = await run(program, args, request.nonce, remaining, env);
    if (result.timedOut) return { status: 'timeout' };
    const observed = join(home, 'observed.json');
    if (result.code !== 0 || !existsSync(observed)) return unavailable('OpenCode did not attest an isolated invocation');
    try { return predictionResult(result.stdout, JSON.parse(readFileSync(observed, 'utf8')), request, selected.hash); }
    catch { return { status: 'invalid', errors: ['Expected a single JSON prediction'] }; }
  } finally { rmSync(home, { recursive: true, force: true }); }
}
