import { lstatSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { AGENT_COMMITS_FILE, ContextError, assertProjectWorktree, commitWork, git, operationState } from './solo-lib.mjs';
import { appendLog, canonicalJson, swarmState } from './solo-ceo.mjs';
import { withHostLock } from './solo-handover.mjs';
import { authorize } from './solo-policy.mjs';

const paths = (wt, args) => git(wt, [...args, '-z']).split('\0').filter(Boolean);

function treeEntry(wt, revision, file) {
  const entry = git(wt, ['--literal-pathspecs', 'ls-tree', '-z', revision, '--', file]);
  if (!entry) return null;
  const [mode, kind, blob] = entry.split('\t')[0].split(' ');
  if (kind !== 'blob' || !['100644', '100755'].includes(mode)) throw new ContextError(`Unsupported Git entry: ${file}`);
  return { blob, mode };
}

function worktreeEntry(wt, file) {
  const info = lstatSync(join(wt, file), { throwIfNoEntry: false });
  if (!info) return null;
  if (!info.isFile() || info.nlink !== 1) throw new ContextError(`Unsafe working file: ${file}`);
  return { blob: git(wt, ['hash-object', '--no-filters', '--', file]).trim(), mode: info.mode & 0o111 ? '100755' : '100644' };
}

function verifyContent(entry, edit, file) {
  if ((entry?.blob ?? null) !== edit.blob || (entry && entry.mode !== edit.mode)) throw new ContextError(`Unobserved content or file mode in ${file}`);
}

function observedExecution(e) {
  const { host, adapter, model, provider, effort, inference, launch_id } = e.execution ?? {};
  return { host, adapter, model, provider, effort, inference, launch_id };
}

function changesBySession(events, head, session) {
  const pending = new Map(), changed = new Map();
  for (const e of events) {
    if (e.agent_id !== session.id || e.assignment !== session.assignment || e.head !== head) continue;
    if (e.event === 'edit-started') { pending.set(e.call, e); continue; }
    const before = pending.get(e.call);
    if (!before) throw new ContextError('Incomplete edit history for this revision');
    pending.delete(e.call);
    if (e.failed) continue;
    if (canonicalJson(observedExecution(before)) !== canonicalJson(observedExecution(e))) {
      throw new ContextError('Execution changed during an edit');
    }
    for (const [index, file] of e.files.entries()) {
      const prior = before.files[index];
      const last = changed.get(file.name);
      if (file.name !== prior?.name || (last && last.blob !== prior.blob)) throw new ContextError('Unobserved change between native edits');
      if (file.blob === prior.blob) continue;
      changed.set(file.name, {
        original: last ? last.original : prior.blob, blob: file.blob,
        calls: [...(last?.calls ?? []), e.call], executions: [...(last?.executions ?? []), observedExecution(before)],
      });
    }
  }
  if (pending.size) throw new ContextError('A file edit has no matching completion event');
  return changed;
}

export function commitSession(root, assignment, message) {
  return withHostLock(root, (state) => {
    const session = state.sessions.find((s) => s.assignment === assignment);
    const swarm = swarmState(root);
    const agent = session && swarm.byId(session.id);
    const a = agent && operationState(root).byAgent(agent.agent_id);
    if (swarm.errors.length || !agent || agent.stopped_at || agent.host !== state.host || agent.parent_type !== 'human' ||
      agent.agent_type !== 'tech-lead' || session.role !== agent.agent_type || a?.id !== assignment || !a.worktree) {
      throw new ContextError('A live, human-bound build assignment is required');
    }
    const wt = join(root, a.worktree);
    assertProjectWorktree(root, wt);
    const head = git(wt, ['rev-parse', 'HEAD']).trim();
    const changes = changesBySession(swarm.edits, head, session);
    if (paths(wt, ['diff', '--cached', '--name-only']).length) throw new ContextError('Preserve staged changes separately before attributing agent work');
    const files = [...new Set([...paths(wt, ['diff', '--name-only', '--no-renames', 'HEAD']), ...paths(wt, ['ls-files', '--others', '--exclude-standard'])])];
    if (!files.length) throw new ContextError('No product changes to attribute');
    authorize(root, { session, cwd: wt, action: { kind: 'edit', paths: files } });
    for (const file of files) {
      const edit = changes.get(file);
      const original = treeEntry(wt, head, file);
      if (!edit || (original?.blob ?? null) !== edit.original) throw new ContextError(`Unobserved changes to ${file}`);
      edit.mode = original?.mode ?? '100644';
      verifyContent(worktreeEntry(wt, file), edit, file);
    }
    const result = commitWork(root, {
      item: a.item, message, paths: files.map((name) => ':(literal)' + name),
      checkStaged(directory, staged) {
        if (directory !== wt || git(wt, ['rev-parse', 'HEAD']).trim() !== head || staged.length !== files.length) throw new ContextError('Unexpected staged changes');
        const tree = git(wt, ['write-tree']).trim();
        for (const file of staged) {
          if (!files.includes(file)) throw new ContextError(`Unexpected staged file: ${file}`);
          verifyContent(treeEntry(wt, tree, file), changes.get(file), file);
        }
      },
    });
    for (const file of files) verifyContent(treeEntry(wt, result.commit, file), changes.get(file), file);
    const executions = [...new Set(files.flatMap((f) => changes.get(f).executions.map(canonicalJson)))].map((s) => JSON.parse(s));
    const execution = { host: state.host, adapter: agent.adapter, ...(executions.length === 1 ? executions[0] : { mixed: true, executions }),
      ...(agent.launch_id ? { launch_id: agent.launch_id, requested: agent.requested, profile_hash: agent.profile_hash } : {}) };
    appendLog(root, AGENT_COMMITS_FILE, {
      sha: result.commit, assignment, session_id: session.id, agent_id: session.id, agent_type: agent.agent_type,
      source: 'observed-edits', operator: userInfo().username, execution,
      calls: [...new Set(files.flatMap((f) => changes.get(f).calls))],
    });
    return result;
  });
}
