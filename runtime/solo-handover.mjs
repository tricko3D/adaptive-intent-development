import { lstatSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  BUILD_ROLES, ContextError, HOST_FILE, HOST_LOCK, HOST_NEXT, INTEGRATION_WORKTREE, STATE_DIR, SWARM_FILE, WORKTREES_DIR, assertProjectWorktree, attachWorker,
  formatProblem, git, isGitRepository, operationState, operationStatus, readBacklog, readMission,
} from './solo-lib.mjs';
import { hostState, identity, withHostLock, reportedAgents, roles, appendLog, swarmState, validateAll } from './solo-ceo.mjs';

export { HOST_FILE, HOST_LOCK, HOST_NEXT };
export { hostState, identity, withHostLock };
const present = (path) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

export function requireHost(root, host, { legacy = false } = {}) {
  const state = hostState(root);
  if (present(join(root, HOST_LOCK)) || present(join(root, HOST_NEXT))) throw new ContextError('Host transition in progress or interrupted');
  if (state.host !== host && !(legacy && state.host === null)) {
    throw new ContextError(`Active host is ${state.host ?? 'unset'}. Complete handover with solo host switch ${host} in the human terminal.`);
  }
  return state;
}

function save(root, state) {
  const pending = join(root, HOST_NEXT);
  writeFileSync(pending, JSON.stringify(state) + '\n', { flag: 'wx' });
  renameSync(pending, join(root, HOST_FILE));
  return state;
}

function unfinishedGitOperations(dir) {
  return ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-apply', 'rebase-merge', 'sequencer', 'index.lock']
    .filter((name) => present(resolve(dir, git(dir, ['rev-parse', '--git-path', name]).trim())))
    .map((name) => `Unfinished Git operation in ${dir}: ${name}`);
}

export function handover(root, { locked = false } = {}) {
  const state = hostState(root);
  const op = operationState(root);
  const swarm = swarmState(root);
  const blockers = [...op.problems, ...swarm.errors, ...validateAll(root).errors].map((x) => `${x.file}: ${x.message}`);
  const format = formatProblem(root);
  if (format) blockers.push(format);
  if (!locked && present(join(root, HOST_LOCK))) blockers.push(`Busy or interrupted transition: inspect ${HOST_LOCK}`);
  if (present(join(root, HOST_NEXT))) blockers.push(`Reconcile interrupted write to ${HOST_NEXT}`);
  for (const p of swarm.pending) blockers.push(`Confirm cancellation of request:${p.request_index} (${p.child_type})`);
  for (const p of swarm.launches) blockers.push(`Confirm exit of launch:${p.launch_id} (${p.assignment})`);
  for (const s of state.sessions) blockers.push(`End the native session and unbind ${s.id} (${s.role})`);
  for (const a of op.open) blockers.push(`Reconcile and release ${a.id} (${a.agent_id ?? 'reserved'}, ${a.worktree ?? 'in place'})`);
  for (const a of reportedAgents(root)) if (!a.stopped_at) blockers.push(`Confirm exit and run solo swarm stop ${a.agent_id}`);
  for (const a of swarm.agents) if (!a.stopped_at) blockers.push(`Confirm stop of ${a.agent_id}`);
  const trees = new Map(op.assignments.filter((a) => a.worktree).map((a) => [a.worktree, a.branch]));
  const dir = join(root, WORKTREES_DIR);
  if (present(dir)) {
    if (!lstatSync(dir).isDirectory()) throw new ContextError('Unsafe worktrees directory');
    for (const name of readdirSync(dir)) {
      const path = `${WORKTREES_DIR}/${name}`;
      if (name === INTEGRATION_WORKTREE) trees.set(path, readMission(root).envelope.integration_branch);
      if (!trees.has(path)) blockers.push(`Unrecognized worktree ${path}`);
    }
  }
  for (const [path, branch] of trees) {
    if (!/^\.agent-dev\/worktrees\/[\w.-]+$/.test(path) || path.endsWith('/..') || path.endsWith('/.')) {
      blockers.push('Invalid worktree path');
      continue;
    }
    const wt = join(root, path);
    try {
      if (!lstatSync(wt).isDirectory()) throw new Error('missing or unsafe directory');
      assertProjectWorktree(root, wt);
      blockers.push(...unfinishedGitOperations(wt));
      if (git(wt, ['branch', '--show-current']).trim() !== branch) blockers.push(`Wrong branch in ${path}`);
      if (git(wt, ['status', '--porcelain']).trim()) blockers.push(`Uncommitted changes in ${path}`);
    } catch (e) { blockers.push(`Check ${path}: ${e.message}`); }
  }
  if (isGitRepository(root)) blockers.push(...unfinishedGitOperations(root));
  const observed = swarm.observations.filter((e) => e.host === state.host && e.timestamp >= state.switched_at);
  return { ...state, observed, launches: swarm.launches, blockers: [...new Set(blockers)], paused: op.paused, worktrees: [...trees.keys()] };
}

export function switchHost(root, adapter) {
  return withHostLock(root, () => {
    const { blockers } = handover(root, { locked: true });
    if (blockers.length) throw new ContextError(blockers.join('\n'));
    return save(root, { host: adapter.id, sessions: [], switched_at: new Date().toISOString() });
  });
}

export function checkExecution(requested, observed) {
  const values = { model: observed?.model, provider: observed?.provider, effort: observed?.effort };
  for (const [key, value] of Object.entries(values)) {
    if (requested?.[key] && requested[key] !== value) {
      throw new ContextError(`The requested ${key} is ${requested[key]}. The host reported ${value ?? 'no value'}. Stop and reconcile the profile.`);
    }
  }
}

export function bindSession(root, adapter, session, role, assignment) {
  return withHostLock(root, (state) => {
    if (state.host !== adapter.id || adapter.capabilities.binding !== 'operator') throw new ContextError('Select a guarded host first');
    if (!roles.has(role)) throw new ContextError('Unknown organization role');
    const id = identity(state.host, session);
    const swarm = swarmState(root);
    if (swarm.errors.length || operationState(root).problems.length) throw new ContextError('Reconcile malformed session or operation records first');
    if (state.sessions.some((s) => s.id === id) || swarm.byId(id) || reportedAgents(root).some((a) => a.agent_id === id)) throw new ContextError('Use a fresh session for each role');
    const observed = swarm.observations.find((e) => e.agent_id === id);
    const launch = swarm.launches.find((e) => e.assignment === assignment);
    if ((observed?.launch_id || launch) && (!launch || launch.host !== adapter.id || observed?.launch_id !== launch.launch_id)) {
      throw new ContextError('Session does not belong to this active launch. Check the observed ID and start a fresh session.');
    }
    checkExecution(launch?.requested, observed);
    const binding = { id, role, assignment: assignment ?? null, ...(launch ? { launch_id: launch.launch_id } : {}) };
    if (assignment) {
      const status = operationStatus(root);
      const a = status.assignments.find((x) => x.id === assignment);
      if (!/^W-\d+$/.test(assignment) || !a || a.state !== 'reserved' || !status.mission.approved || status.paused || status.caps.length || status.backlog.problems.length) {
        throw new ContextError('Assignment is unavailable, invalidated or already attached');
      }
      const allowed = BUILD_ROLES.includes(a.role) ? ['tech-lead'] : a.role === 'review' ? ['reviewer', 'qa-engineer'] : ['product-analyst'];
      if (!allowed.includes(role)) throw new ContextError(`${role} cannot own ${assignment}`);
      if (!adapter.capabilities.dispatch.includes(status.mission.envelope.dispatch)) throw new ContextError('Unsupported mission dispatch. Obtain approval for central dispatch.');
      if (BUILD_ROLES.includes(a.role)) {
        const item = readBacklog(root).items.find((x) => x.id === a.item);
        if (!item?.owns.length || !adapter.controlFiles?.length || a.worktree !== `${WORKTREES_DIR}/${a.item}`) {
          throw new ContextError('Build sessions require an owned worktree and a host file policy');
        }
        if (launch && !isDeepStrictEqual(launch.owns, item.owns)) throw new ContextError('Assignment ownership changed since launch');
        binding.owns = item.owns;
        binding.control_files = adapter.controlFiles;
      }
      attachWorker(root, { assignment, agent: id });
    }
    appendLog(root, SWARM_FILE, {
      event: 'started', agent_id: id, agent_type: role, host: state.host, parent_type: 'human', adapter: adapter.version,
      ...(launch ? { launch_id: launch.launch_id, requested: launch.requested, profile_hash: launch.profile_hash } : {}),
    });
    return save(root, { ...state, sessions: [...state.sessions, binding] });
  });
}

export function endSession(root, id) {
  return withHostLock(root, (state) => {
    const swarm = swarmState(root);
    const request = swarm.pending.find((p) => id === `request:${p.request_index}`);
    if (request) return appendLog(root, SWARM_FILE, { event: 'spawn-cancelled', request_index: request.request_index, source: 'operator-confirmed-stop' });
    const launch = swarm.launches.find((p) => id === `launch:${p.launch_id}`);
    if (launch) return appendLog(root, SWARM_FILE, { event: 'launch-ended', launch_id: launch.launch_id, source: 'operator-confirmed-stop' });
    const agent = swarm.byId(id);
    if (swarm.children(id).some((a) => !a.stopped_at) || reportedAgents(root).some((a) => a.parent_id === id && !a.stopped_at)) throw new ContextError('Confirm child stops first');
    if (!agent && !state.sessions.some((s) => s.id === id)) throw new ContextError('Unknown session');
    if (agent && !agent.stopped_at) appendLog(root, SWARM_FILE, { event: 'stopped', agent_id: id, agent_type: agent.agent_type, report: null, source: 'operator-confirmed-stop' });
    if (!state.host) return state;
    return save(root, { ...state, sessions: state.sessions.filter((s) => s.id !== id) });
  });
}
