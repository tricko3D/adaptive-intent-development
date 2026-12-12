import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  BUILD_ROLES, ContextError, SWARM_FILE, WORKTREES_DIR, assertProjectWorktree, git, operationStatus, parseYaml, readBacklog,
} from '../runtime/solo-lib.mjs';
import { appendLog, contentHash, swarmState, withHostLock } from '../runtime/solo-ceo.mjs';
import { requireHost } from '../runtime/solo-handover.mjs';
import { install } from './install.mjs';

export function modelOptions(profile = {}) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile) || (profile.effort != null &&
    (typeof profile.effort !== 'object' || Array.isArray(profile.effort)))) throw new ContextError('Invalid task execution profile');
  const { model_id: model, native_setting: effort, provider } = profile.effort ?? {};
  for (const field of [model, effort, provider]) {
    if (field != null && (typeof field !== 'string' || !/^[\w][\w.:/+@-]*$/.test(field))) throw new ContextError('Invalid native execution setting');
  }
  if (effort && (!model || !profile.effort.mapping_evidence_ref)) throw new ContextError('Pin the model and cite mapping evidence before setting native effort');
  return { model: model ?? null, provider: provider ?? null, effort: effort ?? null };
}

function launchAccess(root, adapter, assignment) {
  requireHost(root, adapter.id);
  const status = operationStatus(root);
  const a = status.assignments.find((x) => x.id === assignment);
  if (!a || a.state !== 'reserved' || !status.mission.approved || status.paused || status.caps.length || status.backlog.problems.length) {
    throw new ContextError('Launch requires a reserved assignment in a valid, active mission');
  }
  if (!adapter.capabilities.dispatch.includes(status.mission.envelope.dispatch)) throw new ContextError('The approved dispatch is unavailable');
  if (!BUILD_ROLES.includes(a.role)) return { scope: [], owns: [] };
  if (a.worktree !== `${WORKTREES_DIR}/${a.item}` || !/^[A-Za-z0-9_-]+$/.test(a.item)) throw new ContextError('Unsafe assignment worktree');
  const wt = join(root, a.worktree);
  assertProjectWorktree(root, wt);
  if (git(wt, ['branch', '--show-current']).trim() !== a.branch) throw new ContextError('Wrong assignment branch');
  const item = readBacklog(root).items.find((x) => x.id === a.item);
  if (!item?.owns.length) throw new ContextError('No explicitly owned paths');
  const scope = item.owns.map((glob) => {
    const path = glob.replace(/\/\*\*$/, '').replace(/\/$/, '');
    if (adapter.controlFiles?.some((name) => name.toLowerCase() === path.split('/').at(-1).toLowerCase()) ||
      !path.split('/').every((part) => /^[\w-][\w.-]*$/.test(part) && !part.endsWith('.'))) {
      throw new ContextError(`Cannot safely represent ownership pattern ${glob} as a writable scope`);
    }
    const owned = `${a.worktree}/${path}`;
    let current = root;
    for (const part of owned.split('/')) {
      current = join(current, part);
      const info = lstatSync(current, { throwIfNoEntry: false });
      if (info && !info.isDirectory() && !(info.isFile() && info.nlink === 1)) throw new ContextError('Unsafe ownership path');
    }
    return owned;
  });
  return { scope, owns: item.owns };
}

export function assignmentScope(root, adapter, assignment) {
  return launchAccess(root, adapter, assignment).scope;
}

export function prepareLaunch(root, adapter, assignment, file) {
  if (adapter.capabilities.binding !== 'operator') throw new ContextError('Use this host’s native organization to launch and attach workers');
  install(root, adapter, 'check');
  const { scope, owns } = launchAccess(root, adapter, assignment);
  const text = file ? readFileSync(file, 'utf8') : null;
  const requested = modelOptions(file ? parseYaml(text, file) : {});
  const [program, ...args] = adapter.launch(requested, scope, root);
  for (const [field, value] of Object.entries(requested)) {
    if (value && !adapter.capabilities.observedSettings.includes(field)) throw new ContextError(`${adapter.id} cannot verify a pinned ${field} on a worker session`);
  }
  const launch = withHostLock(root, (state) => {
    const swarm = swarmState(root);
    if (state.host !== adapter.id || swarm.errors.length || swarm.launches.some((e) => e.assignment === assignment) ||
      !operationStatus(root).assignments.some((a) => a.id === assignment && a.state === 'reserved')) {
      throw new ContextError('Assignment is already being launched or no longer available');
    }
    return appendLog(root, SWARM_FILE, {
      event: 'launch-requested', launch_id: randomUUID(), host: adapter.id, adapter: adapter.version, assignment,
      requested, owns, profile_hash: file ? contentHash(text) : null,
    });
  });
  return { program, args, scope, owns, launch_id: launch.launch_id };
}

export async function launch(root, adapter, assignment, file) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new ContextError('Launch from an interactive terminal');
  const { program, args, scope, owns, launch_id } = prepareLaunch(root, adapter, assignment, file);
  let result;
  try {
    await adapter.verify?.({ cwd: root, program, args, scope });
    install(root, adapter, 'check');
    const active = swarmState(root).launches.some((e) => e.launch_id === launch_id && e.assignment === assignment && e.host === adapter.id);
    if (!active || !isDeepStrictEqual(launchAccess(root, adapter, assignment), { scope, owns })) {
      throw new ContextError('Launch was cancelled or ownership changed during host verification');
    }
    result = spawnSync(program, args, { cwd: root, stdio: 'inherit', env: { ...process.env, SOLO_LAUNCH_ID: launch_id } });
  } finally {
    appendLog(root, SWARM_FILE, { event: 'launch-ended', launch_id, code: result?.status ?? null, signal: result?.signal ?? null });
  }
  if (result.error) throw result.error;
  if (result.status !== 0) throw new ContextError(`${program} ended with ${result.signal ?? result.status}`);
  return { host: adapter.id, assignment, exited: true };
}
