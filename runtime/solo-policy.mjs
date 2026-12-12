import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  BUILD_ROLES, ContextError, SWARM_FILE, WORKER_REPORT_RE, WORKTREES_DIR, appendOperationEvent, assertProjectWorktree, completionProblems,
  backlogReport, git, globToRegExp, operationState, operationStatus, readBacklog, readMission, renderBrief,
} from './solo-lib.mjs';
import { appendLog, lifecycleReport, skillDecision, spawnDecision, swarmState, validateAll } from './solo-ceo.mjs';
import { checkExecution, identity, requireHost } from './solo-handover.mjs';

export const validationMessage = (root) => {
  const { errors } = validateAll(root);
  if (!errors.length) return null;
  const shown = errors.slice(0, 15).map((i) => `- ${i.file}${i.line ? `:${i.line}` : ''}: ${i.message}`).join('\n');
  return `SoloFactory records failed validation (${errors.length} error(s)). Fix them, or report them to the human as blocked; do not report this work as complete or verified while they stand.\n${shown}`;
};

const REPORT_HELP = 'End your final message with one line: SOLO-REPORT: done | blocked | failed — <one sentence>, then the evidence paths.';

export function workerStop(root, { id, message = '', transcript = null, retry = false }) {
  const report = String(message).match(WORKER_REPORT_RE);
  const outcome = report?.[1].toLowerCase() ?? null;
  const assignment = operationState(root).byAgent(id);
  if (!assignment) return { outcome };
  if (!retry) {
    if (!report) return { block: `you are ${assignment.id} in a SoloFactory operation. ${REPORT_HELP}` };
    if (outcome === 'done' && BUILD_ROLES.includes(assignment.role)) {
      const problems = completionProblems(root, assignment);
      if (problems.length) return { block: `you reported done, but your worktree says otherwise: ${problems.join('; ')}. Finish the work, or report blocked or failed with the reason. ${REPORT_HELP}` };
    }
  }
  appendOperationEvent(root, {
    event: 'worker-stopped', assignment: assignment.id, agent_id: id, report: outcome,
    summary: report ? report[2].trim().slice(0, 500) : String(message).slice(-500), transcript,
  });
  return { outcome };
}

export function delegation({ role, child, dispatch }) {
  if (role === 'ceo') return ['cto', 'product-manager', 'researcher'].includes(child)
    ? { allowed: true } : { allowed: false, reason: 'CEO delegates through the CTO, Product Manager or researcher' };
  if (role === 'tech-lead' && dispatch === 'central') return { allowed: false, reason: 'Central dispatch routes help through the CTO' };
  return spawnDecision({ callerId: 'worker', callerType: role, requestedType: child });
}

function target(root, cwd, path) {
  if (typeof path !== 'string' || !path.trim() || path.split(/[\\/]/).includes('..') || /[\x00-\x1f~]/.test(path)) throw new ContextError('Missing or unsafe file path');
  const abs = resolve(cwd, path);
  const rel = relative(root, abs);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new ContextError('Path outside the project');
  let current = root;
  for (const part of rel.split(sep)) {
    if (/[.: ]$|:|\\/.test(part)) throw new ContextError('Ambiguous path');
    current = join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat && !(stat.isDirectory() || (stat.isFile() && stat.nlink === 1))) throw new ContextError('Links and special files are outside the guarded file surface');
  }
  const normalized = rel.split(sep).join('/');
  if (/(^|\/)\.git(\/|$)|(^|\/)\.agent-dev\/ceo(\/|$)/i.test(normalized)) throw new ContextError('Git internals and sealed runtime state are unavailable');
  return normalized;
}

function draftPath(role, path) {
  if (['ceo', 'product-manager', 'product-analyst', 'qa-lead', 'cto', 'tech-lead'].includes(role)
      && /^\.agent-dev\/decisions\/D-\d{4,}\.md$/.test(path)) return true;
  if (role === 'product-manager') return /^\.agent-dev\/(mission|refined-vision)\.md$/.test(path) || path === '.agent-dev/backlog.yaml';
  if (role === 'product-analyst') return /^\.features\/[A-Za-z0-9_-]+\/planned\.md$/.test(path);
  return role === 'qa-lead' && /^\.features\/[A-Za-z0-9_-]+\/verification\.md$/.test(path);
}

function checkWrite(root, session, path) {
  if (!session || session.readOnly) throw new ContextError('Writes require a human-bound session');
  if (!session.assignment && draftPath(session.role, path) && !existsSync(join(root, path))) return;
  if (session.role !== 'tech-lead' || !session.assignment) throw new ContextError('Only new role drafts and assigned product files may be written');
  const status = operationStatus(root);
  const a = status.assignments.find((x) => x.id === session.assignment && x.agent_id === session.id);
  if (!a || a.state !== 'running' || !status.mission.approved || status.paused || status.caps.length || status.backlog.problems.length
    || a.outside_ownership.length || a.ledger_touched.length || !BUILD_ROLES.includes(a.role)
    || a.worktree !== `${WORKTREES_DIR}/${a.item}` || !path.startsWith(`${a.worktree}/`)) throw new ContextError('No live assignment owns this worktree');
  const wt = join(root, a.worktree);
  assertProjectWorktree(root, wt);
  if (git(wt, ['branch', '--show-current']).trim() !== a.branch) throw new ContextError('Assignment branch changed');
  const file = path.slice(a.worktree.length + 1);
  const item = readBacklog(root).items.find((x) => x.id === a.item);
  if (/(^|\/)\./.test(file) || !session.control_files?.length || session.control_files.some((name) => name.toLowerCase() === file.split('/').at(-1).toLowerCase())
    || !session.owns?.some((g) => globToRegExp(g).test(file)) || !item?.owns.some((g) => globToRegExp(g).test(file))) {
    throw new ContextError('Protected or outside assignment ownership');
  }
}

const INSPECTION = /^solo (?:validate|lifecycle|operation status|backlog|metrics|calibration|decision next-id|decision history|swarm)(?: --json)?$/;

export function authorize(root, { cwd, action, session, dispatch, canDelegate }) {
  if (action.kind === 'inspect') return;
  if (action.kind === 'command') {
    if (typeof action.command !== 'string' || /[\r\n]/.test(action.command) || action.elevated || resolve(cwd) !== root) throw new ContextError('Unsafe command context');
    if (INSPECTION.test(action.command)) return;
    const match = action.command.match(/^cat ([\w./-]+)$/);
    if (!match || match[1].startsWith('-')) throw new ContextError('Only exact read-only inspection commands are available. Use a trusted terminal for operations.');
    const path = target(root, cwd, match[1]);
    if (!lstatSync(join(root, path)).isFile()) throw new ContextError('Expected a regular file');
    return;
  }
  if (action.kind === 'read') {
    const path = target(root, cwd, action.path);
    if (!lstatSync(join(root, path)).isFile()) throw new ContextError('Expected a regular file');
    return;
  }
  if (action.kind === 'edit' && action.paths?.length) {
    for (const path of action.paths) checkWrite(root, session, target(root, cwd, path));
    return;
  }
  if (action.kind === 'skill' && action.skill) {
    const d = skillDecision({ callerId: session?.role === 'ceo' ? null : 'worker', callerType: session?.role, skill: action.skill });
    if (d.allowed && !['setup', 'platform-engineer', 'audit-harness'].includes(action.skill)) return;
    throw new ContextError(d.reason ?? 'Human invocation required');
  }
  if (action.kind === 'spawn' && canDelegate && session && action.children?.length) {
    for (const child of action.children) {
      const d = delegation({ role: session.role, child, dispatch });
      if (!d.allowed) throw new ContextError(d.reason);
    }
    return;
  }
  throw new ContextError('Unsupported tool or unverified caller authority');
}

function authority(state, swarm, id, dispatch, visiting = new Set()) {
  const agent = swarm.byId(id);
  const bound = state.sessions.find((s) => s.id === id);
  if (bound) {
    if (!agent || agent.stopped_at || agent.parent_id || agent.parent_type !== 'human' || agent.agent_type !== bound.role ||
        agent.host !== state.host || agent.launch_id !== bound.launch_id) {
      throw new ContextError('Session binding does not match the live agent log');
    }
    return bound;
  }
  if (!agent?.parent_id || agent.stopped_at || agent.host !== state.host || visiting.has(id)) return null;
  visiting.add(id);
  const parent = authority(state, swarm, agent.parent_id, dispatch, visiting);
  if (!parent || !delegation({ role: parent.role, child: agent.agent_type, dispatch }).allowed) return null;
  return { id, role: agent.agent_type, readOnly: true };
}

function observeEdit(root, event, cwd, session, swarm, execution) {
  if (!session?.assignment || !event.call || event.action.kind !== 'edit' || !event.action.paths?.length) return;
  const a = operationState(root).byAgent(session.id);
  if (a?.id !== session.assignment || !a.worktree) throw new ContextError('No matching assignment for observed edit');
  const worktree = join(root, a.worktree);
  assertProjectWorktree(root, worktree);
  const files = event.action.paths.map((path) => {
    const file = target(root, cwd, path);
    if (!file.startsWith(a.worktree + '/')) throw new ContextError('Edit outside assigned worktree');
    const name = file.slice(a.worktree.length + 1);
    const blob = existsSync(join(root, file)) ? git(worktree, ['hash-object', '--no-filters', '--', name]).trim() : null;
    return { name, blob };
  });
  const previous = swarm.edits.findLast((e) => e.call === event.call && e.agent_id === session.id);
  const before = event.kind === 'before';
  if (before && previous) throw new ContextError('Duplicate edit ID');
  if (!before && (previous?.event !== 'edit-started' || previous.assignment !== a.id || previous.files.length !== files.length
    || files.some((f, index) => previous.files[index].name !== f.name))) throw new ContextError('Unmatched edit result');
  appendLog(root, SWARM_FILE, {
    event: before ? 'edit-started' : 'edit-finished', assignment: a.id, agent_id: session.id, call: event.call,
    files, failed: event.failed === true, head: git(worktree, ['rev-parse', 'HEAD']).trim(), execution: execution ?? null,
  });
}

export function handleEvent(root, adapter, event) {
  const state = requireHost(root, adapter.id);
  const cwd = realpathSync(event.cwd);
  const rel = relative(root, cwd);
  if (rel.startsWith('..') || isAbsolute(rel)) throw new ContextError('Wrong project for this event');
  const id = identity(adapter.id, event.session);
  const swarm = swarmState(root);
  if (swarm.errors.length) throw new ContextError('Reconcile malformed session records first');
  const dispatch = adapter.capabilities.nested ? readMission(root).envelope.dispatch : 'central';
  const shared = event.sharedSession && swarm.children(id).some((child) => !child.stopped_at);
  const session = shared ? null : authority(state, swarm, id, dispatch);
  const canDelegate = adapter.canDelegate && (!session?.readOnly || adapter.capabilities.nested);
  const last = swarm.observations.find((e) => e.agent_id === id);
  if (session?.launch_id && (session.launch_id !== event.launch_id || !swarm.launches.some((p) =>
    p.launch_id === session.launch_id && p.assignment === session.assignment && p.host === adapter.id))) {
    throw new ContextError('This session is outside its original active launch');
  }
  const unchanged = last && last.model === event.model && last.agent_type === (session?.role ?? null)
    && (last.launch_id ?? null) === (event.launch_id ?? null);
  if (event.incremental && unchanged) {
    if (session?.launch_id) checkExecution(swarm.byId(id).requested, last);
    return {};
  }
  let execution = last;
  if (event.kind === 'inference' || (event.kind === 'context' && (event.model || !last))
    || (event.kind === 'before' && event.model && event.model !== last?.model)) {
    execution = appendLog(root, SWARM_FILE, {
      event: 'inference', host: adapter.id, adapter: adapter.version, agent_id: id, agent_type: session?.role ?? null,
      model: event.model ?? null, provider: event.provider ?? null, inference: event.inference ?? null, effort: event.effort ?? null,
      ...(event.launch_id ? { launch_id: event.launch_id } : {}),
    });
  }
  if (session?.launch_id) checkExecution(swarm.byId(id).requested, execution);
  if (event.kind === 'inference') return {};
  if (event.kind === 'before') {
    authorize(root, { cwd, action: event.action, session, dispatch, canDelegate });
    observeEdit(root, event, cwd, session, swarm, execution);
    return {};
  }
  if (event.kind === 'after') {
    observeEdit(root, event, cwd, session, swarm, execution);
    return {};
  }
  if (event.kind === 'context') {
    const role = session?.role ?? 'ceo';
    const scope = session?.readOnly ? 'Native child, read-only.' : session ? `Bound role ${role}, assignment ${session.assignment ?? 'none'}.` : 'Read-only. No authority to delegate or write.';
    const actions = session?.role === 'ceo' ? lifecycleReport(root).actions.slice(0, 10).map(({ owner, action }) => `${owner}: ${action}`).join(', ') : '';
    const skill = role === 'researcher' ? 'Follow the research brief.' : `Use solo-${role} unless explicitly directed to another skill.`;
    const context = `SoloFactory ${id}. ${scope} ${adapter.guidance} ${skill} Formal decisions use solo host present in the human terminal. Never infer approval from chat. ${actions}`;
    if (!session?.assignment) return { context };
    const status = operationStatus(root);
    const a = status.assignments.find((x) => x.id === session.assignment && x.agent_id === id);
    const it = a && backlogReport(root).items.find((x) => x.id === a.item);
    if (!it || a.state !== 'running' || !status.mission.approved || status.paused || status.caps.length || status.backlog.problems.length) {
      return { context: context + ' Stop work and request reconciliation. Assignment is unavailable.' };
    }
    return { context: context + '\n' + renderBrief(root, a, it, status.mission.envelope, { supervised: true }) };
  }
  if (event.kind === 'start' || event.kind === 'finish') {
    const child = identity(adapter.id, event.agent);
    if (child === id) throw new ContextError('Invalid parent relationship');
    const known = swarm.byId(child);
    if (known && (known.parent_id !== id || known.agent_type !== event.role || known.host !== adapter.id)) {
      throw new ContextError('Child identity or parent changed');
    }
    if (event.kind === 'start') {
      authorize(root, { cwd, action: { kind: 'spawn', children: [event.role] }, session, dispatch, canDelegate });
      if (known && !adapter.capabilities.resume) throw new ContextError('Resumption is unavailable');
      appendLog(root, SWARM_FILE, {
        event: 'started', agent_id: child, agent_type: event.role, parent_id: id, parent_type: session?.role ?? null,
        host: adapter.id, adapter: adapter.version, model: event.model ?? null, provider: event.provider ?? null,
      });
      return {};
    }
    if (!known || known.stopped_at) throw new ContextError('No matching active child');
    const result = workerStop(root, { id: child, message: event.message, transcript: event.transcript });
    if (result.block) return result;
    appendLog(root, SWARM_FILE, { event: 'stopped', agent_id: child, agent_type: event.role, report: result.outcome });
    return {};
  }
  if (event.kind === 'stop') {
    if (event.retry) return {};
    if (session?.assignment && event.message) {
      const result = workerStop(root, { id, message: event.message, transcript: event.transcript });
      if (result.block) return result;
    }
    return { block: validationMessage(root) };
  }
  throw new ContextError('Unknown lifecycle event');
}
