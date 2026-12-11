#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  APPEND_ONLY_FILES, APPROVAL_USES_FILE, BUILD_ROLES, CEO_DIR, HOOK_WRITTEN_FILES, LEDGER_FILES, MIRROR_FILE_RE, OPERATION_LOG, PREDICTION_FILES, REMOTE_TRACKERS, STATE_DIR,
  SWARM_FILE, WORKER_REPORT_RE, WORKTREES_DIR, appendOperationEvent, completionProblems, consumeApproval, isAidProject, isTrackerWrite, operationState, parseYaml,
  readIssueTracker, resolveApproval, syncGitHubIssues, ContextError,
} from './solo-lib.mjs';
import {
  appendLog, baseAgentType, captureOutcomes, configuredSlots, exerciseDelegation, latestPacket, presentationProblems, readDecision, recordAgentCommits,
  recordAgentStart, refTips, skillDecision, slotAttempts, spawnDecision, stampPredictions, validateAll,
} from './solo-ceo.mjs';
import { dispatchPredictions } from './solo-predict.mjs';

const block = (msg) => { process.stderr.write(`SoloFactory: ${msg}\n`); process.exit(2); };
const allow = () => process.exit(0);

function readStdin() {
  try { return JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

const input = readStdin();
const mode = process.argv[2];
const root = resolve(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
if (!isAidProject(root)) allow();

const snapshotsRoot = join(process.env.CLAUDE_PLUGIN_DATA || join(tmpdir(), 'solo-hook'), 'ledger-snapshots');
const hookStateDir = join(snapshotsRoot, createHash('sha256').update(root).digest('hex').slice(0, 16));
const AUTHORITY_FIELDS = ['developer_approval_required', 'permission_level', 'entrypoint', 'side_effects'];
const APPROVE_IN_TERMINAL = 'Ask the human to record it in their own terminal with "solo approve" (or "solo-check approve").';

const PROTECTED_FILES = [...LEDGER_FILES, ...HOOK_WRITTEN_FILES, ...APPEND_ONLY_FILES];
const agentId = input.agent_id ?? null;
const agentType = baseAgentType(input.agent_type);
const lineHash = (line) => createHash('sha256').update(line).digest('hex');
const journalFile = () => join(hookStateDir, 'journal.txt');
const journal = () => new Set(existsSync(journalFile()) ? readFileSync(journalFile(), 'utf8').split('\n').filter(Boolean) : []);

function hookAppend(projectRoot, rel, record) {
  const written = appendLog(projectRoot, rel, record);
  mkdirSync(hookStateDir, { recursive: true });
  writeFileSync(journalFile(), `${lineHash(JSON.stringify(written))}\n`, { flag: 'a' });
  return written;
}

const realOrNull = (p) => { try { return realpathSync(p); } catch { return null; } };
const fileIdentity = (p) => { try { const s = statSync(p); return `${s.dev}:${s.ino}`; } catch { return null; } };

function resolvedTarget(p) {
  const abs = isAbsolute(p) ? p : resolve(input.cwd || root, p);
  const parent = realOrNull(dirname(abs));
  return { abs, real: realOrNull(abs) ?? (parent ? join(parent, basename(abs)) : abs) };
}

const isInside = (dir, p) => { const rel = relative(dir, p); return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel)); };
const sameFile = (a, b) => (process.platform === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase());

function writesProtectedFile(p) {
  const { abs, real } = resolvedTarget(p);
  const identity = fileIdentity(abs);
  const protectedFiles = PROTECTED_FILES.map((f) => join(root, f));
  const aliasesLedger = protectedFiles.some((f) => sameFile(abs, f)
    || sameFile(real, realOrNull(f) ?? f)
    || (identity !== null && identity === fileIdentity(f)));
  return aliasesLedger || isInside(snapshotsRoot, abs) || isInside(realOrNull(snapshotsRoot) ?? snapshotsRoot, real);
}

function projectRelative(p) {
  const rel = relative(root, resolvedTarget(p).abs);
  return rel.startsWith('..') || isAbsolute(rel) ? null : rel.split(sep).join('/');
}

function manifests() {
  const dir = join(root, STATE_DIR, 'interop');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => {
    const name = f.replace(/\.ya?ml$/, '');
    try { return { name, doc: parseYaml(readFileSync(join(dir, f), 'utf8'), f) }; } catch { return { name, doc: null }; }
  });
}

function resultingContent(tool, ti, current) {
  if (tool === 'Write') return ti.content ?? '';
  const apply = (text, e) => {
    if (typeof e.old_string !== 'string' || !text.includes(e.old_string)) return null;
    return e.replace_all ? text.split(e.old_string).join(e.new_string ?? '') : text.replace(e.old_string, () => e.new_string ?? '');
  };
  if (tool === 'Edit') return current === null ? null : apply(current, ti);
  if (tool === 'MultiEdit') {
    let text = current;
    for (const e of ti.edits ?? []) { if (text === null) return null; text = apply(text, e); }
    return text;
  }
  return null;
}

function checkManifestEdit(tool, ti, rel) {
  const abs = join(root, rel);
  const current = existsSync(abs) ? readFileSync(abs, 'utf8') : null;
  const next = resultingContent(tool, ti, current);
  const name = rel.split('/').pop().replace(/\.ya?ml$/, '');
  const editWillFailOnItsOwn = next === null;
  if (editWillFailOnItsOwn) return;
  let after;
  try { after = parseYaml(next, rel); } catch (e) { block(`interop manifest ${rel} would not parse (${e.message}); authority files must stay valid.`); }
  let before = null;
  try { before = current === null ? null : parseYaml(current, rel); } catch { before = null; }
  const staysGated = after?.developer_approval_required === true;
  if (staysGated) return;
  const changed = before === null || AUTHORITY_FIELDS.some((k) => JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null));
  if (!changed) return;
  if (resolveApproval(root, { kind: 'interop-permission', target: name }).valid) return;
  block(`${rel} would let "${name}" run without per-invocation approval, or change its authority (${AUTHORITY_FIELDS.join(', ')}). `
    + `It needs an interop-permission approval. ${APPROVE_IN_TERMINAL} Example: solo approve --kind interop-permission --target ${name} --scope "<what changes>"`);
}

function gateInteropInvocations(command) {
  for (const { name, doc } of manifests()) {
    const entry = typeof doc?.entrypoint === 'string' ? doc.entrypoint.trim() : '';
    if (!entry) continue;
    const invokes = new RegExp(`(^|[\\s;&|(\`'"/])${entry.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s;&|)\`'"])`);
    if (!invokes.test(command)) continue;
    const explicitlyUngated = doc?.developer_approval_required === false;
    if (explicitlyUngated) continue;
    const res = resolveApproval(root, { kind: 'interop-invocation', target: name });
    if (!res.valid) {
      block(`interop tool "${name}" requires a human approval for each invocation (approval status: ${res.status}). `
        + `${APPROVE_IN_TERMINAL} Example: solo approve --kind interop-invocation --target ${name} --scope "<this invocation>"`);
    }
    consumeApproval(root, res.approval, { command: command.slice(0, 500) });
  }
}

function gateTrackerWrites(command) {
  const tracker = readIssueTracker(root);
  if (!REMOTE_TRACKERS.includes(tracker.kind?.value) || tracker.filing?.value !== 'draft-only') return;
  if (!isTrackerWrite(command)) return;
  block(`${STATE_DIR}/issue-tracker.md sets "Filing: draft-only", so agents do not write to the ${tracker.kind.value} tracker. `
    + `Write the issue as a draft in ${STATE_DIR}/issue-drafts/<slug>.md and list it in your report; the human files it. `
    + 'Reading issues (list, view, solo sync-issues) is allowed.');
}

const snapshotFile = () => join(hookStateDir, `${String(input.tool_use_id ?? 'unknown').replace(/[^A-Za-z0-9_-]/g, '_')}.json`);
const readLedgerFiles = () => Object.fromEntries(PROTECTED_FILES.map((f) => {
  const abs = join(root, f);
  return [f, existsSync(abs) ? readFileSync(abs, 'utf8') : null];
}));

function discardAbandonedSnapshots() {
  const dayAgo = Date.now() - 24 * 3600 * 1000;
  for (const f of existsSync(hookStateDir) ? readdirSync(hookStateDir) : []) {
    const abs = join(hookStateDir, f);
    if ((statSync(abs, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) < dayAgo) rmSync(abs, { force: true });
  }
}

function snapshotLedger() {
  mkdirSync(hookStateDir, { recursive: true });
  discardAbandonedSnapshots();
  writeFileSync(snapshotFile(), JSON.stringify({ files: readLedgerFiles(), tips: refTips(root), started_at: new Date().toISOString() }));
}

function restore(file, content) {
  const abs = join(root, file);
  if (content === null) rmSync(abs, { force: true });
  else { mkdirSync(dirname(abs), { recursive: true }); writeFileSync(abs, content); }
}

const appended = (before, after) => after !== null && after.startsWith(before ?? '');
const newLines = (before, after) => after.slice((before ?? '').length).split('\n').filter(Boolean);
function acceptableChange(file, before, after) {
  if (file === APPROVAL_USES_FILE) return appended(before, after);
  if (APPEND_ONLY_FILES.includes(file)) return appended(before, after);
  if (HOOK_WRITTEN_FILES.includes(file)) {
    if (!appended(before, after)) return false;
    const mine = journal();
    return newLines(before, after).every((l) => mine.has(lineHash(l)));
  }
  return false;
}

function verifyLedgerUnchanged() {
  const file = snapshotFile();
  if (!existsSync(file)) block(`no ledger snapshot for this Bash command, so SoloFactory cannot confirm it left ${LEDGER_FILES.join(' and ')} unchanged. Run "solo validate" and report the gap to the human.`);
  const snapshot = JSON.parse(readFileSync(file, 'utf8'));
  const before = snapshot.files ?? snapshot;
  rmSync(file, { force: true });
  const after = readLedgerFiles();
  const reverted = [];
  for (const f of PROTECTED_FILES) {
    if (before[f] === after[f] || acceptableChange(f, before[f], after[f])) continue;
    restore(f, before[f]);
    reverted.push({ file: f, discarded: after[f] });
  }
  if (!reverted.length) return snapshot;
  const detail = reverted.map((r) => `${r.file}${r.discarded === null ? ' (deleted)' : `:\n${r.discarded.slice(-2000)}`}`).join('\n');
  block(`a protected SoloFactory record (${reverted.map((r) => r.file).join(', ')}) changed while your Bash command ran, so SoloFactory restored it to its state before the command. `
    + 'Only the human grants approvals (solo approve); only the SoloFactory hook records approval uses, answers, predictions, delegated decisions, the agent tree and agent commits; packets are append-only. '
    + 'If the human recorded an approval at that moment, or a git operation such as checkout or pull changed the ledger, '
    + `tell the human; they must redo that change themselves. Discarded content:\n${detail}`);
}

const SOLO_COMMAND = String.raw`(?:solo|solo-check|\S*solo-check\.mjs|node\s+\S*solo-check\.mjs)`;
const PREDICT_COMMAND = new RegExp(String.raw`^\s*${SOLO_COMMAND}\s+decision\s+predict\s+(D-\d{4,})(?:\s+--json)?\s*$`);
const MENTIONS_PREDICT = new RegExp(String.raw`${SOLO_COMMAND}\s+decision\s+predict\b`);
const DECIDE_COMMAND = new RegExp(String.raw`(?:^|[\s;&|(])${SOLO_COMMAND}\s+decision\s+decide\s+(D-\d{4,})\b`);

function gateSpawn(ti) {
  const d = spawnDecision({ callerId: agentId, callerType: agentType, requestedType: ti.subagent_type });
  if (!d.allowed) block(`only managers start agents in a SoloFactory organization: ${d.reason}.`);
  hookAppend(root, SWARM_FILE, { event: 'spawn-requested', parent_id: agentId, parent_type: agentId ? agentType : 'main-session', child_type: baseAgentType(ti.subagent_type || 'general-purpose') });
}

function gateSkill(ti) {
  const d = skillDecision({ callerId: agentId, callerType: agentType, skill: ti.skill ?? ti.command });
  if (!d.allowed) block(`${d.reason}.`);
}

function gatePresentation(ti) {
  for (const q of ti.questions ?? []) {
    if (!/^D-\d{4,}$/.test(q.header ?? '')) continue;
    if (agentId) block(`${q.header}: only the main session presents decisions to the human; end your turn with the decision ID instead.`);
    const packet = latestPacket(root, q.header);
    if (!packet) block(`${q.header} has no opened packet; run "solo-check decision open ${q.header}" first, then "solo decision predict ${q.header}".`);
    const problems = presentationProblems(packet, q, readDecision(root, q.header)?.hash ?? null);
    if (problems.length) block(`${q.header} must be presented exactly as its neutral packet: ${problems.join('; ')}.`);
    const undispatched = configuredSlots(root).filter((slot) => !slotAttempts(root, slot, packet.payload_hash).attempts.length);
    if (undispatched.length) block(`${q.header}: the ${undispatched.join(' and ')} predictor(s) must record a prediction, or their failure, before the human sees the decision. Run "solo decision predict ${q.header}" on its own first.`);
  }
}

function gateSealedRead(ti) {
  const p = ti.file_path ?? ti.path ?? '';
  if (typeof p !== 'string' || !p) return;
  const target = resolvedTarget(p).abs;
  const searchesSealedFolder = input.tool_name !== 'Read' && sameFile(target, join(root, CEO_DIR));
  if (PREDICTION_FILES.some((f) => sameFile(target, join(root, f))) || searchesSealedFolder) {
    block('predictions are sealed until the human answers; "solo-check decision history" shows resolved ones, "solo-check calibration" the results.');
  }
}

async function gatePredict(command) {
  const predict = command.match(PREDICT_COMMAND);
  if (!predict) {
    if (MENTIONS_PREDICT.test(command)) block('run "solo decision predict <ID>" as a command of its own, with nothing before or after it.');
    return;
  }
  if (agentId) block('only the CEO, in the main session, dispatches predictions.');
  try { await dispatchPredictions(root, predict[1], { write: hookAppend }); } catch (e) {
    if (e instanceof ContextError) block(e.message);
    throw e;
  }
}

async function gateCeoCommands(command) {
  await gatePredict(command);
  const decide = command.match(DECIDE_COMMAND);
  if (!decide) return;
  if (agentId) block('only the CEO, in the main session, exercises delegated authority.');
  const r = exerciseDelegation(root, decide[1], { write: hookAppend });
  if (r.decided) return;
  if (r.audit) block(`${decide[1]} was drawn for a blind audit of delegated decisions: present it to the human as its neutral packet, exactly as if no delegation existed.`);
  block(`${decide[1]} cannot be decided under delegation: ${r.eligibility.reasons.join('; ')}. Present it to the human.`);
}

async function preToolUse() {
  const tool = input.tool_name;
  const ti = input.tool_input ?? {};
  try {
    if (tool === 'Agent' || tool === 'Task') { gateSpawn(ti); return; }
    if (tool === 'Skill') { gateSkill(ti); return; }
    if (tool === 'AskUserQuestion') { gatePresentation(ti); return; }
    if (['Read', 'Grep', 'Glob'].includes(tool)) { gateSealedRead(ti); return; }
    if (tool === 'Bash') {
      await gateCeoCommands(String(ti.command ?? ''));
      gateTrackerWrites(String(ti.command ?? ''));
      gateInteropInvocations(String(ti.command ?? ''));
      snapshotLedger();
      return;
    }
    const p = ti.file_path ?? ti.notebook_path;
    if (typeof p !== 'string') return;
    const rel = projectRelative(p);
    const worktreeLedger = rel !== null && LEDGER_FILES.some((f) => rel.toLowerCase().startsWith(`${WORKTREES_DIR}/`) && rel.toLowerCase().endsWith(`/${f}`));
    if (writesProtectedFile(p) || worktreeLedger) block(`${p} is part of the human approval ledger or the SoloFactory hook's state; agents cannot write it. Read it, or run "solo approval-status" or "solo approvals". ${APPROVE_IN_TERMINAL}`);
    const mirrorFile = rel !== null && rel.startsWith(`${STATE_DIR}/issues/`) && MIRROR_FILE_RE.test(rel.split('/').pop());
    if (mirrorFile) block(`${rel} mirrors a GitHub issue and is overwritten by "solo sync-issues". Change the issue on GitHub (comment, label, edit or close it there, within the Filing policy), then run "solo sync-issues".`);
    if (rel !== null && /^\.agent-dev\/interop\/[^/]+\.ya?ml$/i.test(rel) && ['Write', 'Edit', 'MultiEdit'].includes(tool)) checkManifestEdit(tool, ti, rel);
  } catch (e) {
    block(`hook error while checking ${tool}: ${e.message}`);
  }
}

function refreshIssueMirror(command) {
  if (input.hook_event_name === 'PostToolUseFailure' || !isTrackerWrite(command)) return;
  if (readIssueTracker(root).kind?.value !== 'github') return;
  try { syncGitHubIssues(root); } catch (e) {
    block(`the GitHub write went through, but SoloFactory could not refresh the issue mirror (${e.message}). Run "solo sync-issues" before relying on ${STATE_DIR}/issues/.`);
  }
}

function postToolUse() {
  if (input.tool_name === 'AskUserQuestion') {
    try { captureOutcomes(root, input.tool_input, input.tool_response, { session_id: input.session_id ?? null }, hookAppend); } catch (e) { block(`hook error while recording the human's answer: ${e.message}`); }
    return;
  }
  if (input.tool_name !== 'Bash') return;
  let snapshot;
  try { snapshot = verifyLedgerUnchanged(); } catch (e) { block(`hook error while checking the approval ledger after a Bash command: ${e.message}`); }
  const command = String(input.tool_input?.command ?? '');
  try {
    stampPredictions(root, hookAppend);
    if (snapshot?.tips && /\bgit\b|\boperation\s+commit\b/.test(command)) {
      recordAgentCommits(root, snapshot.tips, { startedAt: snapshot.started_at, session_id: input.session_id ?? null, agent_id: agentId, agent_type: agentType || null, command, write: hookAppend });
    }
  } catch (e) { block(`hook error while recording predictions or agent commits: ${e.message}`); }
  refreshIssueMirror(command);
}

function subagentStart() {
  try { recordAgentStart(root, { agentId: input.agent_id, agentType: input.agent_type, write: hookAppend }); } catch { }
}

const ROUTING = 'SoloFactory project. Unless the human invoked a specific skill, handle this message through the `ceo` skill: '
  + 'it routes intent, questions, defects and changes to the right manager. Answers to decision packets are recorded by the runtime.';

function userPromptSubmit() {
  const prompt = String(input.prompt ?? '').trimStart();
  if (prompt.startsWith('/')) allow();
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: ROUTING } }));
  process.exit(0);
}

const STOP_REPORT_HELP = 'End your final message with one line: SOLO-REPORT: done | blocked | failed — <one sentence>, then the evidence paths.';

function recordStop(report) {
  try { hookAppend(root, SWARM_FILE, { event: 'stopped', agent_id: input.agent_id ?? null, agent_type: input.agent_type ?? null, report }); } catch { }
}

function subagentStop() {
  const message = String(input.last_assistant_message ?? '');
  const reported = message.match(WORKER_REPORT_RE);
  if (!existsSync(join(root, OPERATION_LOG))) { recordStop(reported ? reported[1].toLowerCase() : null); allow(); }
  const assignment = operationState(root).byAgent(input.agent_id);
  if (!assignment) { recordStop(reported ? reported[1].toLowerCase() : null); allow(); }
  const report = reported;
  if (!input.stop_hook_active) {
    if (!report) block(`you are ${assignment.id} in a SoloFactory operation. ${STOP_REPORT_HELP}`);
    if (report[1].toLowerCase() === 'done' && BUILD_ROLES.includes(assignment.role)) {
      const problems = completionProblems(root, assignment);
      if (problems.length) {
        block(`you reported done, but your worktree says otherwise: ${problems.join('; ')}. Finish the work, or report blocked or failed with the reason. ${STOP_REPORT_HELP}`);
      }
    }
  }
  appendOperationEvent(root, {
    event: 'worker-stopped', assignment: assignment.id, agent_id: input.agent_id ?? null,
    report: report ? report[1].toLowerCase() : null, summary: report ? report[2].trim().slice(0, 500) : message.slice(-500),
    transcript: input.agent_transcript_path ?? null,
  });
  recordStop(report ? report[1].toLowerCase() : null);
  allow();
}

function stop() {
  if (input.stop_hook_active) allow();
  const { errors } = validateAll(root);
  if (!errors.length) allow();
  const shown = errors.slice(0, 15).map((i) => `- ${i.file}${i.line ? `:${i.line}` : ''}: ${i.message}`).join('\n');
  block(`SoloFactory records failed validation (${errors.length} error(s)). Fix them, or report them to the human as blocked; do not report this work as complete or verified while they stand.\n${shown}`);
}

if (mode === 'pre-tool-use') await preToolUse();
else if (mode === 'post-tool-use') postToolUse();
else if (mode === 'stop') stop();
else if (mode === 'subagent-stop') { try { subagentStop(); } catch (e) { block(`hook error while checking a worker's stop: ${e.message}`); } }
else if (mode === 'subagent-start') subagentStart();
else if (mode === 'user-prompt-submit') userPromptSubmit();
allow();
