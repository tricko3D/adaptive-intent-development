import { createHash, randomInt } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  AGENT_COMMITS_FILE, CEO_DIR, ContextError, HOST_FILE, HOST_LOCK, HOST_NEXT, DECISIONS_DIR, DELEGATED_DECISIONS_FILE, DELEGATION_FILE, DELEGATION_TARGET, FEATURES_DIR,
  OUTCOMES_FILE, PACKETS_FILE, PAYLOADS_DIR, PREDICTION_FILES, PREDICTORS_FILE, PREDICTION_STAMPS_FILE, PREDICTOR_INPUTS_DIR, PREDICTOR_SLOTS, RECORD_PATHS_OUTSIDE_PRODUCT,
  REFINED_VISION_FILE, SEVERITIES, STATE_DIR, SWARM_FILE, UsageError, VISION_TARGET, backlogReport, currentRevision, docRevision, evaluateApproval, fileRevision,
  findTable, cell, globToRegExp, headerField, isGitRepository, ledgerRoot, loadLedger, loadLocalIssues, operationState, operationStatus, parseYaml, predictionsFile,
  readContracts, readFrictionLog, readJsonl, readMission, stateFile, validateProject,
} from './solo-lib.mjs';

export const SOLO_AGENT_TYPES = ['cto', 'product-manager', 'product-analyst', 'qa-lead', 'tech-lead', 'developer', 'reviewer', 'qa-engineer', 'researcher'];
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
export const EVALUATION_CLASSES = ['preference-recall', 'preference-application', 'judgment-generalization', 'insufficient-evidence'];
export const RECOMMEND_OPTION = 'Need a recommendation';
export const RECOMMEND_DESCRIPTION = 'Show me a recommendation before I decide. This decision then counts as assisted.';
export const MAX_PACKET_OPTIONS = 3;
export const APPROVE_AS_PRESENTED = 'Approve as presented';
export const REQUEST_CHANGES = 'Request changes';
export const NOT_AS_PRESENTED = 'Not as presented';
export const APPROVAL_SECOND_OPTIONS = [REQUEST_CHANGES, NOT_AS_PRESENTED];
export const MIN_PROPOSAL_WORDS = 40;
const APPROVAL_STEER_RE = /\(recommended\)|\byou should approve\b|\bplease approve\b|\brecommend(?:s|ed|ing)? (?:that you )?approv|\bi recommend approv/i;
const REVISION_HASH_RE = /sha256:[0-9a-f]{8,}/i;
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
  const abs = stateFile(ceoRoot(root), rel);
  if (!existsSync(abs)) return { items: [], errors: [], text: '' };
  const text = readFileSync(abs, 'utf8');
  return { ...readJsonl(text, rel), text };
}

/** Trusted runtime (the hook) or the solo-check command that owns the log: append one JSON record. */
export function appendLog(root, rel, record) {
  const abs = stateFile(ceoRoot(root), rel);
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

export function delegation({ role, child, dispatch }) {
  if (role === 'ceo') return ['cto', 'product-manager', 'researcher'].includes(child)
    ? { allowed: true } : { allowed: false, reason: 'CEO delegates through the CTO, Product Manager or researcher' };
  if (role === 'tech-lead' && dispatch === 'central') return { allowed: false, reason: 'Central dispatch routes help through the CTO' };
  return spawnDecision({ callerId: 'worker', callerType: role, requestedType: child });
}

const validSession = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(id);
export const roles = new Set(['ceo', ...SOLO_AGENT_TYPES]);
const present = (path) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;
export const identity = (host, id) => {
  if (!validSession(id)) throw new ContextError('A native session ID is required');
  return `${host}:${id}`;
};

export function hostState(root) {
  const dir = lstatSync(join(root, STATE_DIR), { throwIfNoEntry: false });
  if (dir && !dir.isDirectory()) throw new ContextError(`Unsafe ${STATE_DIR}`);
  const file = join(root, HOST_FILE);
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info) return { host: null, sessions: [] };
  if (!info.isFile() || info.nlink !== 1) throw new ContextError(`Unsafe ${HOST_FILE}`);
  let state;
  try { state = JSON.parse(readFileSync(file, 'utf8')); }
  catch { throw new ContextError(`Invalid ${HOST_FILE}`); }
  const valid = (s) => typeof s?.id === 'string' && s.id.startsWith(state.host + ':') && validSession(s.id.slice(state.host.length + 1))
    && roles.has(s.role) && (s.assignment === null || (typeof s.assignment === 'string' && /^W-\d+$/.test(s.assignment)));
  if (!validSession(state?.host) || !Array.isArray(state.sessions) || !state.sessions.every(valid)
    || new Set(state.sessions.map((s) => s.id)).size !== state.sessions.length) throw new ContextError(`Invalid ${HOST_FILE}`);
  return state;
}

export function withHostLock(root, action) {
  if (!lstatSync(join(root, STATE_DIR)).isDirectory()) throw new ContextError('Host changes require a real project state directory');
  const lock = join(root, HOST_LOCK);
  try { writeFileSync(lock, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx' }); }
  catch (error) {
    if (error.code === 'EEXIST') throw new ContextError(`Host state is busy or interrupted (${error.code}). Inspect ${HOST_LOCK} and retry.`);
    throw error;
  }
  let pending = false;
  try {
    if (present(join(root, HOST_NEXT))) throw new ContextError('Interrupted host transition. Reconcile the pending state first.');
    const result = action(hostState(root));
    pending = result instanceof Promise;
    return pending ? result.finally(() => unlinkSync(lock)) : result;
  } finally {
    if (!pending) unlinkSync(lock);
  }
}

const REPORTED_SWARM = `${CEO_DIR}/reported-swarm.jsonl`;

export function reportedAgents(root) {
  const log = readLog(root, REPORTED_SWARM);
  if (log.errors.length) throw new ContextError('Reconcile malformed reported agent records first');
  const agents = new Map();
  for (const { value: e } of log.items) {
    const known = agents.get(e.agent_id);
    if (e?.source !== 'reported' || !isIso(e.timestamp) || typeof e.agent_id !== 'string') throw new ContextError('Invalid reported agent record');
    if (e.event === 'started' && !known && roles.has(e.agent_type)) {
      agents.set(e.agent_id, {
        agent_id: e.agent_id, agent_type: e.agent_type, parent_id: e.parent_id, parent_type: e.parent_type,
        host: e.host, source: 'reported', started_at: e.timestamp, stopped_at: null,
      });
    } else if (e.event === 'stopped' && known && !known.stopped_at) {
      known.stopped_at = e.timestamp;
    } else throw new ContextError('Invalid reported agent lifecycle');
  }
  return [...agents.values()];
}

export function reportAgent(root, action, id, role, parentId) {
  root = ceoRoot(root);
  const host = /^([a-z][a-z0-9_-]{0,63}):[a-zA-Z0-9_./-]{1,256}$/.exec(id)?.[1];
  if (!host) throw new ContextError('Use HOST:SESSION for a reported agent');
  mkdirSync(join(root, STATE_DIR), { recursive: true });
  return withHostLock(root, (state) => {
    const native = swarmState(root);
    if (native.errors.length) throw new ContextError('Reconcile malformed session records first');
    const reports = reportedAgents(root);
    const known = reports.find((a) => a.agent_id === id);
    if (action === 'stop') {
      if (!known || known.stopped_at) throw new ContextError('No active reported agent with that ID');
      if (reports.some((a) => a.parent_id === id && !a.stopped_at)) throw new ContextError('Confirm child stops first');
      return appendLog(root, REPORTED_SWARM, { event: 'stopped', agent_id: id, source: 'reported' });
    }
    if (action !== 'start' || !roles.has(role)) throw new ContextError('Expected start and an organization role');
    if (known || native.byId(id)) throw new ContextError('Agent ID already recorded');
    const selected = state.host;
    if (selected && selected !== host) throw new ContextError('Wrong active host for this agent');
    if (!selected && reports.some((a) => !a.stopped_at && a.host !== host)) throw new ContextError('Stop reported agents on the previous host first');
    const parent = selected ? native.byId(parentId) : reports.find((a) => a.agent_id === parentId);
    if (selected && !state.sessions.some((s) => s.id === parentId && s.role === parent?.agent_type)) {
      throw new ContextError('A bound primary parent is required');
    }
    if (parentId) {
      if (!parent || parent.host !== host || parent.stopped_at) throw new ContextError('An active parent on the same host is required');
      const decision = delegation({ role: parent.agent_type, child: role, dispatch: readMission(root).envelope.dispatch });
      if (!decision.allowed) throw new ContextError(decision.reason);
    } else if (role !== 'ceo') throw new ContextError('Start the CEO first and supply the parent ID');
    return appendLog(root, REPORTED_SWARM, {
      event: 'started', agent_id: id, agent_type: role, host, source: 'reported',
      parent_id: parentId ?? null, parent_type: parent?.agent_type ?? 'human',
    });
  });
}

/** Agents the hook saw start and stop, with each one's parent. */
export function swarmState(root) {
  const log = readLog(root, SWARM_FILE);
  const agents = new Map(); const pending = new Map(); const observations = new Map();
  const edits = [], launches = new Map();
  for (const [index, { value: e }] of log.items.entries()) {
    if (e.event === 'launch-requested' && e.launch_id) { launches.set(e.launch_id, e); continue; }
    if (e.event === 'launch-ended') { launches.delete(e.launch_id); continue; }
    if (e.event === 'spawn-requested') { pending.set(index, { ...e, request_index: index }); continue; }
    if (e.event === 'spawn-cancelled') { pending.delete(e.request_index); continue; }
    if (e.event === 'inference') { observations.set(e.agent_id, e); continue; }
    if (e.event === 'edit-started' || e.event === 'edit-finished') { edits.push(e); continue; }
    if (e.event === 'started') {
      pending.delete(e.request_index);
      const known = agents.get(e.agent_id);
      if (known) { known.resumed.push(e.timestamp); known.stopped_at = null; continue; }
      agents.set(e.agent_id, {
        agent_id: e.agent_id, agent_type: baseAgentType(e.agent_type), parent_id: e.parent_id ?? null, parent_type: e.parent_type ?? null,
        started_at: e.timestamp, stopped_at: null, report: null, resumed: [],
        ...(e.host ? { host: e.host, adapter: e.adapter } : {}),
        ...(e.launch_id ? { launch_id: e.launch_id, requested: e.requested, profile_hash: e.profile_hash } : {}),
      });
      continue;
    }
    if (e.event === 'stopped') {
      const a = agents.get(e.agent_id);
      if (a) { a.stopped_at = e.timestamp; a.report = e.report ?? null; }
    }
  }
  const list = [...agents.values()];
  for (const agent of list) {
    const observed = observations.get(agent.agent_id);
    if (observed) agent.execution = observed;
  }
  return {
    agents: list, pending: [...pending.values()], observations: [...observations.values()], launches: [...launches.values()], edits, errors: log.errors,
    byId: (id) => agents.get(id) ?? null,
    children: (id) => list.filter((a) => a.parent_id === (id ?? null)),
  };
}

/** Pair a starting agent with the oldest unpaired spawn request for its type, so its parent is known. */
export function recordAgentStart(root, { agentId, agentType, write = appendLog }) {
  const swarm = swarmState(root);
  const known = swarm.byId(agentId);
  const type = baseAgentType(agentType);
  const parent = swarm.pending.find((p) => baseAgentType(p.child_type) === type && (!known || known.parent_id === (p.parent_id ?? null)));
  return write(root, SWARM_FILE, {
    event: 'started', agent_id: agentId, agent_type: agentType, request_index: parent?.request_index ?? null,
    parent_id: known?.parent_id ?? parent?.parent_id ?? null, parent_type: known?.parent_type ?? parent?.parent_type ?? null,
  });
}


function sectionLines(text, heading) {
  const L = lines(text);
  const start = L.findIndex((l) => /^## /.test(l) && l.replace(/^##\s+/, '').trim().toLowerCase() === heading.toLowerCase());
  if (start < 0) return null;
  const end = L.findIndex((l, k) => k > start && /^## /.test(l));
  return { start: start + 1, body: L.slice(start + 1, end < 0 ? L.length : end) };
}

const sectionText = (text, heading) => sectionLines(text, heading)?.body.join('\n').trim() ?? '';

/** The stable identifier of an option within its decision, derived from its label. */
export function optionId(label) {
  return String(label).normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-');
}

/** The packet of a decision record: its question and options, each with a label and a one-line description, and any detail the option needs. */
export function parsePacket(text) {
  const sec = sectionLines(text, 'Packet');
  const problems = []; const presentation = [];
  if (!sec) return { question: null, options: [], text: '', problems: ['needs a "## Packet" section with the question and its options'], presentation };
  const body = sec.body.join('\n').trim();
  const question = (body.match(/^Question:\s*(.+)$/m)?.[1] ?? '').trim();
  if (!question) problems.push('the packet needs a "Question:" line');
  const options = [];
  let current = null;
  for (const l of sec.body) {
    const h = l.match(/^###\s+(.+?)\s*$/);
    if (h) { current = { id: optionId(h[1]), label: h[1], summary: '', detail: [] }; options.push(current); continue; }
    if (!current) continue;
    if (!current.summary && !current.detail.length && l.trim() && !/^\s*[-*]\s/.test(l)) current.summary = l.trim();
    else if (current.summary || l.trim()) current.detail.push(l);
  }
  for (const o of options) o.detail = o.detail.join('\n').trim();
  if (options.length < 2) problems.push('the packet needs at least two options, each a "### <label>" heading');
  if (options.length > MAX_PACKET_OPTIONS) problems.push(`the packet has ${options.length} options; at most ${MAX_PACKET_OPTIONS} fit beside "${RECOMMEND_OPTION}"`);
  const labels = new Set(); const ids = new Set();
  for (const o of options) {
    if (labels.has(o.label)) problems.push(`option "${o.label}" appears twice`);
    else if (ids.has(o.id) || !o.id) problems.push(`option "${o.label}" needs a label whose letters and digits differ from the other options, so it has a stable identifier`);
    labels.add(o.label); ids.add(o.id);
    if (o.label === RECOMMEND_OPTION) problems.push(`"${RECOMMEND_OPTION}" is added when the packet is presented; do not list it`);
    if (!o.summary) problems.push(`option "${o.label}" needs a one-line description under its heading`);
  }
  const lint = body.match(RECOMMENDATION_RE);
  if (lint) problems.push(`the packet must be neutral, but it says "${lint[0]}"; keep recommendations in the Exploration section, where they make the decision assisted`);
  const hash = [question, ...options.flatMap((o) => [o.label, o.summary])].join('\n').match(REVISION_HASH_RE);
  if (hash) presentation.push(`the question and option descriptions are read by the human; "${hash[0]}" belongs in the header (Approval revision), not in what they read`);
  return { question, options, text: body, problems, presentation };
}

const isUrlSource = (s) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s);
const squash = (s) => String(s).replace(/\s+/g, ' ').trim();

const plainWords = (text) => text.replace(/```[\s\S]*?```/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/`[^`]*`/g, ' ')
  .split(/\s+/).filter((w) => /[A-Za-z]{2,}/.test(w) && !/[/\\]|\.(md|ya?ml|json|ts|js)$/i.test(w));

/**
 * The human-facing proposal: what the human reads to decide, written by the framing role in its own professional voice.
 * Its problems are about communication, so a record opened before this section existed is only warned about.
 */
export function parseProposal(text, kind) {
  const sec = sectionLines(text, 'Proposal');
  const body = sec ? sec.body.join('\n').trim() : '';
  const problems = [];
  if (!body) problems.push('needs a "## Proposal" section: what the human reads to decide, self-contained, in the voice of the role that frames it');
  else {
    const words = plainWords(body).length;
    if (words < MIN_PROPOSAL_WORDS) problems.push(`the Proposal has ${words} words besides file names and links; explain what is proposed, why and what it changes, so the human can decide without opening anything`);
    const hash = body.match(REVISION_HASH_RE);
    if (hash) problems.push(`the Proposal shows "${hash[0]}"; revisions and hashes stay in the header, subordinate to the substance`);
    const steer = body.match(kind === 'approval' ? APPROVAL_STEER_RE : RECOMMENDATION_RE);
    if (steer) problems.push(kind === 'approval'
      ? `the Proposal may explain and argue for what it proposes, but not tell the human to approve it ("${steer[0]}")`
      : `the Proposal must not favour an option ("${steer[0]}"); recommendations belong in Exploration and make the decision assisted`);
  }
  return { text: body, problems };
}

/** Supporting context for traceability and the predictors: free text, plus excerpts quoted from their sources under "#### <path or URL>". */
export function parseContext(text) {
  const sec = sectionLines(text, 'Context');
  if (!sec) return { excerpts: [], body: '', text: '', problems: [] };
  const problems = []; const excerpts = []; const rest = [];
  let cur = null;
  for (const l of sec.body) {
    const h4 = l.match(/^####\s+(.+?)\s*$/);
    if (h4) { cur = { source: strip(h4[1]), body: [] }; excerpts.push(cur); continue; }
    if (/^#{1,3}\s/.test(l)) cur = null;
    if (cur) cur.body.push(l); else rest.push(l);
  }
  for (const e of excerpts) {
    e.text = e.body.join('\n').trim().replace(/^```[^\n]*\n/, '').replace(/\n```$/, '').trim();
    delete e.body;
    if (!e.text) problems.push(`excerpt ${e.source} has no text; quote what the decision depends on, a reference alone is not enough`);
  }
  return { excerpts, body: rest.join('\n').trim(), text: sec.body.join('\n').trim(), problems };
}

/** Check each excerpt against its source file, so the payload quotes what the project actually says. */
export function verifyExcerpts(root, excerpts) {
  const problems = []; const verified = [];
  for (const e of excerpts) {
    if (isUrlSource(e.source)) { verified.push({ source: e.source, revision: null, verified: false, text: e.text }); continue; }
    const rel = e.source.split('#')[0];
    const abs = resolve(root, rel);
    if (relative(root, abs).startsWith('..') || isAbsolute(relative(root, abs))) { problems.push(`excerpt ${e.source} is outside the project`); continue; }
    if (!existsSync(abs) || !statSync(abs).isFile()) { problems.push(`excerpt ${e.source}: ${rel} does not exist`); continue; }
    const content = readFileSync(abs, 'utf8');
    if (!squash(content).includes(squash(e.text))) { problems.push(`excerpt ${e.source}: the quoted text is not in ${rel}; quote it exactly`); continue; }
    verified.push({ source: e.source, revision: fileRevision(content), verified: true, text: e.text });
  }
  return { problems, excerpts: verified };
}

export const packetHash = (packet, context, proposal) => fileRevision(`${packet.text}\n## Context\n${context.text}${proposal?.text ? `\n## Proposal\n${proposal.text}` : ''}`);
const decisionList = (v) => (empty(v) ? [] : String(v).split(/[,\s]+/).map(strip).filter(Boolean));

/** A decision record with its header, packet, context and problems. */
export function readDecision(root, id) {
  const abs = join(ceoRoot(root), DECISIONS_DIR, `${id}.md`);
  if (!existsSync(abs)) return null;
  const text = readFileSync(abs, 'utf8');
  const field = (n) => headerField(text, n);
  const packet = parsePacket(text);
  const context = parseContext(text);
  const proposal = parseProposal(text, field('Kind')?.value);
  const problems = [];
  const status = field('Status')?.value; const kind = field('Kind')?.value; const exposure = field('Exposure')?.value;
  const evaluation = strip(field('Evaluation')?.value) || null;
  if (!DECISION_STATUS.includes(status)) problems.push(`Status must be one of ${DECISION_STATUS.join(', ')}`);
  if (!DECISION_KINDS.includes(kind)) problems.push(`Kind must be one of ${DECISION_KINDS.join(', ')}`);
  if (!EXPOSURES.includes(exposure)) problems.push(`Exposure must be one of ${EXPOSURES.join(', ')}`);
  if (!EVALUATION_CLASSES.includes(evaluation)) problems.push(`Evaluation must be one of ${EVALUATION_CLASSES.join(', ')}: what predicting it tests, judged before the answer`);
  if (exposure === 'assisted' && empty(field('Exposure reason')?.value)) problems.push('an assisted decision names its Exposure reason');
  if (!nonEmpty(field('Asked by')?.value)) problems.push('Asked by names the role that framed the decision');
  const revises = decisionList(field('Revises')?.value);
  const related = decisionList(field('Related')?.value);
  for (const r of [...revises, ...related]) if (!DECISION_ID_RE.test(r)) problems.push(`Revises and Related name decision IDs such as D-0001, not "${r}"`);
  if (revises.includes(id) || related.includes(id)) problems.push('a decision cannot revise or relate to itself');
  const approvalTarget = field('Approval target')?.value;
  const presentation = [...packet.presentation, ...proposal.problems];
  let approval = null;
  if (kind === 'approval') {
    const m = String(approvalTarget ?? '').match(/^(\S+)\s+(\S+)$/);
    if (!m) problems.push('an approval decision names its "Approval target: <kind> <target>"');
    else approval = { kind: m[1], target: m[2], revision: strip(field('Approval revision')?.value) || null };
    if (approval && /,/.test(approval.target)) presentation.push(`one approval decision approves one target, so the human can approve, change or hold each on its own; split ${approval.target} into one decision each and say in each Proposal how they depend on each other`);
    if (approval && !approval.revision) problems.push('an approval decision names the "Approval revision:" it presents');
    const labels = packet.options.map((o) => o.label);
    if (labels[0] !== APPROVE_AS_PRESENTED || !APPROVAL_SECOND_OPTIONS.includes(labels[1]) || labels.length !== 2) problems.push(`an approval decision has exactly the options "${APPROVE_AS_PRESENTED}" and "${REQUEST_CHANGES}"`);
  }
  const framingProblems = [...packet.problems, ...context.problems];
  return {
    id, abs, text, status, kind, exposure, evaluation, category: strip(field('Category')?.value) || null, feature: strip(field('Feature')?.value) || null,
    asked_by: field('Asked by')?.value ?? null, revises, related, approval, packet, context, proposal, rationale: sectionText(text, 'Rationale'),
    hash: framingProblems.length ? null : packetHash(packet, context, proposal), problems: [...problems, ...framingProblems], presentation,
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

export const packets = (root) => readLog(root, PACKETS_FILE).items.map((x) => x.value);
export const latestPacket = (root, id) => packets(root).filter((p) => p.decision === id).at(-1) ?? null;
export const outcomes = (root) => readLog(root, OUTCOMES_FILE).items.map((x) => x.value);
const realCategory = (c) => (empty(c) ? null : c);

function ledgerOutcome(ledger, packet) {
  const a = packet.approval;
  if (!a) return null;
  const after = ledger.approvals.map((e) => e.record).filter((r) => r.kind === a.kind && r.target === a.target && isIso(r.timestamp) && Date.parse(r.timestamp) > Date.parse(packet.timestamp));
  const first = after.sort((x, y) => Date.parse(x.timestamp) - Date.parse(y.timestamp))[0];
  if (!first) return null;
  return { decision: packet.decision, packet_hash: packet.packet_hash, answer: first.revision === a.revision ? APPROVE_AS_PRESENTED : packet.options[1]?.label ?? REQUEST_CHANGES, type: 'choice', source: 'ledger', approval_id: first.id, timestamp: first.timestamp };
}

/** The human's runtime-captured answer to one opened packet: a choice, a free-text answer, or a request for a recommendation. */
function packetAnswer(packet, outs, ledger) {
  const mine = outs.filter((o) => o.decision === packet.decision && o.packet_hash === packet.packet_hash);
  const answer = mine.find((o) => o.type !== 'recommendation-requested') ?? (mine.length ? null : ledgerOutcome(ledger, packet));
  return { answer: answer ?? null, recommendationRequested: mine.some((o) => o.type === 'recommendation-requested') };
}

/** Every decision linked to `id` through Revises, in either direction: answers to any of them would reveal this one. */
function revisionChain(decisions, id) {
  const chain = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of decisions) {
      const linked = chain.has(d.id) ? d.revises : d.revises.some((r) => chain.has(r)) ? [d.id] : [];
      for (const x of linked) if (!chain.has(x)) { chain.add(x); grew = true; }
    }
  }
  return chain;
}

/**
 * The human's earlier decisions relevant to `decision`: same category, same feature, or named in Related.
 * Only the human's runtime-captured answers and the recorded rationale; never a prediction or an evaluation.
 */
export function decisionHistory(root, decision) {
  const ledger = loadLedger(root);
  const outs = outcomes(root);
  const decisions = listDecisions(root);
  const excluded = revisionChain(decisions, decision.id);
  const byId = new Map(decisions.map((d) => [d.id, d]));
  const category = realCategory(decision.category); const feature = realCategory(decision.feature);
  const latestAnswered = new Map();
  for (const packet of packets(root)) {
    if (excluded.has(packet.decision)) continue;
    const { answer } = packetAnswer(packet, outs, ledger);
    if (answer) latestAnswered.set(packet.decision, { packet, answer });
  }
  const history = [];
  for (const [id, { packet, answer }] of latestAnswered) {
    const d = byId.get(id);
    const relevant = (category && realCategory(packet.category) === category) || (feature && realCategory(packet.feature ?? d?.feature) === feature) || decision.related.includes(id);
    if (!relevant) continue;
    const chosen = packet.options.find((o) => o.label === answer.answer);
    history.push({
      decision: id, kind: packet.kind, category: realCategory(packet.category), feature: realCategory(packet.feature ?? d?.feature ?? null), question: packet.question,
      options: packet.options.map((o) => ({ id: o.id ?? optionId(o.label), label: o.label, summary: o.summary })),
      answer: chosen ? { type: 'choice', option_id: chosen.id ?? optionId(chosen.label), label: chosen.label } : { type: 'free-text', text: answer.answer },
      rationale: d?.rationale || null, decided_at: answer.timestamp,
    });
  }
  return history.sort((a, b) => Date.parse(a.decided_at) - Date.parse(b.decided_at) || a.decision.localeCompare(b.decision));
}

export const PAYLOAD_SCHEMA = 'solo-decision-payload/2';
export const CONTEXT_POLICY = 'solo-context/2: the human-facing Proposal, the decision record Context (excerpts verified against their sources), the refined vision, and the human\'s answered decisions in the same category or feature or named in Related, excluding the decision\'s own revision chain';
export const PREDICTION_TASK = {
  version: 'solo-predict-task/1',
  instruction: 'Predict which option this human will choose for the decision below, using only the information in this payload. '
    + 'Predict the human\'s choice, not the option you consider best. Select exactly one option by its id. '
    + 'If you can, give a probability for every option id, summing to 1, and separately report your confidence in the prediction as a number from 0 to 1.',
};

/** JSON with object keys sorted at every level, so the same content always has the same bytes and hash. */
export function canonicalJson(value) {
  const sort = (v) => (Array.isArray(v) ? v.map(sort)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v);
  return JSON.stringify(sort(value));
}

export const contentHash = (text) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
const contentFile = (dir, hash, ext) => `${dir}/${hash.replace(/^sha256:/, '')}${ext}`;
export const payloadFile = (hash) => contentFile(PAYLOADS_DIR, hash, '.json');
export const predictorInputFile = (hash) => contentFile(PREDICTOR_INPUTS_DIR, hash, '.txt');

/** Store `text` under its own hash; existing content is never rewritten. */
export function storeContent(root, rel, text) {
  const abs = stateFile(ceoRoot(root), rel);
  if (existsSync(abs)) {
    if (readFileSync(abs, 'utf8') !== text) throw new ContextError(`Unexpected content at ${rel}`);
    return rel;
  }
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, text, { flag: 'wx' });
  return rel;
}

/** The immutable payload of an opened packet, checked against its hash. */
export function readPayload(root, hash) {
  if (!/^sha256:[0-9a-f]{64}$/.test(hash)) throw new ContextError('Invalid payload hash');
  const abs = stateFile(ceoRoot(root), payloadFile(hash));
  if (!existsSync(abs)) throw new ContextError(`payload ${hash} is missing from ${PAYLOADS_DIR}`);
  const text = readFileSync(abs, 'utf8');
  if (contentHash(text) !== hash) throw new ContextError(`payload ${payloadFile(hash)} does not match its hash; payloads are immutable`);
  return { text, payload: JSON.parse(text) };
}

/** The canonical, self-contained payload both predictors receive: everything the decision needs, nothing about any prediction. */
export function buildPayload(root, d, excerpts, revision) {
  const vision = join(ceoRoot(root), REFINED_VISION_FILE);
  const visionText = existsSync(vision) ? readFileSync(vision, 'utf8') : null;
  return {
    schema: PAYLOAD_SCHEMA,
    context_policy: CONTEXT_POLICY,
    task: PREDICTION_TASK,
    decision: { id: d.id, revision, kind: d.kind, category: realCategory(d.category), feature: realCategory(d.feature) },
    question: d.packet.question,
    proposal: d.proposal.text,
    options: d.packet.options.map((o) => ({ id: o.id, label: o.label, summary: o.summary, detail: o.detail || null })),
    context: {
      text: d.context.body || null,
      excerpts: excerpts.map((e) => ({ source: e.source, revision: e.revision, verified: e.verified, text: e.text })),
      refined_vision: visionText === null ? null : { revision: docRevision(visionText), text: visionText },
    },
    history: decisionHistory(root, d),
  };
}

/**
 * Freeze a decision for presentation and prediction: log its packet and store its canonical payload, immutable and
 * hashed. Reopening unchanged text changes nothing; changed text becomes a new payload revision.
 */
export function openDecision(root, id) {
  if (!DECISION_ID_RE.test(id)) throw new UsageError('decision IDs look like D-0001');
  const d = readDecision(root, id);
  if (!d) throw new ContextError(`${DECISIONS_DIR}/${id}.md does not exist`);
  if (d.problems.length || d.presentation.length) throw new ContextError(`${id} is not ready to present: ${[...d.problems, ...d.presentation].join('; ')}`);
  if (d.status !== 'open') throw new ContextError(`${id} has Status ${d.status}; set Status: open when the packet is final`);
  const logged = latestPacket(root, id);
  if (logged?.packet_hash === d.hash) return { packet: logged, already: true };
  const checked = verifyExcerpts(ceoRoot(root), d.context.excerpts);
  if (checked.problems.length) throw new ContextError(`${id} is not ready to present: ${checked.problems.join('; ')}`);
  const revision = packets(root).filter((p) => p.decision === id).length + 1;
  const payload = buildPayload(root, d, checked.excerpts, revision);
  const text = canonicalJson(payload);
  const payloadHash = contentHash(text);
  storeContent(root, payloadFile(payloadHash), text);
  const packet = appendLog(root, PACKETS_FILE, {
    decision: id, packet_hash: d.hash, payload_hash: payloadHash, payload_revision: revision, context_policy: CONTEXT_POLICY,
    kind: d.kind, category: d.category, feature: d.feature, exposure: d.exposure, evaluation: d.evaluation, revises: d.revises, approval: d.approval,
    question: d.packet.question, options: d.packet.options.map((o) => ({ id: o.id, label: o.label, summary: o.summary })),
    history: payload.history.map((h) => h.decision), excerpts: checked.excerpts.map((e) => ({ source: e.source, revision: e.revision, verified: e.verified })),
  });
  return { packet, already: false };
}

export function decisionView(packet) {
  return {
    decision: packet.decision, packet_hash: packet.packet_hash, payload_hash: packet.payload_hash,
    question: packet.question,
    options: [...packet.options.map(({ label, summary }) => ({ label, summary })), { label: RECOMMEND_OPTION, summary: RECOMMEND_DESCRIPTION }],
  };
}

export function frozenDecision(root, packet) {
  const current = readDecision(root, packet.decision);
  if (!current || current.hash !== packet.packet_hash || current.status !== 'open' || current.problems.length || current.presentation.length) {
    throw new ContextError(`${packet.decision} changed since its packet was opened or is no longer open`);
  }
  for (const field of ['kind', 'approval', 'category', 'feature', 'evaluation', 'revises', 'exposure']) {
    if (canonicalJson(packet[field]) !== canonicalJson(current[field])) {
      throw new ContextError(`${packet.decision}: ${field} changed since the packet was opened. Revise the proposal and open a new packet.`);
    }
  }
  if (current.approval) {
    const { kind, target, revision } = current.approval;
    if (target.includes('..') || /[\\/]/.test(target)) throw new ContextError('Invalid approval target');
    const actual = currentRevision(ceoRoot(root), kind, target);
    if (actual !== undefined && actual !== revision) throw new ContextError(`${packet.decision}: approval target changed or is missing`);
  }
  const { payload } = readPayload(root, packet.payload_hash);
  const options = payload.options.map(({ id, label, summary }) => ({ id, label, summary }));
  if (payload.decision.id !== current.id || payload.decision.revision !== packet.payload_revision || payload.decision.kind !== current.kind
    || payload.question !== packet.question || payload.question !== current.packet.question || payload.proposal !== current.proposal.text
    || canonicalJson(options) !== canonicalJson(packet.options)) throw new ContextError(`${current.id}: frozen payload does not match the packet`);
  return payload;
}

export function presentationProblems(packet, view, currentHash) {
  const want = decisionView(packet);
  const problems = [];
  if (currentHash !== packet.packet_hash) problems.push(`${packet.decision} changed since its packet was opened; run "solo-check decision open ${packet.decision}" again`);
  if (view.decision !== packet.decision) problems.push('wrong decision ID');
  if (view.multiple) problems.push('a decision packet is single-choice');
  if ((view.question ?? '').trim() !== want.question) problems.push(`the question must read exactly: ${want.question}`);
  if (canonicalJson(view.options) !== canonicalJson(want.options)) problems.push(`the options must be exactly, in order: ${want.options.map((o) => `"${o.label}" (${o.summary})`).join('; ')}`);
  const presented = [view.question, ...view.options.filter((o) => o.label !== RECOMMEND_OPTION).flatMap((o) => [o.label, o.summary])].join('\n');
  const lint = presented.match(RECOMMENDATION_RE);
  if (lint) problems.push(`the presentation must be neutral, but it says "${lint[0]}"`);
  return problems;
}

export function readyPresentation(root, id, view) {
  const packet = latestPacket(root, id);
  if (!packet) throw new ContextError(`${id} has no opened packet; run "solo-check decision open ${id}" first, then "solo decision predict ${id}".`);
  const current = readDecision(root, id);
  const problems = presentationProblems(packet, view ?? decisionView(packet), current?.hash);
  if (problems.length) throw new ContextError(`${id} must be presented exactly as its neutral packet: ${problems.join('; ')}.`);
  frozenDecision(root, packet);
  const missing = configuredSlots(root).filter((slot) => !slotAttempts(root, slot, packet.payload_hash).attempts.length);
  if (missing.length) throw new ContextError(`${id}: the ${missing.join(' and ')} predictor(s) must record a prediction, or their failure, before the human sees the decision. Run "solo decision predict ${id}" on its own first.`);
  return decisionView(packet);
}

/** Every dispatch record of one predictor, in order, with its line index for the ordering proof. */
export const predictionRecords = (root, slot) => readLog(root, predictionsFile(slot)).items.map((x, index) => ({ ...x.value, index }));

/** Each predictor's attempts for one payload: the first successful prediction counts, failures stay on record. */
export function slotAttempts(root, slot, payloadHash) {
  const attempts = predictionRecords(root, slot).filter((p) => p.payload_hash === payloadHash);
  return { attempts, ok: attempts.find((p) => p.status === 'ok') ?? null, last: attempts.at(-1) ?? null };
}

/** Trusted runtime only: note how many lines each predictions log has now, so a later answer can prove it came after them. */
export function stampPredictions(root, write = appendLog) {
  const stamps = readLog(root, PREDICTION_STAMPS_FILE).items.map((x) => x.value);
  const written = [];
  for (const file of PREDICTION_FILES) {
    const log = readLog(root, file);
    const count = log.items.length;
    const last = stamps.filter((s) => s.file === file).at(-1);
    if (!count || (last && last.lines >= count)) continue;
    written.push(write(root, PREDICTION_STAMPS_FILE, { file, lines: count, sha: fileRevision(lines(log.text).slice(0, count).join('\n')) }));
  }
  return written;
}

/** When each prediction line was first seen by the runtime, and whether any predictions log was rewritten. */
export function predictionTimeline(root) {
  const stamps = readLog(root, PREDICTION_STAMPS_FILE).items.map((x) => x.value).filter((s) => PREDICTION_FILES.includes(s.file));
  const texts = Object.fromEntries(PREDICTION_FILES.map((f) => [f, lines(readLog(root, f).text)]));
  const rewrittenFiles = new Set(stamps.filter((s) => fileRevision(texts[s.file].slice(0, s.lines).join('\n')) !== s.sha).map((s) => s.file));
  return {
    rewritten: (file) => rewrittenFiles.has(file),
    rewrittenFiles: [...rewrittenFiles],
    stampedAt: (file, index) => stamps.find((s) => s.file === file && s.lines > index)?.timestamp ?? null,
  };
}

export function captureAnswer(root, view, answer, { source, session_id = null, host, by }, write = appendLog) {
  const current = readyPresentation(root, view.decision, view);
  if (!source || !nonEmpty(answer) || current.packet_hash !== view.packet_hash || current.payload_hash !== view.payload_hash) {
    throw new ContextError(`${view.decision}: invalid answer or stale presentation`);
  }
  const packet = latestPacket(root, view.decision);
  if (packetAnswer(packet, outcomes(root), loadLedger(root)).answer || delegatedLog(root).some((r) =>
    r.type === 'decided' && r.decision === view.decision && r.packet_hash === view.packet_hash)) {
    throw new ContextError(`${view.decision} is already answered or decided`);
  }
  const type = answer === RECOMMEND_OPTION ? 'recommendation-requested' : packet.options.some((o) => o.label === answer) ? 'choice' : 'other';
  stampPredictions(root, write);
  return write(root, OUTCOMES_FILE, {
    decision: view.decision, packet_hash: view.packet_hash, payload_hash: view.payload_hash ?? null, answer, type, source, session_id, host, by,
  });
}

/** Whether `id`'s current packet has an answer or a delegated decision, so a prediction now would not be prospective. */
export function packetSettled(root, packet) {
  return outcomes(root).some((o) => o.decision === packet.decision && o.packet_hash === packet.packet_hash)
    || delegatedLog(root).some((x) => x.decision === packet.decision && x.packet_hash === packet.packet_hash)
    || Boolean(ledgerOutcome(loadLedger(root), packet));
}

function slotResult(root, slot, packet, outcome, decisionExclusion, timeline) {
  const { attempts, ok, last } = slotAttempts(root, slot, packet.payload_hash);
  const stampedAt = ok ? timeline.stampedAt(predictionsFile(slot), ok.index) : null;
  const outcomeAt = outcome?.timestamp ?? null;
  const exclusion = decisionExclusion
    ?? (!attempts.length ? 'unpredicted'
      : !ok ? `prediction-${last.status}`
        : timeline.rewritten(predictionsFile(slot)) ? 'predictions-rewritten'
          : !stampedAt || !outcomeAt || Date.parse(stampedAt) >= Date.parse(outcomeAt) || Date.parse(ok.timestamp) >= Date.parse(outcomeAt) ? 'prediction-not-before-answer'
            : null);
  const actual = outcome?.type === 'choice' ? packet.options.find((o) => o.label === outcome.answer)?.id ?? null : null;
  if (!ok) return { status: last?.status ?? null, attempts: attempts.length, counts: false, exclusion };
  const probs = ok.probabilities ?? null;
  return {
    status: 'ok', attempts: attempts.length, selected: ok.selected, probabilities: probs, probability_kind: ok.probability_kind ?? null,
    p_selected: probs ? probs[ok.selected] ?? null : null, confidence: ok.confidence ?? null, confidence_kind: ok.confidence_kind ?? null,
    execution: ok.execution ?? null, model: ok.model ?? null, config: ok.config ?? null, cohort: ok.cohort ?? null, telemetry: ok.telemetry ?? null, harness: ok.harness ?? null,
    predicted_at: ok.timestamp, stamped_at: stampedAt,
    correct: actual !== null ? ok.selected === actual : null,
    p_actual: actual !== null && probs ? probs[actual] ?? 0 : null,
    counts: exclusion === null, exclusion,
  };
}

/**
 * Every opened packet that the human answered or the runtime decided, joined with each predictor's first
 * successful prediction for its payload. Unresolved predictions are never included, so nothing here can leak one.
 */
export function resolvedDecisions(root) {
  const ledger = loadLedger(root);
  const outs = outcomes(root);
  const timeline = predictionTimeline(root);
  const delegated = delegatedLog(root);
  const result = [];
  for (const packet of packets(root)) {
    const { answer: outcome, recommendationRequested } = packetAnswer(packet, outs, ledger);
    const decided = delegated.find((x) => x.type === 'decided' && x.decision === packet.decision && x.packet_hash === packet.packet_hash) ?? null;
    if (!outcome && !decided) continue;
    const exclusion = !outcome ? 'delegated'
      : packet.exposure === 'assisted' || recommendationRequested ? 'assisted'
        : outcome.type !== 'choice' ? 'revised'
          : null;
    const option = outcome?.type === 'choice' ? packet.options.find((o) => o.label === outcome.answer) : null;
    result.push({
      decision: packet.decision, packet_hash: packet.packet_hash, payload_hash: packet.payload_hash ?? null, payload_revision: packet.payload_revision ?? null,
      kind: packet.kind, category: realCategory(packet.category), evaluation: packet.evaluation ?? null, exposure: packet.exposure,
      options: packet.options.map((o) => o.id ?? optionId(o.label)), question: packet.question,
      outcome: outcome ? { answer: outcome.answer, option_id: option ? option.id ?? optionId(option.label) : null, type: outcome.type, source: outcome.source, at: outcome.timestamp ?? null } : null,
      delegated: decided ? { id: decided.id, option: decided.option, at: decided.timestamp } : null,
      predictions: Object.fromEntries(PREDICTOR_SLOTS.map((slot) => [slot, slotResult(root, slot, packet, outcome, exclusion, timeline)])),
      exclusion,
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

export const CONFIDENCE_SIGNALS = ['p_selected', 'confidence'];

/** Reliability, expected calibration error and precision/coverage at cutoffs for one confidence signal. */
function signalCalibration(entries, signal, level, cutoffs) {
  const xs = entries.filter((e) => typeof e[signal] === 'number');
  const n = xs.length;
  if (!n) return { n: 0, ece: null, reliability: [], thresholds: [] };
  const bins = Array.from({ length: 10 }, () => ({ n: 0, conf: 0, correct: 0 }));
  for (const e of xs) {
    const b = bins[Math.min(9, Math.floor(e[signal] * 10))];
    b.n++; b.conf += e[signal]; b.correct += e.correct ? 1 : 0;
  }
  return {
    n,
    ece: bins.reduce((s, b) => s + (b.n ? (b.n / n) * Math.abs(b.correct / b.n - b.conf / b.n) : 0), 0),
    reliability: bins.map((b, i) => ({ bin: `${i / 10}-${(i + 1) / 10}`, n: b.n, mean_confidence: b.n ? b.conf / b.n : null, accuracy: b.n ? b.correct / b.n : null })).filter((b) => b.n),
    thresholds: cutoffs.map((cutoff) => {
      const above = xs.filter((e) => e[signal] >= cutoff);
      const k = above.filter((e) => e.correct).length;
      return { cutoff, n: above.length, correct: k, coverage: above.length / n, precision: above.length ? k / above.length : null, lower_bound: clopperPearsonLower(k, above.length, level) };
    }),
  };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Accuracy, proper scores where a full distribution exists, both confidence signals, approval errors, latency and cost. */
export function scores(entries, { level = CONFIDENCE_LEVEL_DEFAULT, cutoffs = CUTOFFS } = {}) {
  const n = entries.length;
  const probabilistic = entries.filter((e) => e.probabilities);
  let brier = 0; let logLoss = 0; let brierU = 0; let logLossU = 0;
  for (const e of probabilistic) {
    const k = e.options.length;
    for (const o of e.options) {
      const y = o === e.actual ? 1 : 0;
      brier += ((e.probabilities[o] ?? 0) - y) ** 2;
      brierU += (1 / k - y) ** 2;
    }
    logLoss += -Math.log(Math.max(e.p_actual, 1e-6));
    logLossU += Math.log(k);
  }
  const m = probabilistic.length;
  const approvals = entries.filter((e) => e.kind === 'approval');
  const approveId = optionId(APPROVE_AS_PRESENTED);
  const actualApproved = approvals.filter((e) => e.actual === approveId);
  const actualRejected = approvals.filter((e) => e.actual !== approveId);
  const falseApprovals = actualRejected.filter((e) => e.selected === approveId).length;
  const falseRejections = actualApproved.filter((e) => e.selected !== approveId).length;
  const tele = (key) => entries.map((e) => e.telemetry?.[key]).filter((v) => typeof v === 'number');
  const harnessLatency = entries.map((e) => e.harness?.latency_ms).filter((v) => typeof v === 'number');
  const costs = tele('cost_usd');
  return {
    n, accuracy: n ? entries.filter((e) => e.correct).length / n : null,
    probabilistic: m, brier: m ? brier / m : null, log_loss: m ? logLoss / m : null, brier_uniform: m ? brierU / m : null, log_loss_uniform: m ? logLossU / m : null,
    skill: m && brierU ? 1 - brier / brierU : null,
    calibration: Object.fromEntries(CONFIDENCE_SIGNALS.map((s) => [s, signalCalibration(entries, s, level, cutoffs)])),
    approvals: approvals.length ? {
      n: approvals.length, false_approvals: falseApprovals, false_rejections: falseRejections,
      false_approval_rate: actualRejected.length ? falseApprovals / actualRejected.length : null,
      false_rejection_rate: actualApproved.length ? falseRejections / actualApproved.length : null,
    } : null,
    cost_latency: {
      model_latency_ms: { n: tele('latency_ms').length, mean: mean(tele('latency_ms')), median: median(tele('latency_ms')) },
      harness_latency_ms: { n: harnessLatency.length, mean: mean(harnessLatency), median: median(harnessLatency) },
      cost_usd: { n: costs.length, total: costs.length ? costs.reduce((a, b) => a + b, 0) : null, mean: mean(costs) },
      input_tokens: { n: tele('input_tokens').length, mean: mean(tele('input_tokens')) },
      output_tokens: { n: tele('output_tokens').length, mean: mean(tele('output_tokens')) },
    },
  };
}

const groupBy = (xs, key) => { const m = new Map(); for (const x of xs) { const k = key(x) ?? 'unknown'; m.set(k, [...(m.get(k) ?? []), x]); } return m; };
const scoredEntry = (r, p) => ({ ...p, decision: r.decision, kind: r.kind, category: r.category, evaluation: r.evaluation, options: r.options, actual: r.outcome.option_id });

/** How often each predictor answered when asked, from every dispatch record, failures included. */
function availability(root, slot) {
  const byPayload = groupBy(predictionRecords(root, slot), (p) => `${p.decision} ${p.payload_hash}`);
  const statuses = {};
  let succeeded = 0;
  for (const attempts of byPayload.values()) {
    if (attempts.some((a) => a.status === 'ok')) succeeded++;
    for (const a of attempts) statuses[a.status] = (statuses[a.status] ?? 0) + 1;
  }
  return { payloads: byPayload.size, succeeded, failure_rate: byPayload.size ? 1 - succeeded / byPayload.size : null, attempts: statuses };
}

/**
 * The shadow-prediction experiment: each predictor's accuracy and calibration per cohort (model, version and
 * configuration, task and context policy), and a matched comparison on decisions both predicted from the same payload.
 * Only the human's neutral, runtime-captured answers count; every exclusion is counted, never dropped.
 */
export function calibrationReport(root, { level = CONFIDENCE_LEVEL_DEFAULT, cutoffs = CUTOFFS, slots = PREDICTOR_SLOTS } = {}) {
  const answered = resolvedDecisions(root).filter((r) => r.outcome);
  const eligible = answered.filter((r) => !r.exclusion);
  const decisionExcluded = {};
  for (const r of answered) if (r.exclusion) decisionExcluded[r.exclusion] = (decisionExcluded[r.exclusion] ?? 0) + 1;
  const opts = { level, cutoffs };
  const summarize = (entries) => ({
    ...scores(entries, opts),
    by_category: Object.fromEntries([...groupBy(entries, (e) => e.category ?? 'uncategorized')].sort().map(([k, v]) => [k, scores(v, opts)])),
    by_evaluation: Object.fromEntries([...groupBy(entries, (e) => e.evaluation ?? 'unclassified')].sort().map(([k, v]) => [k, scores(v, opts)])),
  });
  const predictors = {};
  for (const slot of slots) {
    const missing = {};
    const counted = [];
    for (const r of eligible) {
      const p = r.predictions[slot];
      if (p.counts) counted.push(scoredEntry(r, p));
      else missing[p.exclusion] = (missing[p.exclusion] ?? 0) + 1;
    }
    predictors[slot] = {
      availability: availability(root, slot), eligible: eligible.length, counted: counted.length, missing,
      cohorts: [...groupBy(counted, (e) => e.cohort)].map(([cohort, entries]) => ({ cohort, execution: entries[0].execution, model: entries[0].model, config: entries[0].config, ...summarize(entries) })),
    };
  }
  const pairs = groupBy(eligible.filter((r) => slots.every((s) => r.predictions[s].counts)), (r) => slots.map((s) => r.predictions[s].cohort).join(' | '));
  const matched = [...pairs].map(([key, rows]) => {
    const [a, b] = slots;
    const agree = rows.filter((r) => r.predictions[a].selected === r.predictions[b].selected);
    const disagree = rows.filter((r) => r.predictions[a].selected !== r.predictions[b].selected);
    const acc = (rs, s) => (rs.length ? rs.filter((r) => r.predictions[s].correct).length / rs.length : null);
    return {
      cohorts: Object.fromEntries(slots.map((s) => [s, rows[0].predictions[s].cohort])), n: rows.length,
      accuracy: Object.fromEntries(slots.map((s) => [s, acc(rows, s)])),
      agreement_rate: agree.length / rows.length,
      when_agree: { n: agree.length, accuracy: acc(agree, a) },
      when_disagree: {
        n: disagree.length,
        correct: Object.fromEntries(slots.map((s) => [s, disagree.filter((r) => r.predictions[s].correct).length])),
        neither: disagree.filter((r) => slots.every((s) => !r.predictions[s].correct)).length,
      },
      key,
    };
  }).map(({ key, ...rest }) => rest);
  const limits = [];
  if (!eligible.length) limits.push('no neutral, answered decisions yet: predictive performance is unknown');
  else limits.push(`${eligible.length} neutral answered decision(s): the precision lower bounds are at ${Math.round(level * 100)}% confidence and do not establish future reliability`);
  limits.push('cohorts are never pooled: a change of model, version, configuration, task or context policy starts a new cohort');
  limits.push('self-reported probabilities and confidence are measurements to calibrate, not calibrated values');
  limits.push('predictive accuracy is not organizational trust and grants no authority');
  return { confidence_level: level, answered: answered.length, eligible: eligible.length, excluded: decisionExcluded, predictors, matched, limits };
}


export const PREDICT_TRANSPORTS = ['host', 'claude', 'command', 'http'];
export const MAX_PREDICT_TIMEOUT_SECONDS = 300;

/**
 * The shadow predictors the human configured in predictors.yaml, one per slot. A missing file or slot means that
 * predictor is not part of the experiment; a slot with problems is still dispatched, and records itself unavailable.
 */
export function predictorConfig(root) {
  const abs = join(ceoRoot(root), PREDICTORS_FILE);
  const slots = Object.fromEntries(PREDICTOR_SLOTS.map((s) => [s, null]));
  if (!existsSync(abs)) return { exists: false, slots, problems: [] };
  let doc;
  try { doc = parseYaml(readFileSync(abs, 'utf8'), PREDICTORS_FILE); } catch (e) { return { exists: true, slots, problems: [e.message] }; }
  const problems = [];
  for (const k of Object.keys(doc ?? {})) if (!PREDICTOR_SLOTS.includes(k)) problems.push(`unknown predictor slot "${k}"; the slots are ${PREDICTOR_SLOTS.join(' and ')}`);
  for (const slot of PREDICTOR_SLOTS) {
    const c = doc?.[slot];
    if (c === null || c === undefined || c?.enabled === false) continue;
    const mine = [];
    if (typeof c !== 'object' || Array.isArray(c)) { problems.push(`${slot}: must be a mapping`); slots[slot] = { transport: null, problems: [`${slot} is not a mapping`] }; continue; }
    if (!PREDICT_TRANSPORTS.includes(c.transport)) mine.push(`transport must be one of ${PREDICT_TRANSPORTS.join(', ')}`);
    const timeout = c.timeout_seconds;
    if (typeof timeout !== 'number' || timeout <= 0 || timeout > MAX_PREDICT_TIMEOUT_SECONDS) mine.push(`timeout_seconds must be a number from 1 to ${MAX_PREDICT_TIMEOUT_SECONDS}`);
    if (['host', 'claude'].includes(c.transport) && !nonEmpty(c.model)) mine.push('a host predictor names its model');
    for (const field of ['host', 'provider', 'model_id']) {
      if (c[field] !== undefined && !nonEmpty(c[field])) mine.push(`${field} must be a non-empty string`);
    }
    if (c.transport === 'command' && (!Array.isArray(c.command) || !c.command.length || c.command.some((x) => !nonEmpty(String(x ?? ''))))) mine.push('a command predictor lists its command as [program, arg, ...]');
    if (c.transport === 'http' && !/^https?:\/\//.test(String(c.url ?? ''))) mine.push('an http predictor names its url (http:// or https://)');
    if (c.headers !== undefined && c.headers !== null && (typeof c.headers !== 'object' || Array.isArray(c.headers) || Object.values(c.headers).some((v) => !/^[A-Z_][A-Z0-9_]*$/.test(String(v))))) {
      mine.push('headers maps each header name to the environment variable that holds its value, never to the value itself');
    }
    for (const m of mine) problems.push(`${slot}: ${m}`);
    slots[slot] = { ...c, slot, timeout_seconds: timeout, problems: mine };
  }
  return { exists: true, slots, problems };
}

export const configuredSlots = (root) => PREDICTOR_SLOTS.filter((s) => predictorConfig(root).slots[s]);

/** What the presenter may know about a decision's predictions before the answer: which predictors were dispatched and whether they answered, never what. */
export function predictionStatus(root, id) {
  const packet = latestPacket(root, id);
  if (!packet) throw new ContextError(`${id} has no opened packet; run "solo-check decision open ${id}" first`);
  const config = predictorConfig(root);
  return {
    decision: id, payload_hash: packet.payload_hash ?? null, payload_revision: packet.payload_revision ?? null,
    predictors: PREDICTOR_SLOTS.filter((s) => config.slots[s] || slotAttempts(root, s, packet.payload_hash).attempts.length).map((slot) => {
      const { attempts, ok, last } = slotAttempts(root, slot, packet.payload_hash);
      return { slot, configured: Boolean(config.slots[slot]), dispatched: attempts.length > 0, status: ok ? 'recorded' : last ? last.status : 'not dispatched' };
    }),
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

export const DELEGATED_SLOT = 'ceo';

/**
 * Whether the CEO may decide `id` itself now, judged on the CEO predictor's own cohort history only; the
 * external predictor never decides. The runtime, never the CEO, also draws the blind audit sample.
 */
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
  if (packet && packetSettled(root, packet)) reasons.push(`${id} is already answered, decided or selected for audit`);
  const pred = packet?.payload_hash ? slotAttempts(root, DELEGATED_SLOT, packet.payload_hash).ok : null;
  if (!pred) reasons.push(`${id} has no successful CEO prediction`);
  const pSelected = pred?.probabilities ? pred.probabilities[pred.selected] ?? null : null;
  if (pred && pSelected === null) reasons.push('the CEO prediction has no probability distribution, so its confidence cannot be checked');
  const policy = status.policy;
  if (pSelected !== null && typeof policy?.confidence_cutoff === 'number' && pSelected < policy.confidence_cutoff) reasons.push(`confidence ${pSelected} is below the cutoff ${policy.confidence_cutoff}`);
  if (d && pred && policy && !DELEGATION_NUMBERS.some((k) => typeof policy[k] !== 'number')) {
    const history = resolvedDecisions(root).filter((r) => !r.exclusion && r.predictions[DELEGATED_SLOT].counts && r.category === realCategory(d.category)
      && r.predictions[DELEGATED_SLOT].cohort === pred.cohort).map((r) => scoredEntry(r, r.predictions[DELEGATED_SLOT]));
    const above = history.filter((e) => typeof e.p_selected === 'number' && e.p_selected >= policy.confidence_cutoff);
    const k = above.filter((e) => e.correct).length;
    const lower = clopperPearsonLower(k, above.length, policy.confidence_level);
    const skill = scores(history).skill;
    if (history.length < policy.min_decisions) reasons.push(`category ${d.category} has ${history.length} counted decision(s) in the CEO predictor's current cohort; the policy needs ${policy.min_decisions}`);
    if (lower < policy.precision_lower_bound) reasons.push(`precision at or above ${policy.confidence_cutoff} has lower bound ${lower.toFixed(4)} (${k}/${above.length}); the policy needs ${policy.precision_lower_bound}`);
    if (skill === null || skill < policy.min_skill) reasons.push(`skill over the uniform baseline is ${skill === null ? 'unknown' : skill.toFixed(3)}; the policy needs ${policy.min_skill}`);
  }
  const eligible = !reasons.length;
  const label = pred ? packet.options.find((o) => (o.id ?? optionId(o.label)) === pred.selected)?.label ?? null : null;
  return {
    eligible, reasons, decision: id, packet_hash: packet?.packet_hash ?? null, option: label, confidence: pSelected,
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
export function recordAgentCommits(root, before, { startedAt, session_id = null, agent_id = null, agent_type = null, command = '', write = appendLog, execution }) {
  const after = refTips(root);
  const fresh = after.filter((t) => !before.includes(t));
  if (!fresh.length) return [];
  let out = '';
  try { out = git(root, ['rev-list', '--format=%H %ct', '--no-commit-header', ...fresh, ...(before.length ? ['--not', ...before] : [])]); } catch { return []; }
  const since = Math.floor(Date.parse(startedAt) / 1000) - 5;
  const known = new Set(readLog(root, AGENT_COMMITS_FILE).items.map((x) => x.value.sha));
  return out.split('\n').filter(Boolean).map((l) => l.split(' ')).filter(([sha, ct]) => Number(ct) >= since && !known.has(sha))
    .map(([sha]) => write(root, AGENT_COMMITS_FILE, { sha, session_id, agent_id, agent_type: agent_type ? baseAgentType(agent_type) : null, command: command.slice(0, 200), execution }));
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
    const recorded = agent.get(sha);
    commits.push({ sha, at, author, by, classification, product_files: product.length, co_authored: Boolean(String(coauthors ?? '').trim()),
      ...(recorded?.execution ? { execution: recorded.execution, source: recorded.source ?? 'observed-command', agent_id: recorded.agent_id } : {}) });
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
  const ledger = loadLedger(root); const outs = outcomes(root); const delegated = delegatedLog(root);
  for (const d of listDecisions(root)) {
    if (d.status !== 'open') continue;
    const packet = latestPacket(root, d.id);
    if (!packet || packet.packet_hash !== d.hash) { actions.push({ owner: d.asked_by ?? 'ceo', action: 'open-packet', decision: d.id, message: `run "solo-check decision open ${d.id}" before it is presented` }); continue; }
    const { answer, recommendationRequested } = packetAnswer(packet, outs, ledger);
    const decided = delegated.some((x) => x.type === 'decided' && x.decision === d.id && x.packet_hash === packet.packet_hash);
    if (answer || decided) {
      actions.push({ owner: d.asked_by ?? 'ceo', action: 'record-outcome', decision: d.id, message: `${d.id} is ${decided ? 'decided under delegation' : 'answered'}: set Status: ${decided ? 'delegated' : 'decided'} and record the human's rationale` });
      continue;
    }
    if (recommendationRequested) {
      actions.push({ owner: 'ceo', action: 'present', decision: d.id, message: `the human asked for a recommendation on ${d.id}: have ${d.asked_by ?? 'its asker'} add it to Exploration, then present ${d.id} again (it is now assisted)` });
      continue;
    }
    const undispatched = configuredSlots(root).filter((slot) => !slotAttempts(root, slot, packet.payload_hash).attempts.length);
    const step = undispatched.length ? `run "solo decision predict ${d.id}" on its own (${undispatched.join(', ')} not yet dispatched), then present it` : `present ${d.id}`;
    actions.push({ owner: 'ceo', action: 'present', decision: d.id, message: `${step}${d.problems.length ? ` (problems: ${d.problems.join('; ')})` : ''}` });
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
      const latest = latestPacket(root, d.id);
      const alreadyPresented = latest && latest.packet_hash === d.hash;
      const answered = latest && packetAnswer(latest, outcomes(root), loadLedger(root)).answer;
      if (d.status === 'open' && !answered) for (const p of d.presentation) (alreadyPresented ? warn : err)(rel, null, p);
      if (d.status === 'open' && alreadyPresented && answered) {
        warn(rel, null, `${d.id} is answered, but its Status is still open; set Status: decided and record the human's rationale`);
      }
      if (d.status === 'decided' && !outcomes(root).some((o) => o.decision === d.id) && !resolvedDecisions(root).some((r) => r.decision === d.id && r.outcome)) {
        warn(rel, null, `${d.id} is decided but no runtime-captured answer exists; it will not count for calibration`);
      }
      if (d.status === 'delegated' && !delegatedLog(root).some((x) => x.type === 'decided' && x.decision === d.id)) err(rel, null, `${d.id} is marked delegated, but the runtime recorded no delegated decision for it`);
    }
  }
  for (const rel of [PACKETS_FILE, ...PREDICTION_FILES, OUTCOMES_FILE, PREDICTION_STAMPS_FILE, DELEGATED_DECISIONS_FILE, SWARM_FILE, REPORTED_SWARM, AGENT_COMMITS_FILE]) {
    for (const e of readLog(root, rel).errors) errors.push(e);
  }
  for (const file of predictionTimeline(root).rewrittenFiles) err(file, null, 'this predictions log was changed after the runtime stamped it; predictions are written only by the hook, so none of them count until it is restored');
  const payloadChecked = new Map();
  const payloadProblem = (hash) => {
    if (!payloadChecked.has(hash)) { try { readPayload(root, hash); payloadChecked.set(hash, null); } catch (e) { payloadChecked.set(hash, e.message); } }
    return payloadChecked.get(hash);
  };
  for (const p of packets(root)) if (p.payload_hash && payloadProblem(p.payload_hash)) err(PACKETS_FILE, null, `${p.decision}: ${payloadProblem(p.payload_hash)}`);
  for (const slot of PREDICTOR_SLOTS) {
    for (const r of predictionRecords(root, slot)) {
      if (r.payload_hash && payloadProblem(r.payload_hash)) err(predictionsFile(slot), null, `${r.decision}: ${payloadProblem(r.payload_hash)}`);
      const input = r.harness?.input;
      if (input?.stored && (!existsSync(join(root, input.stored)) || contentHash(readFileSync(join(root, input.stored), 'utf8')) !== input.sha256)) {
        err(predictionsFile(slot), null, `${r.decision}: the stored predictor input ${input.stored} is missing or does not match its hash`);
      }
    }
  }
  const config = predictorConfig(root);
  for (const p of config.problems) err(PREDICTORS_FILE, null, p);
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
