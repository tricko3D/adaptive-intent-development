#!/usr/bin/env node
import { OPERATION_WORKTREE_COMMANDS, OUTSIDE_SANDBOX_HELP } from '../runtime/claude-settings.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  APPEND_ONLY_FILES, APPROVAL_USES_FILE, CEO_DIR, HOST_FILE, HOST_LOCK, HOST_NEXT, INTEROP_DIR, HOOK_WRITTEN_FILES, LEDGER_FILES, MIRROR_FILE_RE, PREDICTION_FILES, REMOTE_TRACKERS, STATE_DIR,
  SWARM_FILE, WORKTREES_DIR, consumeApproval, isSoloProject, isTrackerWrite, readMission, parseYaml,
  readIssueTracker, resolveApproval, syncGitHubIssues, ContextError, ledgerRoot, stateFile, statePath,
} from '../runtime/solo-lib.mjs';
import {
  appendLog, captureAnswer, delegation, exerciseDelegation, readyPresentation, recordAgentCommits,
  recordAgentStart, refTips, skillDecision, spawnDecision, stampPredictions,
} from '../runtime/solo-ceo.mjs';
import { requireHost } from '../runtime/solo-handover.mjs';
import { validationMessage, workerStop } from '../runtime/solo-policy.mjs';
import { claude } from './claude.mjs';
import { dispatchPredictions } from '../runtime/solo-predict.mjs';

const block = (msg) => { process.stderr.write(`SoloFactory: ${msg}\n`); process.exit(2); };
const allow = () => process.exit(0);

function readStdin() {
  try { return JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

const input = readStdin();
const mode = process.argv[2];
const root = ledgerRoot(resolve(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd()));

const snapshotsRoot = join(process.env.CLAUDE_PLUGIN_DATA || join(tmpdir(), 'solo-hook'), 'ledger-snapshots');
const hookStateDir = join(snapshotsRoot, createHash('sha256').update(root).digest('hex').slice(0, 16));
const AUTHORITY_FIELDS = ['developer_approval_required', 'permission_level', 'entrypoint', 'side_effects'];
const APPROVE_IN_TERMINAL = 'Ask the human to record it in their own terminal with "solo approve" (or "solo-check approve").';

const PROTECTED_FILES = [...LEDGER_FILES, HOST_FILE, HOST_LOCK, HOST_NEXT, ...HOOK_WRITTEN_FILES, ...APPEND_ONLY_FILES];
const event = claude.normalize(input);
const { agent: agentId, role: agentType, action: { kind: action } } = event;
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
  const dir = join(root, INTEROP_DIR);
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
  const wasGated = before !== null && before?.developer_approval_required !== false;
  const releasesOldEntrypoint = wasGated && typeof before?.entrypoint === 'string' && before.entrypoint.trim() !== '' && before.entrypoint !== after?.entrypoint;
  const staysGated = after?.developer_approval_required === true && !releasesOldEntrypoint;
  if (staysGated) return;
  const changed = before === null || AUTHORITY_FIELDS.some((k) => JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null));
  if (!changed) return;
  if (resolveApproval(root, { kind: 'interop-permission', target: name }).valid) return;
  block(`${rel} would let "${name}" run without per-invocation approval, or change its authority (${AUTHORITY_FIELDS.join(', ')}). `
    + `It needs an interop-permission approval. ${APPROVE_IN_TERMINAL} Example: solo approve --kind interop-permission --target ${name} --scope "<what changes>"`);
}

function gateInteropInvocations(command) {
  const approved = [];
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
    approved.push(res.approval);
  }
  for (const approval of approved) consumeApproval(root, approval, { command: command.slice(0, 500) });
}

function gateTrackerWrites(command) {
  const tracker = readIssueTracker(root);
  if (!REMOTE_TRACKERS.includes(tracker.kind?.value) || tracker.filing?.value !== 'draft-only') return;
  if (!isTrackerWrite(command)) return;
  block(`${STATE_DIR}/issue-tracker.md sets "Filing: draft-only", so agents do not write to the ${tracker.kind.value} tracker. `
    + `Write the issue as a draft in ${STATE_DIR}/issue-drafts/<slug>.md and list it in your report; the human files it. `
    + 'Reading issues (list, view, solo sync-issues) is allowed.');
}

const withoutHeredocBodies = (command) => command.replace(/<<-?[ \t]*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n[ \t]*\2(?=\s|$|\))/g, '');
const withoutQuotedText = (command) => command.replace(/'[^']*'|"(?:\\[\s\S]|[^"\\])*"/g, (quoted) => (
  quoted.startsWith('"') && /(?<!\\)(?:\$\(|`)/.test(quoted) ? '"$()"' : '""'));
const WORKTREE_COMMAND = OPERATION_WORKTREE_COMMANDS.map((c) => c.replace(/ /g, '[ \\t]+')).join('|');
const RUNS_WORKTREE_COMMAND = new RegExp(`(?:^|[;&|(\\n])\\s*(?:\\w+=\\S*\\s+)*(?:${WORKTREE_COMMAND})\\b`);
const LEAVES_SANDBOX = new RegExp(`^(?:${WORKTREE_COMMAND})\\b[^;&|()\`\\n]*$`);

function gateWorktreeCommands(command) {
  const shell = withoutQuotedText(withoutHeredocBodies(command)).replace(/\\\n/g, ' ').replace(/\d?>&\d/g, '').trim();
  if (!RUNS_WORKTREE_COMMAND.test(shell) || /\s--help\b/.test(shell) || LEAVES_SANDBOX.test(shell)) return;
  block(`nothing ran. ${OUTSIDE_SANDBOX_HELP}`);
}

const snapshotFile = () => join(hookStateDir, `${String(input.tool_use_id ?? 'unknown').replace(/[^A-Za-z0-9_-]/g, '_')}.json`);
const pendingSnapshot = mode === 'post-tool-use' && action === 'command' && existsSync(snapshotFile());
if (!pendingSnapshot) {
  if (!isSoloProject(root) && !(mode === 'user-prompt-submit' && /^\/solo:setup(?:\s|$)/.test(String(input.prompt).trimStart()))) allow();
  try { requireHost(root, claude.id, { legacy: true }); } catch (e) { block(e.message); }
}
const readLedgerFiles = () => Object.fromEntries(PROTECTED_FILES.map((f) => {
  try {
    const abs = stateFile(root, f);
    return [f, existsSync(abs) ? readFileSync(abs, 'utf8') : null];
  } catch {
    return [f, { unsafe: true }];
  }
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
  const files = readLedgerFiles();
  if (Object.values(files).some((value) => value?.unsafe)) block('A protected record is not a regular file. Reconcile it before running a command.');
  writeFileSync(snapshotFile(), JSON.stringify({ files, tips: refTips(root), started_at: new Date().toISOString() }));
}

function restore(file, content) {
  const abs = statePath(root, file);
  if (content === null) rmSync(abs, { force: true });
  else {
    mkdirSync(dirname(abs), { recursive: true });
    const temporary = `${abs}.${randomUUID()}`;
    writeFileSync(temporary, content, { flag: 'wx', mode: 0o600 });
    renameSync(temporary, abs);
  }
}

const appended = (before, after) => after !== null && after.startsWith(before ?? '');
const newLines = (before, after) => after.slice((before ?? '').length).split('\n').filter(Boolean);
function acceptableChange(file, before, after) {
  if (after?.unsafe) return false;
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
  const after = readLedgerFiles();
  const reverted = [];
  const failed = [];
  for (const f of PROTECTED_FILES) {
    if (!Object.hasOwn(before, f)) continue;
    if (before[f] === after[f] || acceptableChange(f, before[f], after[f])) continue;
    try {
      restore(f, before[f]);
      reverted.push({ file: f, discarded: after[f] });
    } catch { failed.push(f); }
  }
  if (failed.length) block(`Could not safely restore ${failed.join(', ')}. Stop and have the human reconcile the retained snapshot at ${file}.`);
  rmSync(file, { force: true });
  if (!reverted.length) return snapshot;
  const detail = reverted.map(({ file, discarded }) => {
    if (PREDICTION_FILES.includes(file) || discarded?.unsafe) return file + ' (redacted)';
    return file + (discarded === null ? ' (deleted)' : ':\n' + discarded.slice(-2000));
  }).join('\n');
  block(`a protected SoloFactory record (${reverted.map((r) => r.file).join(', ')}) changed while your Bash command ran, so SoloFactory restored it to its state before the command. `
    + 'Only the human grants approvals (solo approve); only the SoloFactory hook records approval uses, answers, predictions, delegated decisions, the agent tree and agent commits; packets are append-only. '
    + 'If the human recorded an approval at that moment, or a git operation such as checkout or pull changed the ledger, '
    + `tell the human; they must redo that change themselves. Discarded content:\n${detail}`);
}

const SOLO_COMMAND = String.raw`(?:solo|solo-check|\S*solo-check\.mjs|node\s+\S*solo-check\.mjs)`;
const PREDICT_COMMAND = new RegExp(String.raw`^\s*${SOLO_COMMAND}\s+decision\s+predict\s+(D-\d{4,})(?:\s+--json)?\s*$`);
const MENTIONS_PREDICT = new RegExp(String.raw`${SOLO_COMMAND}\s+decision\s+predict\b`);
const DECIDE_COMMAND = new RegExp(String.raw`(?:^|[\s;&|(])${SOLO_COMMAND}\s+decision\s+decide\s+(D-\d{4,})\b`);

function gateSpawn(child) {
  const d = agentId && agentType === 'tech-lead'
    ? delegation({ role: agentType, child, dispatch: readMission(root).envelope.dispatch })
    : spawnDecision({ callerId: agentId, callerType: agentType, requestedType: child });
  if (!d.allowed) block(`only managers start agents in a SoloFactory organization: ${d.reason}.`);
  hookAppend(root, SWARM_FILE, { event: 'spawn-requested', parent_id: agentId, parent_type: agentId ? agentType : 'main-session', child_type: child });
}

function gateSkill(skill) {
  const d = skillDecision({ callerId: agentId, callerType: agentType, skill });
  if (!d.allowed) block(`${d.reason}.`);
}

function gatePresentation(ti) {
  const questions = ti.questions ?? [];
  const views = [];
  for (const q of questions) {
    if (!/^D-\d{4,}$/.test(q.header ?? '')) continue;
    if (agentId) block(`${q.header}: only the main session presents decisions to the human; end your turn with the decision ID instead.`);
    if (questions.filter((other) => other.question === q.question).length !== 1) block('Present identical questions in separate calls so each answer has one decision ID.');
    views.push(readyPresentation(root, q.header, {
      decision: q.header, question: q.question, multiple: q.multiSelect,
      options: (q.options ?? []).map(({ label, description }) => ({ label, summary: description ?? '' })),
    }));
  }
  return views;
}

function answerFile() {
  const key = JSON.stringify([input.session_id, input.tool_use_id ?? input.tool_input?.questions]);
  return join(hookStateDir, `question-${lineHash(key)}.json`);
}

function present(ti) {
  const views = gatePresentation(ti);
  if (!views.length) return;
  if (ti.answers && Object.keys(ti.answers).length) block('Present the packet without prefilled answers.');
  mkdirSync(hookStateDir, { recursive: true });
  writeFileSync(answerFile(), JSON.stringify(views));
}

function capture(ti, response) {
  const views = gatePresentation(ti);
  if (!views.length) return;
  const file = answerFile();
  if (!existsSync(file) || JSON.stringify(views) !== readFileSync(file, 'utf8')) block('Missing or stale decision presentation. Present the current packet again.');
  rmSync(file);
  const answers = { ...ti.answers, ...response?.answers };
  for (const view of views) {
    if (!Object.hasOwn(answers, view.question)) continue;
    captureAnswer(root, view, answers[view.question], { source: 'ask-user-question', session_id: input.session_id, host: claude.id }, hookAppend);
  }
}

function gateSealedRead(ti) {
  const p = ti.file_path ?? ti.path ?? '';
  if (typeof p !== 'string' || !p) return;
  const { abs, real } = resolvedTarget(p);
  const identity = fileIdentity(abs);
  const matches = (file) => sameFile(abs, file) || sameFile(real, realOrNull(file) ?? file) || (identity !== null && identity === fileIdentity(file));
  const searchesSealedFolder = input.tool_name !== 'Read' && matches(join(root, CEO_DIR));
  if (PREDICTION_FILES.some((f) => matches(join(root, f))) || searchesSealedFolder) {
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
  try { await dispatchPredictions(root, predict[1], { write: hookAppend, adapter: claude }); } catch (e) {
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
    if (action === 'spawn') { gateSpawn(event.action.children[0]); return; }
    if (action === 'skill') { gateSkill(event.action.skill); return; }
    if (action === 'question') { present(ti); return; }
    if (action === 'read') { gateSealedRead(ti); return; }
    if (action === 'command') {
      if (/\bsolo\s+host\s+(?!status\b|check\b|capabilities\b)/.test(ti.command)) block('Host administration and terminal answers belong to the human.');
      await gateCeoCommands(String(ti.command ?? ''));
      gateTrackerWrites(String(ti.command ?? ''));
      gateInteropInvocations(String(ti.command ?? ''));
      gateWorktreeCommands(String(ti.command ?? ''));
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
  if (event.failed || !isTrackerWrite(command)) return;
  if (readIssueTracker(root).kind?.value !== 'github') return;
  try { syncGitHubIssues(root); } catch (e) {
    block(`the GitHub write went through, but SoloFactory could not refresh the issue mirror (${e.message}). Run "solo sync-issues" before relying on ${STATE_DIR}/issues/.`);
  }
}

function postToolUse() {
  if (action === 'question') {
    try { capture(input.tool_input, input.tool_response); } catch (e) { block(`hook error while recording the human's answer: ${e.message}`); }
    return;
  }
  if (action !== 'command') return;
  let snapshot;
  try { snapshot = verifyLedgerUnchanged(); } catch (e) { block(`hook error while checking the approval ledger after a Bash command: ${e.message}`); }
  const command = String(event.action.command ?? '');
  try {
    stampPredictions(root, hookAppend);
    if (snapshot?.tips && /\bgit\b|\boperation\s+commit\b/.test(command)) {
      recordAgentCommits(root, snapshot.tips, {
        startedAt: snapshot.started_at, session_id: input.session_id ?? null, agent_id: agentId, agent_type: agentType || null, command, write: hookAppend,
        execution: { host: claude.id, adapter: claude.version, model: input.model ?? null, provider: null },
      });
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
  if (prompt.startsWith('/') && !prompt.startsWith('/solo:')) allow();
  const guide = join(import.meta.dirname, 'claude-guide.md');
  const additionalContext = `${prompt.startsWith('/') ? '' : ROUTING + ' '}Use the SoloFactory plugin adapter instructions at ${guide}. Native hooks track role agents.`;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } }));
  process.exit(0);
}

function subagentStop() {
  const result = workerStop(root, { ...event, id: agentId });
  if (result.block) block(result.block);
  try { hookAppend(root, SWARM_FILE, { event: 'stopped', agent_id: agentId, agent_type: input.agent_type ?? null, report: result.outcome }); } catch { }
}

function stop() {
  if (input.stop_hook_active) allow();
  const problem = validationMessage(root);
  if (problem) block(problem);
}

if (mode === 'pre-tool-use') await preToolUse();
else if (mode === 'post-tool-use') postToolUse();
else if (mode === 'stop') stop();
else if (mode === 'subagent-stop') { try { subagentStop(); } catch (e) { block(`hook error while checking a worker's stop: ${e.message}`); } }
else if (mode === 'subagent-start') subagentStart();
else if (mode === 'user-prompt-submit') userPromptSubmit();
allow();
