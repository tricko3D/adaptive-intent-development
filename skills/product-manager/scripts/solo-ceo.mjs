import { randomInt } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  AGENT_COMMITS_FILE, CEO_DIR, ContextError, DECISIONS_DIR, DELEGATED_DECISIONS_FILE, DELEGATION_FILE, DELEGATION_TARGET, FEATURES_DIR,
  OUTCOMES_FILE, PACKETS_FILE, PREDICTIONS_FILE, PREDICTION_STAMPS_FILE, RECORD_PATHS_OUTSIDE_PRODUCT, REFINED_VISION_FILE, SEVERITIES, STATE_DIR,
  SWARM_FILE, UsageError, VISION_TARGET, backlogReport, currentRevision, docRevision, evaluateApproval, fileRevision, findTable, cell, globToRegExp,
  headerField, isGitRepository, ledgerRoot, loadLedger, loadLocalIssues, operationState, operationStatus, parseYaml, readContracts, readFrictionLog, readJsonl,
  validateProject,
} from './solo-lib.mjs';

export const SOLO_AGENT_TYPES = ['cto', 'product-manager', 'product-analyst', 'qa-lead', 'tech-lead', 'developer', 'reviewer', 'qa-engineer', 'predictor', 'researcher'];
export const SPAWN_TABLE = {
  cto: ['tech-lead', 'reviewer', 'qa-engineer', 'product-analyst'],
  'product-manager': ['product-analyst', 'qa-lead', 'researcher'],
  'tech-lead': ['developer', 'reviewer', 'qa-engineer'],
};
export const ROLE_SKILLS = ['cto', 'product-manager', 'product-analyst', 'qa-lead', 'tech-lead', 'developer', 'reviewer', 'qa-engineer'];
export const ROOT_ONLY_SKILLS = ['ceo', 'accept'];

export const DECISION_STATUS = ['exploring', 'open', 'decided', 'delegated', 'withdrawn'];
export const DECISION_KINDS = ['discovery', 'refinement', 'verification', 'priority', 'architecture', 'approval', 'acceptance', 'vision', 'mission',
  'authority', 'security', 'budget', 'deployment', 'destructive', 'other'];
export const DELEGABLE_KINDS = ['refinement'];
export const EXPOSURES = ['neutral', 'assisted'];
export const OPTION_FIELDS = ['Evidence', 'Risks', 'Trade-offs', 'Consequences'];
export const RECOMMEND_OPTION = 'Need a recommendation';
export const RECOMMEND_DESCRIPTION = 'Show me a recommendation before I decide. This decision then counts as assisted.';
export const MAX_PACKET_OPTIONS = 3;
export const APPROVE_AS_PRESENTED = 'Approve as presented';
export const NOT_AS_PRESENTED = 'Not as presented';
const RECOMMENDATION_RE = /\(recommended\)|\brecommend(?:s|ed|ation|ing)?\b|\bwe suggest\b|\bi would (?:choose|pick|go with)\b|\bbest option\b|\bpreferred option\b|\byou should (?:choose|pick)\b/i;
const DECISION_ID_RE = /^D-\d{4,}$/;
const CONFIDENCE_LEVEL_DEFAULT = 0.95;
const CUTOFFS = [0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.99];

const isIso = (s) => typeof s === 'string' && !Number.isNaN(Date.parse(s));
const nonEmpty = (s) => typeof s === 'string' && s.trim() !== '';
const strip = (s) => String(s ?? '').trim().replace(/^`(.*)`$/, '$1');
const empty = (s) => ['', '-', 'none', 'n/a', 'null', 'pending'].includes(strip(s).toLowerCase());
const ceoRoot = (root) => ledgerRoot(resolve(root));
const lines = (text) => text.replace(/\r\n?/g, '\n').split('\n');

export const baseAgentType = (t) => String(t ?? '').replace(/^solo:/, '');
export const baseSkill = (s) => String(s ?? '').trim().replace(/^\//, '').replace(/^solo:/, '').split(/\s/)[0];

function readLog(root, rel) {
  const abs = join(ceoRoot(root), rel);
  if (!existsSync(abs)) return { items: [], errors: [], text: '' };
  const text = readFileSync(abs, 'utf8');
  return { ...readJsonl(text, rel), text };
}

/** Trusted runtime (the hook) or the solo-check command that owns the log: append one JSON record. */
export function appendLog(root, rel, record) {
  const abs = join(ceoRoot(root), rel);
  mkdirSync(dirname(abs), { recursive: true });
  const full = { timestamp: new Date().toISOString(), ...record };
  appendFileSync(abs, `${JSON.stringify(full)}\n`);
  return full;
}


/** Whether an agent of `callerType` (none for the main session) may start an agent of `requestedType`. */
export function spawnDecision({ callerId, callerType, requestedType }) {
  if (!callerId) return { allowed: true };
  const caller = baseAgentType(callerType);
  const child = baseAgentType(requestedType || 'general-purpose');
  const allowed = SPAWN_TABLE[caller] ?? [];
  if (allowed.includes(child)) return { allowed: true };
  if (!allowed.length) return { allowed: false, reason: `${caller || 'this agent'} is not a manager and starts no agents; report what you need to whoever started you` };
  return { allowed: false, reason: `${caller} may start only ${allowed.join(', ')}, not ${child}` };
}

/** Whether `skill` may run in this agent: role skills only in their own agent type, the CEO and accept only in the main session. */
export function skillDecision({ callerId, callerType, skill }) {
  if (!callerId) return { allowed: true };
  const s = baseSkill(skill);
  if (ROOT_ONLY_SKILLS.includes(s)) return { allowed: false, reason: `${s} runs only in the human's main session; report to whoever started you instead` };
  if (ROLE_SKILLS.includes(s) && baseAgentType(callerType) !== s) return { allowed: false, reason: `the ${s} role belongs to ${s} agents; you are ${baseAgentType(callerType) || 'another agent'}` };
  return { allowed: true };
}

/** Agents the hook saw start and stop, with each one's parent. */
export function swarmState(root) {
  const log = readLog(root, SWARM_FILE);
  const agents = new Map(); const pending = [];
  for (const { value: e } of log.items) {
    if (e.event === 'spawn-requested') { pending.push({ ...e, paired: false }); continue; }
    if (e.event === 'started') {
      const known = agents.get(e.agent_id);
      if (known) { known.resumed.push(e.timestamp); known.stopped_at = null; continue; }
      agents.set(e.agent_id, {
        agent_id: e.agent_id, agent_type: baseAgentType(e.agent_type), parent_id: e.parent_id ?? null, parent_type: e.parent_type ?? null,
        started_at: e.timestamp, stopped_at: null, report: null, resumed: [],
      });
      continue;
    }
    if (e.event === 'stopped') {
      const a = agents.get(e.agent_id);
      if (a) { a.stopped_at = e.timestamp; a.report = e.report ?? null; }
    }
  }
  const list = [...agents.values()];
  return {
    agents: list, pending: pending.filter((p) => !p.paired), errors: log.errors,
    byId: (id) => agents.get(id) ?? null,
    children: (id) => list.filter((a) => a.parent_id === (id ?? null)),
  };
}

/** Pair a starting agent with the oldest unpaired spawn request for its type, so its parent is known. */
export function recordAgentStart(root, { agentId, agentType, write = appendLog }) {
  const log = readLog(root, SWARM_FILE).items.map((x) => x.value);
  if (log.some((e) => e.event === 'started' && e.agent_id === agentId)) return write(root, SWARM_FILE, { event: 'started', agent_id: agentId, agent_type: agentType });
  const paired = new Set(log.filter((e) => e.event === 'started' && e.request_index != null).map((e) => e.request_index));
  const type = baseAgentType(agentType);
  let requestIndex = null; let parent = null;
  log.forEach((e, k) => {
    if (requestIndex === null && e.event === 'spawn-requested' && baseAgentType(e.child_type) === type && !paired.has(k)) { requestIndex = k; parent = e; }
  });
  return write(root, SWARM_FILE, {
    event: 'started', agent_id: agentId, agent_type: agentType, request_index: requestIndex,
    parent_id: parent?.parent_id ?? null, parent_type: parent?.parent_type ?? null,
  });
}


function sectionLines(text, heading) {
  const L = lines(text);
  const start = L.findIndex((l) => /^## /.test(l) && l.replace(/^##\s+/, '').trim().toLowerCase() === heading.toLowerCase());
  if (start < 0) return null;
  const end = L.findIndex((l, k) => k > start && /^## /.test(l));
  return { start: start + 1, body: L.slice(start + 1, end < 0 ? L.length : end) };
}

/** The packet of a decision record: its question and options, each with a summary and the four required fields. */
export function parsePacket(text) {
  const sec = sectionLines(text, 'Packet');
  const problems = [];
  if (!sec) return { question: null, options: [], text: '', problems: ['needs a "## Packet" section with the question and its options'] };
  const body = sec.body.join('\n').trim();
  const question = (body.match(/^Question:\s*(.+)$/m)?.[1] ?? '').trim();
  if (!question) problems.push('the packet needs a "Question:" line');
  const options = [];
  let current = null;
  for (const l of sec.body) {
    const h = l.match(/^###\s+(.+?)\s*$/);
    if (h) { current = { label: h[1], summary: '', fields: {} }; options.push(current); continue; }
    if (!current) continue;
    const f = l.match(/^-\s+([A-Za-z-]+):\s*(.*)$/);
    if (f && OPTION_FIELDS.some((k) => k.toLowerCase() === f[1].toLowerCase())) { current.fields[OPTION_FIELDS.find((k) => k.toLowerCase() === f[1].toLowerCase())] = f[2].trim(); continue; }
    if (l.trim() && !current.summary && !Object.keys(current.fields).length) current.summary = l.trim();
  }
  if (options.length < 2) problems.push('the packet needs at least two options, each a "### <label>" heading');
  if (options.length > MAX_PACKET_OPTIONS) problems.push(`the packet has ${options.length} options; at most ${MAX_PACKET_OPTIONS} fit beside "${RECOMMEND_OPTION}"`);
  const labels = new Set();
  for (const o of options) {
    if (labels.has(o.label)) problems.push(`option "${o.label}" appears twice`);
    labels.add(o.label);
    if (o.label === RECOMMEND_OPTION) problems.push(`"${RECOMMEND_OPTION}" is added when the packet is presented; do not list it`);
    if (!o.summary) problems.push(`option "${o.label}" needs a one-line summary under its heading`);
    for (const k of OPTION_FIELDS) if (!nonEmpty(o.fields[k])) problems.push(`option "${o.label}" needs "- ${k}:"`);
  }
  const lint = body.match(RECOMMENDATION_RE);
  if (lint) problems.push(`the packet must be neutral, but it says "${lint[0]}"; keep recommendations in the Exploration section, where they make the decision assisted`);
  return { question, options, text: body, problems };
}

export const packetHash = (packet) => fileRevision(packet.text);

/** A decision record with its header, packet and problems. */
export function readDecision(root, id) {
  const abs = join(ceoRoot(root), DECISIONS_DIR, `${id}.md`);
  if (!existsSync(abs)) return null;
  const text = readFileSync(abs, 'utf8');
  const field = (n) => headerField(text, n);
  const packet = parsePacket(text);
  const problems = [];
  const status = field('Status')?.value; const kind = field('Kind')?.value; const exposure = field('Exposure')?.value;
  if (!DECISION_STATUS.includes(status)) problems.push(`Status must be one of ${DECISION_STATUS.join(', ')}`);
  if (!DECISION_KINDS.includes(kind)) problems.push(`Kind must be one of ${DECISION_KINDS.join(', ')}`);
  if (!EXPOSURES.includes(exposure)) problems.push(`Exposure must be one of ${EXPOSURES.join(', ')}`);
  if (exposure === 'assisted' && empty(field('Exposure reason')?.value)) problems.push('an assisted decision names its Exposure reason');
  if (!nonEmpty(field('Asked by')?.value)) problems.push('Asked by names the role that framed the decision');
  const approvalTarget = field('Approval target')?.value;
  let approval = null;
  if (kind === 'approval') {
    const m = String(approvalTarget ?? '').match(/^(\S+)\s+(\S+)$/);
    if (!m) problems.push('an approval decision names its "Approval target: <kind> <target>"');
    else approval = { kind: m[1], target: m[2], revision: strip(field('Approval revision')?.value) || null };
    if (approval && !approval.revision) problems.push('an approval decision names the "Approval revision:" it presents');
    const labels = packet.options.map((o) => o.label);
    if (labels.join('|') !== `${APPROVE_AS_PRESENTED}|${NOT_AS_PRESENTED}`) problems.push(`an approval decision has exactly the options "${APPROVE_AS_PRESENTED}" and "${NOT_AS_PRESENTED}"`);
  }
  return {
    id, abs, text, status, kind, exposure, category: strip(field('Category')?.value) || null, feature: strip(field('Feature')?.value) || null,
    asked_by: field('Asked by')?.value ?? null, approval, packet, hash: packet.problems.length ? null : packetHash(packet), problems: [...problems, ...packet.problems],
  };
}

export function listDecisions(root) {
  const dir = join(ceoRoot(root), DECISIONS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^D-\d{4,}\.md$/.test(f)).sort().map((f) => readDecision(root, f.replace(/\.md$/, '')));
}

export function nextDecisionId(root) {
  const n = listDecisions(root).map((d) => Number(d.id.slice(2))).reduce((a, b) => Math.max(a, b), 0) + 1;
  return `D-${String(n).padStart(4, '0')}`;
}

/** Log a decision's packet so its presentation and any prediction are bound to this exact text. */
export function openDecision(root, id) {
  if (!DECISION_ID_RE.test(id)) throw new UsageError('decision IDs look like D-0001');
  const d = readDecision(root, id);
  if (!d) throw new ContextError(`${DECISIONS_DIR}/${id}.md does not exist`);
  if (d.problems.length) throw new ContextError(`${id} is not ready to present: ${d.problems.join('; ')}`);
  if (d.status !== 'open') throw new ContextError(`${id} has Status ${d.status}; set Status: open when the packet is final`);
  const logged = packets(root).find((p) => p.decision === id && p.packet_hash === d.hash);
  if (logged) return { packet: logged, already: true };
  const packet = appendLog(root, PACKETS_FILE, {
    decision: id, packet_hash: d.hash, kind: d.kind, category: d.category, exposure: d.exposure, approval: d.approval,
    question: d.packet.question, options: d.packet.options.map((o) => ({ label: o.label, summary: o.summary })),
  });
  return { packet, already: false };
}

export const packets = (root) => readLog(root, PACKETS_FILE).items.map((x) => x.value);
export const latestPacket = (root, id) => packets(root).filter((p) => p.decision === id).at(-1) ?? null;

/** What the presentation of a packet must look like in AskUserQuestion: same question, same options, the recommendation escape last. */
export function expectedPresentation(packet) {
  return {
    question: packet.question, header: packet.decision,
    options: [...packet.options.map((o) => ({ label: o.label, description: o.summary })), { label: RECOMMEND_OPTION, description: RECOMMEND_DESCRIPTION }],
  };
}

/** Problems with presenting `question` (one AskUserQuestion question) as decision packet `packet`. */
export function presentationProblems(packet, question, currentHash) {
  const want = expectedPresentation(packet);
  const problems = [];
  if (currentHash !== packet.packet_hash) problems.push(`${packet.decision} changed since its packet was opened; run "solo-check decision open ${packet.decision}" again`);
  if (question.multiSelect) problems.push('a decision packet is single-choice (multiSelect: false)');
  if ((question.question ?? '').trim() !== want.question) problems.push(`the question must read exactly: ${want.question}`);
  const got = (question.options ?? []).map((o) => ({ label: o.label, description: o.description ?? '' }));
  if (JSON.stringify(got) !== JSON.stringify(want.options)) problems.push(`the options must be exactly, in order: ${want.options.map((o) => `"${o.label}" (${o.description})`).join('; ')}`);
  const presented = [question.question, ...(question.options ?? []).filter((o) => o.label !== RECOMMEND_OPTION).flatMap((o) => [o.label, o.description])].join('\n');
  const lint = presented.match(RECOMMENDATION_RE);
  if (lint) problems.push(`the presentation must be neutral, but it says "${lint[0]}"`);
  return problems;
}


/** Record the predictor's sealed probabilities for an opened packet; only the first prediction per packet counts. */
export function predictDecision(root, id, { probabilities, model = null }) {
  const packet = latestPacket(root, id);
  if (!packet) throw new ContextError(`${id} has no opened packet; the presenting role runs "solo-check decision open ${id}" first`);
  const d = readDecision(root, id);
  if (!d || d.hash !== packet.packet_hash) throw new ContextError(`${id} changed since its packet was opened; it must be opened again before a prediction`);
  if (outcomes(root).some((o) => o.decision === id && o.packet_hash === packet.packet_hash)) throw new ContextError(`${id} is already answered; a prediction now would not count`);
  if (predictions(root).some((p) => p.decision === id && p.packet_hash === packet.packet_hash)) throw new ContextError(`${id} already has a prediction for this packet; only the first one counts`);
  let probs;
  try { probs = typeof probabilities === 'string' ? JSON.parse(probabilities) : probabilities; } catch { throw new UsageError('--probabilities takes a JSON object mapping each option label to a probability'); }
  const labels = packet.options.map((o) => o.label);
  if (!probs || typeof probs !== 'object' || Array.isArray(probs)) throw new UsageError('--probabilities takes a JSON object mapping each option label to a probability');
  const keys = Object.keys(probs);
  if (keys.length !== labels.length || labels.some((l) => !(l in probs))) throw new UsageError(`give a probability for exactly these options: ${labels.join(', ')}`);
  if (keys.some((k) => typeof probs[k] !== 'number' || probs[k] < 0 || probs[k] > 1)) throw new UsageError('each probability is a number from 0 to 1');
  const sum = keys.reduce((s, k) => s + probs[k], 0);
  if (Math.abs(sum - 1) > 0.01) throw new UsageError(`probabilities must sum to 1 (they sum to ${sum.toFixed(3)})`);
  appendLog(root, PREDICTIONS_FILE, { decision: id, packet_hash: packet.packet_hash, probabilities: probs, model });
  return { recorded: true, decision: id };
}

export const predictions = (root) => readLog(root, PREDICTIONS_FILE).items.map((x) => x.value);
export const outcomes = (root) => readLog(root, OUTCOMES_FILE).items.map((x) => x.value);

/** Trusted runtime only: note how many prediction lines exist now, so a later outcome can prove it came after them. */
export function stampPredictions(root, write = appendLog) {
  const log = readLog(root, PREDICTIONS_FILE);
  const count = log.items.length;
  const last = readLog(root, PREDICTION_STAMPS_FILE).items.at(-1)?.value;
  if (!count || (last && last.lines >= count)) return null;
  const prefix = lines(log.text).slice(0, count).join('\n');
  return write(root, PREDICTION_STAMPS_FILE, { lines: count, sha: fileRevision(prefix) });
}

/** When each prediction line was first seen by the runtime, and whether the predictions log was ever rewritten. */
export function predictionTimeline(root) {
  const log = readLog(root, PREDICTIONS_FILE);
  const stamps = readLog(root, PREDICTION_STAMPS_FILE).items.map((x) => x.value);
  const L = lines(log.text);
  const rewritten = stamps.some((s) => fileRevision(L.slice(0, s.lines).join('\n')) !== s.sha);
  return {
    rewritten,
    stampedAt: (index) => stamps.find((s) => s.lines > index)?.timestamp ?? null,
  };
}

/** Trusted runtime only: record the human's answers to decision packets presented through AskUserQuestion. */
export function captureOutcomes(root, toolInput, toolResponse, meta = {}, write = appendLog) {
  const answers = { ...(toolInput?.answers ?? {}), ...(toolResponse?.answers ?? {}) };
  const recorded = [];
  for (const q of toolInput?.questions ?? []) {
    if (!DECISION_ID_RE.test(q.header ?? '')) continue;
    const packet = latestPacket(root, q.header);
    if (!packet) continue;
    const answer = answers[q.question];
    if (answer === undefined) continue;
    const labels = packet.options.map((o) => o.label);
    const type = answer === RECOMMEND_OPTION ? 'recommendation-requested' : labels.includes(answer) ? 'choice' : 'other';
    stampPredictions(root, write);
    recorded.push(write(root, OUTCOMES_FILE, {
      decision: q.header, packet_hash: packet.packet_hash, answer, type, source: 'ask-user-question', session_id: meta.session_id ?? null,
    }));
  }
  return recorded;
}

function ledgerOutcome(ledger, packet) {
  const a = packet.approval;
  if (!a) return null;
  const after = ledger.approvals.map((e) => e.record).filter((r) => r.kind === a.kind && r.target === a.target && isIso(r.timestamp) && Date.parse(r.timestamp) > Date.parse(packet.timestamp));
  const first = after.sort((x, y) => Date.parse(x.timestamp) - Date.parse(y.timestamp))[0];
  if (!first) return null;
  return { decision: packet.decision, packet_hash: packet.packet_hash, answer: first.revision === a.revision ? APPROVE_AS_PRESENTED : NOT_AS_PRESENTED, type: 'choice', source: 'ledger', approval_id: first.id, timestamp: first.timestamp };
}

/**
 * Every opened packet joined with its first prediction and its outcome, and whether it counts for
 * calibration. Unresolved predictions are never included, so nothing here can leak one.
 */
export function resolvedDecisions(root) {
  const ledger = loadLedger(root);
  const preds = readLog(root, PREDICTIONS_FILE).items.map((x, index) => ({ ...x.value, index }));
  const outs = outcomes(root);
  const timeline = predictionTimeline(root);
  const delegated = delegatedLog(root);
  const assistedDecisions = new Set(outs.filter((o) => o.type === 'recommendation-requested').map((o) => o.decision));
  const result = [];
  for (const packet of packets(root)) {
    const outcome = outs.find((o) => o.decision === packet.decision && o.packet_hash === packet.packet_hash && o.type !== 'recommendation-requested')
      ?? (outs.some((o) => o.decision === packet.decision && o.packet_hash === packet.packet_hash) ? null : ledgerOutcome(ledger, packet))
      ?? null;
    const decided = delegated.find((x) => x.type === 'decided' && x.decision === packet.decision && x.packet_hash === packet.packet_hash) ?? null;
    if (!outcome && !decided) continue;
    const pred = preds.find((p) => p.decision === packet.decision && p.packet_hash === packet.packet_hash) ?? null;
    const stampedAt = pred ? timeline.stampedAt(pred.index) : null;
    const outcomeAt = outcome?.timestamp ?? null;
    const ranked = pred ? Object.entries(pred.probabilities).sort((a, b) => b[1] - a[1]) : [];
    const top = ranked[0]?.[0] ?? null;
    const exclusion = !outcome ? 'delegated'
      : packet.exposure === 'assisted' || assistedDecisions.has(packet.decision) ? 'assisted'
        : outcome.type !== 'choice' ? 'answer-outside-options'
          : !pred ? 'unpredicted'
            : timeline.rewritten ? 'predictions-rewritten'
              : !stampedAt || !outcomeAt || Date.parse(stampedAt) >= Date.parse(outcomeAt) ? 'prediction-not-before-answer'
                : null;
    result.push({
      decision: packet.decision, packet_hash: packet.packet_hash, kind: packet.kind, category: packet.category, exposure: packet.exposure,
      options: packet.options.map((o) => o.label), question: packet.question,
      outcome: outcome ? { answer: outcome.answer, type: outcome.type, source: outcome.source, at: outcomeAt } : null,
      delegated: decided ? { id: decided.id, option: decided.option, at: decided.timestamp } : null,
      prediction: pred ? { probabilities: pred.probabilities, model: pred.model ?? null, top, p_top: ranked[0]?.[1] ?? null, stamped_at: stampedAt } : null,
      correct: outcome && top !== null ? outcome.answer === top : null,
      p_actual: outcome && pred ? pred.probabilities[outcome.answer] ?? 0 : null,
      counts: exclusion === null, exclusion,
    });
  }
  return result;
}


function logBinomialPmf(n, k, p) {
  if (p <= 0) return k === 0 ? 0 : -Infinity;
  if (p >= 1) return k === n ? 0 : -Infinity;
  let lc = 0;
  for (let i = 1; i <= k; i++) lc += Math.log(n - k + i) - Math.log(i);
  return lc + k * Math.log(p) + (n - k) * Math.log(1 - p);
}

function binomialAtLeast(n, k, p) {
  let s = 0;
  for (let i = k; i <= n; i++) s += Math.exp(logBinomialPmf(n, i, p));
  return Math.min(1, s);
}

/** One-sided Clopper–Pearson lower bound on a success rate after `k` successes in `n` trials. */
export function clopperPearsonLower(k, n, level = CONFIDENCE_LEVEL_DEFAULT) {
  if (n === 0 || k === 0) return 0;
  const alpha = 1 - level;
  let lo = 0; let hi = k / n;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (binomialAtLeast(n, k, mid) < alpha) lo = mid; else hi = mid;
  }
  return lo;
}

function scores(entries) {
  const n = entries.length;
  if (!n) return { n: 0, accuracy: null, brier: null, log_loss: null, brier_uniform: null, log_loss_uniform: null, skill: null, ece: null };
  let correct = 0; let brier = 0; let logLoss = 0; let brierU = 0; let logLossU = 0;
  const bins = Array.from({ length: 10 }, () => ({ n: 0, conf: 0, correct: 0 }));
  for (const e of entries) {
    const opts = e.options; const k = opts.length;
    if (e.correct) correct++;
    for (const o of opts) {
      const y = o === e.outcome.answer ? 1 : 0;
      brier += ((e.prediction.probabilities[o] ?? 0) - y) ** 2;
      brierU += (1 / k - y) ** 2;
    }
    logLoss += -Math.log(Math.max(e.p_actual, 1e-6));
    logLossU += Math.log(k);
    const b = bins[Math.min(9, Math.floor(e.prediction.p_top * 10))];
    b.n++; b.conf += e.prediction.p_top; b.correct += e.correct ? 1 : 0;
  }
  const ece = bins.reduce((s, b) => s + (b.n ? (b.n / n) * Math.abs(b.correct / b.n - b.conf / b.n) : 0), 0);
  return {
    n, accuracy: correct / n, brier: brier / n, log_loss: logLoss / n, brier_uniform: brierU / n, log_loss_uniform: logLossU / n,
    skill: brierU ? 1 - brier / brierU : null, ece,
    reliability: bins.map((b, i) => ({ bin: `${i / 10}-${(i + 1) / 10}`, n: b.n, mean_confidence: b.n ? b.conf / b.n : null, accuracy: b.n ? b.correct / b.n : null })).filter((b) => b.n),
  };
}

function coverage(entries, level, cutoffs = CUTOFFS) {
  return cutoffs.map((cutoff) => {
    const above = entries.filter((e) => e.prediction.p_top >= cutoff);
    const k = above.filter((e) => e.correct).length;
    return { cutoff, n: above.length, correct: k, coverage: entries.length ? above.length / entries.length : null, precision: above.length ? k / above.length : null, lower_bound: clopperPearsonLower(k, above.length, level) };
  });
}

/** Calibration of the CEO's sealed predictions against the human's neutral, runtime-captured answers, per category and overall. */
export function calibrationReport(root, { level = CONFIDENCE_LEVEL_DEFAULT, cutoffs = CUTOFFS } = {}) {
  const all = resolvedDecisions(root).filter((r) => r.outcome);
  const counted = all.filter((r) => r.counts);
  const excluded = {};
  for (const r of all) if (!r.counts) excluded[r.exclusion] = (excluded[r.exclusion] ?? 0) + 1;
  const categories = [...new Set(counted.map((r) => r.category ?? 'uncategorized'))].sort();
  const summarize = (entries) => ({ ...scores(entries), coverage: coverage(entries, level, cutoffs) });
  return {
    confidence_level: level, resolved: all.length, counted: counted.length, excluded,
    overall: summarize(counted),
    by_category: Object.fromEntries(categories.map((c) => [c, summarize(counted.filter((r) => (r.category ?? 'uncategorized') === c))])),
    limits: counted.length
      ? [`${counted.length} counted decision(s) can show precision no higher than the lower bounds above at ${Math.round(level * 100)}% confidence; they do not establish future reliability`]
      : ['no counted decisions yet: calibration is unknown'],
  };
}


export const DELEGATION_NUMBERS = ['min_decisions', 'confidence_cutoff', 'precision_lower_bound', 'confidence_level', 'min_skill', 'audit_rate', 'trust_floor', 'correction_factor'];

/** The human's delegation policy and what is missing before it can apply. */
export function delegationPolicy(root) {
  const abs = join(ceoRoot(root), DELEGATION_FILE);
  if (!existsSync(abs)) return { exists: false, policy: null, problems: [`${DELEGATION_FILE} does not exist`], revision: null };
  const text = readFileSync(abs, 'utf8');
  let doc;
  try { doc = parseYaml(text, DELEGATION_FILE); } catch (e) { return { exists: true, policy: null, problems: [e.message], revision: fileRevision(text) }; }
  const problems = [];
  const p = doc ?? {};
  const categories = Array.isArray(p.categories) ? p.categories : [];
  if (!categories.length) problems.push('categories lists no delegated category');
  for (const c of categories) {
    if (!nonEmpty(c?.id)) problems.push('each category needs an id');
    if (c?.kinds !== undefined && (!Array.isArray(c.kinds) || c.kinds.some((k) => !DELEGABLE_KINDS.includes(k)))) problems.push(`category ${c?.id}: only ${DELEGABLE_KINDS.join(', ')} decisions are delegable`);
  }
  for (const k of DELEGATION_NUMBERS) if (typeof p[k] !== 'number') problems.push(`${k} is not set`);
  for (const k of ['confidence_cutoff', 'precision_lower_bound', 'confidence_level', 'audit_rate', 'trust_floor']) if (typeof p[k] === 'number' && (p[k] < 0 || p[k] > 1)) problems.push(`${k} must be between 0 and 1`);
  if (typeof p.min_decisions === 'number' && (!Number.isInteger(p.min_decisions) || p.min_decisions < 1)) problems.push('min_decisions must be a positive integer');
  if (typeof p.correction_factor === 'number' && p.correction_factor < 1) problems.push('correction_factor must be at least 1: a correction is never lighter than a defect report');
  const weights = p.severity_weights ?? {};
  for (const s of SEVERITIES) if (typeof weights[s] !== 'number' || weights[s] < 0) problems.push(`severity_weights.${s} is not set`);
  return { exists: true, policy: { ...p, categories }, problems, revision: fileRevision(text) };
}

export const delegatedLog = (root) => readLog(root, DELEGATED_DECISIONS_FILE).items.map((x) => x.value);

/** Organizational trust: a Beta posterior where each verified success adds 1 and each failure adds its severity weight. */
export function trustReport(root, policy = delegationPolicy(root).policy) {
  const ledger = loadLedger(root);
  const weights = policy?.severity_weights ?? {};
  const known = SEVERITIES.every((s) => typeof weights[s] === 'number');
  const factor = typeof policy?.correction_factor === 'number' ? policy.correction_factor : null;
  const successes = []; const failures = [];
  for (const { record: r } of ledger.approvals) if (r.kind === 'acceptance') successes.push({ type: 'acceptance', ref: r.id, at: r.timestamp });
  for (const r of ledger.approvals.map((e) => e.record).filter((x) => x.kind === 'reversal')) failures.push({ type: 'reversal', ref: r.target, severity: 'critical', at: r.timestamp });
  for (const a of auditResults(root)) {
    if (a.agreed) successes.push({ type: 'audit-agreement', ref: a.decision, at: a.at });
    else failures.push({ type: 'audit-disagreement', ref: a.decision, severity: 'critical', at: a.at });
  }
  const frictionFile = join(ceoRoot(root), STATE_DIR, 'friction.csv');
  if (existsSync(frictionFile)) {
    for (const { fields: f } of readFrictionLog(readFileSync(frictionFile, 'utf8')).rows) {
      if (f.event_type === 'human-defect-report') failures.push({ type: 'defect-report', ref: f.event_id, severity: f.severity || 'major', at: f.timestamp });
      if (f.event_type === 'human-correction') failures.push({ type: 'correction', ref: f.event_id, severity: f.severity || 'major', at: f.timestamp, factor: true });
    }
  }
  if (!known || factor === null) return { trust: null, successes, failures, reason: 'severity_weights and correction_factor are not set in the delegation policy' };
  const weightOf = (f) => weights[f.severity] * (f.factor ? factor : 1);
  const alpha = 1 + successes.length;
  const beta = 1 + failures.reduce((s, f) => s + weightOf(f), 0);
  return { trust: alpha / (alpha + beta), alpha, beta, successes, failures: failures.map((f) => ({ ...f, weight: weightOf(f) })) };
}

function auditResults(root) {
  const audits = delegatedLog(root).filter((x) => x.type === 'audit');
  const resolved = resolvedDecisions(root);
  return audits.flatMap((a) => {
    const r = resolved.find((x) => x.decision === a.decision && x.packet_hash === a.packet_hash && x.outcome?.type === 'choice');
    return r ? [{ decision: a.decision, agreed: r.outcome.answer === a.option, at: r.outcome.at }] : [];
  });
}

/** Whether the human's standing delegation is in force, and every reason it is not. Revocation is total. */
export function delegationStatus(root) {
  const { policy, problems, revision } = delegationPolicy(root);
  const ledger = loadLedger(root);
  const grant = revision ? evaluateApproval(ledger, { kind: 'delegation', target: DELEGATION_TARGET, revision }) : null;
  const reasons = [...problems];
  if (!grant?.valid) reasons.push(`no usable delegation approval for the current ${DELEGATION_FILE} (${grant?.status ?? 'missing'}); the human records "solo approve --kind delegation --target ${DELEGATION_TARGET}"`);
  const since = grant?.valid ? Date.parse(grant.approval.timestamp) : null;
  const revocations = [];
  if (since !== null) {
    for (const r of ledger.approvals.map((e) => e.record).filter((x) => x.kind === 'reversal' && Date.parse(x.timestamp) > since)) revocations.push(`the human reversed ${r.target}`);
    for (const a of auditResults(root).filter((x) => !x.agreed && Date.parse(x.at) > since)) revocations.push(`audit of ${a.decision} disagreed with the CEO`);
  }
  const trust = policy ? trustReport(root, policy) : { trust: null };
  if (since !== null && trust.trust !== null && typeof policy?.trust_floor === 'number' && trust.trust < policy.trust_floor) revocations.push(`trust ${trust.trust.toFixed(3)} is below the floor ${policy.trust_floor}`);
  return { active: !reasons.length && !revocations.length, grant: grant?.valid ? grant.approval : null, reasons, revocations, trust: trust.trust, policy };
}

/** Whether the CEO may decide `id` itself now; the runtime, never the CEO, also draws the blind audit sample. */
export function decisionEligibility(root, id, { draw = () => randomInt(0, 1_000_000) / 1_000_000 } = {}) {
  const status = delegationStatus(root);
  const reasons = [...status.reasons, ...status.revocations];
  const d = readDecision(root, id);
  const packet = latestPacket(root, id);
  if (!d) reasons.push(`${id} does not exist`);
  else {
    if (!packet || packet.packet_hash !== d.hash) reasons.push(`${id} has no opened packet for its current text`);
    if (!DELEGABLE_KINDS.includes(d.kind)) reasons.push(`${d.kind} decisions are not delegable`);
    if (d.exposure !== 'neutral') reasons.push(`${id} is assisted`);
    if (!status.policy?.categories?.some((c) => c.id === d.category)) reasons.push(`category ${d.category ?? '(none)'} is not delegated`);
  }
  const resolved = resolvedDecisions(root);
  if (packet && (outcomes(root).some((o) => o.decision === id && o.packet_hash === packet.packet_hash)
    || delegatedLog(root).some((x) => x.decision === id && x.packet_hash === packet.packet_hash))) reasons.push(`${id} is already answered, decided or selected for audit`);
  const preds = predictions(root);
  const pred = packet ? preds.find((p) => p.decision === id && p.packet_hash === packet.packet_hash) : null;
  if (!pred) reasons.push(`${id} has no sealed prediction`);
  const ranked = pred ? Object.entries(pred.probabilities).sort((a, b) => b[1] - a[1]) : [];
  const policy = status.policy;
  if (pred && typeof policy?.confidence_cutoff === 'number' && ranked[0][1] < policy.confidence_cutoff) reasons.push(`confidence ${ranked[0][1]} is below the cutoff ${policy.confidence_cutoff}`);
  if (d && policy && !DELEGATION_NUMBERS.some((k) => typeof policy[k] !== 'number')) {
    const history = resolved.filter((r) => r.counts && (r.category ?? 'uncategorized') === d.category);
    const above = history.filter((r) => r.prediction.p_top >= policy.confidence_cutoff);
    const k = above.filter((r) => r.correct).length;
    const lower = clopperPearsonLower(k, above.length, policy.confidence_level);
    const skill = scores(history).skill;
    if (history.length < policy.min_decisions) reasons.push(`category ${d.category} has ${history.length} counted decision(s); the policy needs ${policy.min_decisions}`);
    if (lower < policy.precision_lower_bound) reasons.push(`precision at or above ${policy.confidence_cutoff} has lower bound ${lower.toFixed(4)} (${k}/${above.length}); the policy needs ${policy.precision_lower_bound}`);
    if (skill === null || skill < policy.min_skill) reasons.push(`skill over the uniform baseline is ${skill === null ? 'unknown' : skill.toFixed(3)}; the policy needs ${policy.min_skill}`);
  }
  const eligible = !reasons.length;
  return {
    eligible, reasons, decision: id, packet_hash: packet?.packet_hash ?? null, option: ranked[0]?.[0] ?? null, confidence: ranked[0]?.[1] ?? null,
    delegation: status.grant?.id ?? null, policy_revision: delegationPolicy(root).revision,
    audit: eligible && typeof policy?.audit_rate === 'number' ? draw() < policy.audit_rate : false,
  };
}

/** Trusted runtime only: decide `id` under delegation, or select it for a blind audit. */
export function exerciseDelegation(root, id, { write = appendLog, ...options } = {}) {
  const e = decisionEligibility(root, id, options);
  if (!e.eligible) return { decided: false, eligibility: e };
  if (e.audit) {
    write(root, DELEGATED_DECISIONS_FILE, { type: 'audit', decision: id, packet_hash: e.packet_hash, option: e.option, confidence: e.confidence, delegation: e.delegation });
    return { decided: false, audit: true, eligibility: e };
  }
  const n = delegatedLog(root).filter((x) => x.type === 'decided').length + 1;
  const record = write(root, DELEGATED_DECISIONS_FILE, {
    type: 'decided', id: `DD-${String(n).padStart(4, '0')}`, decision: id, packet_hash: e.packet_hash, option: e.option, confidence: e.confidence,
    delegation: e.delegation, policy_revision: e.policy_revision,
  });
  return { decided: true, record, eligibility: e };
}


const git = (root, args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/** The commits every local branch and HEAD point at. */
export function refTips(root) {
  if (!isGitRepository(root)) return [];
  try {
    const tips = git(root, ['for-each-ref', '--format=%(objectname)', 'refs/heads']).split('\n').filter(Boolean);
    try { tips.push(git(root, ['rev-parse', 'HEAD']).trim()); } catch { }
    return [...new Set(tips)];
  } catch { return []; }
}

/** Trusted runtime only: record the commits an agent's command created, by comparing branch tips before and after it. */
export function recordAgentCommits(root, before, { startedAt, session_id = null, agent_id = null, agent_type = null, command = '', write = appendLog }) {
  const after = refTips(root);
  const fresh = after.filter((t) => !before.includes(t));
  if (!fresh.length) return [];
  let out = '';
  try { out = git(root, ['rev-list', '--format=%H %ct', '--no-commit-header', ...fresh, ...(before.length ? ['--not', ...before] : [])]); } catch { return []; }
  const since = Math.floor(Date.parse(startedAt) / 1000) - 5;
  const known = new Set(readLog(root, AGENT_COMMITS_FILE).items.map((x) => x.value.sha));
  return out.split('\n').filter(Boolean).map((l) => l.split(' ')).filter(([sha, ct]) => Number(ct) >= since && !known.has(sha))
    .map(([sha]) => write(root, AGENT_COMMITS_FILE, { sha, session_id, agent_id, agent_type: agent_type ? baseAgentType(agent_type) : null, command: command.slice(0, 200) }));
}

function featureSourceGlobs(root) {
  const out = new Map();
  const dir = join(root, FEATURES_DIR);
  if (!existsSync(dir)) return out;
  for (const id of readdirSync(dir)) {
    const vfs = join(dir, id, 'verified.md');
    if (!existsSync(vfs)) continue;
    const table = findTable(readFileSync(vfs, 'utf8'), 'Path or glob');
    out.set(id, (table?.rows ?? []).map((r) => strip(cell(table, r, 'Path or glob'))).filter((g) => !empty(g)).map(globToRegExp));
  }
  return out;
}

/** Product-path commits classified by who made them: agents (runtime-recorded), the human (voluntary, corrective or unclassified), or unknown (before recording began). */
export function provenanceReport(root, { since = null } = {}) {
  root = resolve(root);
  if (!isGitRepository(root)) throw new ContextError('provenance needs a git repository');
  const agentLog = readLog(root, AGENT_COMMITS_FILE).items.map((x) => x.value);
  const agent = new Map(agentLog.map((c) => [c.sha, c]));
  const range = since ? [`${since}..HEAD`] : ['HEAD'];
  let raw = '';
  try { raw = git(root, ['log', '--format=%x1e%H%x1f%cI%x1f%an%x1f%(trailers:key=Solo-Intent,valueonly,separator=%x2C)%x1f%(trailers:key=Co-Authored-By,valueonly,separator=%x2C)', '--name-only', ...range, '--']); } catch { raw = ''; }
  const globs = featureSourceGlobs(root);
  const frictionFile = join(root, STATE_DIR, 'friction.csv');
  const defects = existsSync(frictionFile)
    ? readFrictionLog(readFileSync(frictionFile, 'utf8')).rows.map((r) => r.fields).filter((f) => f.event_type === 'human-defect-report' && f.feature_id)
    : [];
  const openDefectFeatures = new Set([...loadLocalIssues(root, (abs) => readFileSync(abs, 'utf8')).issues.values()]
    .filter((i) => i.type === 'defect' && !['resolved', 'wontfix'].includes(i.status)).map((i) => strip(i.field('Feature')?.value)).filter(Boolean));
  const commits = [];
  const chunks = raw.split('\x1e').filter((c) => c.trim());
  const agentTimes = chunks.map((c) => c.split('\n')[0].split('\x1f')).filter(([sha]) => agent.has(sha)).map(([, at]) => at);
  const recordingSince = agentTimes.sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
  for (const chunk of chunks) {
    const [head, ...rest] = chunk.split('\n');
    const [sha, at, author, intent, coauthors] = head.split('\x1f');
    const files = rest.map((f) => f.trim()).filter(Boolean);
    const product = files.filter((f) => !RECORD_PATHS_OUTSIDE_PRODUCT.some((p) => f.startsWith(`${p}/`)));
    if (!product.length) continue;
    let by; let classification;
    if (agent.has(sha)) { by = 'agent'; classification = agent.get(sha).agent_type ?? 'agent'; }
    else if (!recordingSince || Date.parse(at) < Date.parse(recordingSince)) { by = 'unknown'; classification = 'before-provenance-recording'; }
    else {
      by = 'human';
      const tag = String(intent ?? '').trim().toLowerCase();
      const touched = [...globs].filter(([, res]) => product.some((f) => res.some((re) => re.test(f)))).map(([id]) => id);
      const nearDefect = touched.some((id) => openDefectFeatures.has(id)
        || defects.some((d) => d.feature_id === id && Date.parse(d.timestamp) <= Date.parse(at) && Date.parse(at) - Date.parse(d.timestamp) < 14 * 86400000));
      classification = tag.startsWith('experiment') ? 'voluntary' : tag.startsWith('correction') ? 'corrective' : nearDefect ? 'suspected-corrective' : 'unclassified';
    }
    commits.push({ sha, at, author, by, classification, product_files: product.length, co_authored: Boolean(String(coauthors ?? '').trim()) });
  }
  const count = (pred) => commits.filter(pred).length;
  return {
    recording_since: recordingSince, commits,
    totals: {
      agent: count((c) => c.by === 'agent'), human: count((c) => c.by === 'human'), unknown: count((c) => c.by === 'unknown'),
      corrective: count((c) => c.classification === 'corrective'), suspected_corrective: count((c) => c.classification === 'suspected-corrective'),
      voluntary: count((c) => c.classification === 'voluntary'), unclassified: count((c) => c.classification === 'unclassified'),
    },
    note: 'A missing co-author trailer is never evidence of human work; only commits the runtime did not see an agent create are attributed to the human.',
  };
}


function refinedVision(root) {
  const abs = join(root, REFINED_VISION_FILE);
  if (!existsSync(abs)) return { exists: false, approved: false };
  const text = readFileSync(abs, 'utf8');
  const revision = docRevision(text);
  const approved = headerField(text, 'Status')?.value === 'approved'
    && evaluateApproval(loadLedger(root), { kind: 'vision', target: VISION_TARGET, revision }).valid;
  return { exists: true, approved, revision };
}

/** What happens next across the whole lifecycle, each action with the manager that owns it. The CEO routes from this, never from memory. */
export function lifecycleReport(root) {
  root = resolve(root);
  const vision = refinedVision(root);
  const st = operationStatus(root);
  const actions = []; const human = [];
  if (!vision.exists) actions.push({ owner: 'product-manager', action: 'discover', message: `no ${REFINED_VISION_FILE}: run product-wide discovery from the human's vision` });
  else if (!vision.approved) human.push({ type: 'vision', message: 'approve the refined vision', command: `solo approve --kind vision --target ${VISION_TARGET}` });
  const answered = new Set([...outcomes(root).map((o) => `${o.decision} ${o.packet_hash}`), ...delegatedLog(root).filter((x) => x.type === 'decided').map((x) => `${x.decision} ${x.packet_hash}`)]);
  for (const d of listDecisions(root)) {
    if (d.status !== 'open') continue;
    const packet = latestPacket(root, d.id);
    if (!packet || packet.packet_hash !== d.hash) actions.push({ owner: d.asked_by ?? 'ceo', action: 'open-packet', decision: d.id, message: `run "solo-check decision open ${d.id}" before it is presented` });
    else if (!answered.has(`${d.id} ${packet.packet_hash}`)) actions.push({ owner: 'ceo', action: 'present', decision: d.id, message: `predict, then present ${d.id}${d.problems.length ? ` (problems: ${d.problems.join('; ')})` : ''}` });
  }
  for (const x of st.human_decisions) {
    if (x.type === 'refinement') actions.push({ owner: 'product-manager', action: 'refine', message: x.message, blocks: x.blocks ?? [] });
    else if (x.type === 'acceptance') actions.push({ owner: 'ceo', action: 'accept', message: x.message });
    else if (x.type === 'mission' && !x.command) { if (!vision.exists || vision.approved) actions.push({ owner: 'product-manager', action: 'draft-mission', message: x.message }); }
    else human.push(x);
  }
  if (st.mission.approved && (st.dispatchable.length || st.integration_queue.length || st.refinement_candidates.length
    || st.attention.stopped.length || st.attention.stalled.length || st.attention.invalidated.length || st.assignments.length)) {
    actions.push({ owner: 'cto', action: 'operate', message: `dispatch ${st.dispatchable.length}, integrate ${st.integration_queue.length}, attend to ${st.attention.stopped.length + st.attention.stalled.length + st.attention.invalidated.length} assignment(s)` });
  }
  const delegation = delegationStatus(root);
  return { vision, mission: { exists: st.mission.exists, approved: st.mission.approved }, actions, human_decisions: human, delegation: { active: delegation.active, revocations: delegation.revocations }, complete: st.complete };
}

/** Everything a change to a feature or contract touches: backlog items, contracts, consumers, open assignments and verified claims. */
export function impactReport(root, { feature = null, contract = null }) {
  root = resolve(root);
  if (!feature && !contract) throw new UsageError('impact needs --feature or --contract');
  const items = backlogReport(root).items;
  const byId = new Map(items.map((i) => [i.id, i]));
  const affected = new Set();
  const contracts = new Set(contract ? [contract] : []);
  for (const it of items) if (feature && it.features.includes(feature)) { affected.add(it.id); if (it.contract) contracts.add(it.contract); }
  for (const it of items) {
    if (it.contract && contracts.has(it.contract)) affected.add(it.id);
    if (it.contracts.some((c) => contracts.has(c))) affected.add(it.id);
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const it of items) {
      if (affected.has(it.id)) continue;
      if ([...it.blocked_by, ...it.connects].some((x) => affected.has(x))) { affected.add(it.id); grew = true; }
    }
  }
  const open = operationState(root).open.filter((a) => affected.has(a.item));
  const agreed = readContracts(root).filter((c) => contracts.has(c.id)).map((c) => ({ id: c.id, status: c.status?.value ?? null, consumers: c.consumers?.value ?? null }));
  const verifiedClaims = {};
  for (const f of new Set([feature, ...[...affected].flatMap((id) => byId.get(id)?.features ?? [])].filter(Boolean))) {
    const vfs = join(root, FEATURES_DIR, f, 'verified.md');
    if (!existsSync(vfs)) continue;
    const table = findTable(readFileSync(vfs, 'utf8'), 'Requirement ID', 'Status');
    verifiedClaims[f] = (table?.rows ?? []).filter((r) => strip(cell(table, r, 'Status')) === 'verified').map((r) => strip(cell(table, r, 'Requirement ID')));
  }
  return {
    feature, contract, items: [...affected].map((id) => ({ id, kind: byId.get(id).kind, status: byId.get(id).status, features: byId.get(id).features })),
    contracts: agreed, open_assignments: open.map((a) => ({ id: a.id, item: a.item, role: a.role, agent_id: a.agent_id })),
    verified_claims: verifiedClaims,
    revisions: Object.fromEntries([...affected].map((id) => [id, currentRevisionsFor(root, byId.get(id))])),
  };
}

function currentRevisionsFor(root, it) {
  const out = {};
  for (const f of it.features) for (const kind of ['pfs', 'strategy']) out[`${kind}:${f}`] = currentRevision(root, kind, f) ?? null;
  for (const c of [...it.contracts, ...(it.contract ? [it.contract] : [])]) out[`contract:${c}`] = currentRevision(root, 'contract', c) ?? null;
  return out;
}


/** Problems in decision records and the CEO logs, in the shape validateProject reports. */
export function validateCeoRecords(root) {
  root = resolve(root);
  const errors = []; const warnings = [];
  const err = (file, line, message) => errors.push({ file, line, message });
  const warn = (file, line, message) => warnings.push({ file, line, message });
  const dir = join(root, DECISIONS_DIR);
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.md')) continue;
      const rel = `${DECISIONS_DIR}/${f}`;
      if (!/^D-\d{4,}\.md$/.test(f)) { err(rel, null, 'decision records are named D-<four or more digits>.md'); continue; }
      const d = readDecision(root, f.replace(/\.md$/, ''));
      const strict = ['open', 'decided', 'delegated'].includes(d.status);
      for (const p of d.problems) (strict ? err : warn)(rel, null, p);
      if (d.status === 'decided' && !outcomes(root).some((o) => o.decision === d.id) && !resolvedDecisions(root).some((r) => r.decision === d.id && r.outcome)) {
        warn(rel, null, `${d.id} is decided but no runtime-captured answer exists; it will not count for calibration`);
      }
      if (d.status === 'delegated' && !delegatedLog(root).some((x) => x.type === 'decided' && x.decision === d.id)) err(rel, null, `${d.id} is marked delegated, but the runtime recorded no delegated decision for it`);
    }
  }
  for (const rel of [PACKETS_FILE, PREDICTIONS_FILE, OUTCOMES_FILE, PREDICTION_STAMPS_FILE, DELEGATED_DECISIONS_FILE, SWARM_FILE, AGENT_COMMITS_FILE]) {
    for (const e of readLog(root, rel).errors) errors.push(e);
  }
  if (predictionTimeline(root).rewritten) err(PREDICTIONS_FILE, null, 'the predictions log was changed after the runtime stamped it; predictions are append-only, so none of them count until it is restored');
  const policyFile = join(root, DELEGATION_FILE);
  if (existsSync(policyFile)) {
    const { problems } = delegationPolicy(root);
    for (const p of problems.filter((x) => !/is not set|lists no delegated category/.test(x))) err(DELEGATION_FILE, null, p);
  }
  return { errors, warnings };
}

export { CEO_DIR };

/** validateProject plus the CEO records: everything `solo-check validate` and the Stop hook enforce. */
export function validateAll(root) {
  const base = validateProject(root);
  const ceo = validateCeoRecords(root);
  return { errors: [...base.errors, ...ceo.errors], warnings: [...base.warnings, ...ceo.warnings] };
}
