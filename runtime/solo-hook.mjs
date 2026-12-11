#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  APPROVAL_USES_FILE, BUILD_ROLES, LEDGER_FILES, MIRROR_FILE_RE, OPERATION_LOG, REMOTE_TRACKERS, STATE_DIR, WORKER_REPORT_RE, WORKTREES_DIR,
  appendOperationEvent, completionProblems, consumeApproval, isAidProject, isTrackerWrite, operationState, parseYaml, readIssueTracker, resolveApproval,
  syncGitHubIssues, validateProject,
} from './solo-lib.mjs';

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
  const protectedFiles = LEDGER_FILES.map((f) => join(root, f));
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
const readLedgerFiles = () => Object.fromEntries(LEDGER_FILES.map((f) => {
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
  writeFileSync(snapshotFile(), JSON.stringify(readLedgerFiles()));
}

function restore(file, content) {
  const abs = join(root, file);
  if (content === null) rmSync(abs, { force: true });
  else { mkdirSync(dirname(abs), { recursive: true }); writeFileSync(abs, content); }
}

const onlyConsumesApprovals = (file, before, after) => file === APPROVAL_USES_FILE && after !== null && after.startsWith(before ?? '');

function verifyLedgerUnchanged() {
  const file = snapshotFile();
  if (!existsSync(file)) block(`no ledger snapshot for this Bash command, so SoloFactory cannot confirm it left ${LEDGER_FILES.join(' and ')} unchanged. Run "solo validate" and report the gap to the human.`);
  const before = JSON.parse(readFileSync(file, 'utf8'));
  rmSync(file, { force: true });
  const after = readLedgerFiles();
  const reverted = [];
  for (const f of LEDGER_FILES) {
    if (before[f] === after[f] || onlyConsumesApprovals(f, before[f], after[f])) continue;
    restore(f, before[f]);
    reverted.push({ file: f, discarded: after[f] });
  }
  if (!reverted.length) return;
  const detail = reverted.map((r) => `${r.file}${r.discarded === null ? ' (deleted)' : `:\n${r.discarded.slice(-2000)}`}`).join('\n');
  block(`the approval ledger changed while your Bash command ran, so SoloFactory restored it to its state before the command. `
    + 'Only the human grants approvals (solo approve), and only the SoloFactory hook records their use. '
    + 'If the human recorded an approval at that moment, or a git operation such as checkout or pull changed the ledger, '
    + `tell the human; they must redo that change themselves. Discarded content:\n${detail}`);
}

function preToolUse() {
  const tool = input.tool_name;
  const ti = input.tool_input ?? {};
  try {
    if (tool === 'Bash') {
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
  if (input.tool_name !== 'Bash') return;
  try { verifyLedgerUnchanged(); } catch (e) { block(`hook error while checking the approval ledger after a Bash command: ${e.message}`); }
  refreshIssueMirror(String(input.tool_input?.command ?? ''));
}

const STOP_REPORT_HELP = 'End your final message with one line: SOLO-REPORT: done | blocked | failed — <one sentence>, then the evidence paths.';

function subagentStop() {
  if (!existsSync(join(root, OPERATION_LOG))) allow();
  const assignment = operationState(root).byAgent(input.agent_id);
  if (!assignment) allow();
  const message = String(input.last_assistant_message ?? '');
  const report = message.match(WORKER_REPORT_RE);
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
  allow();
}

function stop() {
  if (input.stop_hook_active) allow();
  const { errors } = validateProject(root);
  if (!errors.length) allow();
  const shown = errors.slice(0, 15).map((i) => `- ${i.file}${i.line ? `:${i.line}` : ''}: ${i.message}`).join('\n');
  block(`SoloFactory records failed validation (${errors.length} error(s)). Fix them, or report them to the human as blocked; do not report this work as complete or verified while they stand.\n${shown}`);
}

if (mode === 'pre-tool-use') preToolUse();
else if (mode === 'post-tool-use') postToolUse();
else if (mode === 'stop') stop();
else if (mode === 'subagent-stop') { try { subagentStop(); } catch (e) { block(`hook error while checking a worker's stop: ${e.message}`); } }
allow();
