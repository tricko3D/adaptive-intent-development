import { mkdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ContextError, STATE_DIR, findProjectRoot, ledgerRoot } from '../runtime/solo-lib.mjs';
import { hostState } from '../runtime/solo-ceo.mjs';
import { bindSession, endSession, handover, switchHost } from '../runtime/solo-handover.mjs';
import { commitSession } from '../runtime/solo-provenance.mjs';
import { adapterFor, adapters } from './index.mjs';
import { bundle, excludeSelector, install } from './install.mjs';
import { launch } from './launch.mjs';
import { terminalDecision } from './terminal.mjs';

export const usage = `solo host capabilities [HOST]
solo host install|check|remove HOST
solo host check HOST --live
solo host permissions antigravity
solo host bundle antigravity NEW_DIRECTORY
solo host status
solo host switch HOST
solo host launch ASSIGNMENT [PROFILE.yaml]
solo host bind SESSION ROLE [ASSIGNMENT]
solo host commit ASSIGNMENT "MESSAGE"
solo host unbind HOST:SESSION|request:INDEX|launch:ID
solo host present DECISION

Run installation from the project root. Stop all native work before switching or unbinding.
Use Claude Code's plugin manager for claude. Other hosts use guarded project installations.`;

export function terminalPresentation(root) {
  const { host } = hostState(ledgerRoot(root));
  return Boolean(host && adapterFor(host).capabilities.questions === 'terminal');
}

export async function hostCommand([command, name, role, assignment, ...extra], cwd = process.cwd()) {
  if (!command || ['--help', '-h', 'help'].includes(command)) return usage;
  if (command === 'check' && role === '--live' && !assignment && !extra.length) {
    const adapter = adapterFor(name);
    if (!adapter.verify) throw new ContextError('No live settings query on this integration. Use the documented native checks.');
    const root = realpathSync(cwd);
    install(root, adapter, 'check');
    return adapter.verify({ cwd: root });
  }
  if (extra.length || (command !== 'bind' && (assignment || (!['launch', 'commit', 'bundle'].includes(command) && role)))) throw new ContextError(usage);
  if (command === 'capabilities') return (name ? [adapterFor(name)] : adapters).map(({ id, version, capabilities }) => ({ id, version, ...capabilities }));
  const dir = realpathSync(cwd);
  if (command === 'permissions') {
    const adapter = adapterFor(name);
    if (!adapter.permissions) throw new ContextError('This integration supplies native configuration during installation');
    return adapter.permissions(dir);
  }
  if (command === 'bundle' && role) return bundle(adapterFor(name), resolve(dir, role));
  if (['install', 'check', 'remove'].includes(command)) return install(dir, adapterFor(name), command);
  const root = ledgerRoot(findProjectRoot(dir) ?? dir);
  if (command === 'switch') {
    const adapter = adapterFor(name);
    if (adapter.files) install(root, adapter, 'check');
    excludeSelector(root);
    mkdirSync(join(root, STATE_DIR), { recursive: true });
    return switchHost(root, adapter);
  }
  if (!findProjectRoot(root)) throw new ContextError('Select a SoloFactory project first');
  if (command === 'status' && !name) return handover(root);
  if (command === 'unbind' && name) return endSession(root, name);
  if (command === 'launch' && name) return launch(root, adapterFor(hostState(root).host), name, role);
  if (command === 'commit' && name && role) return commitSession(root, name, role);
  if (command === 'bind' && role) return bindSession(root, adapterFor(hostState(root).host), name, role, assignment);
  if (command === 'present' && name) {
    const { host } = hostState(root);
    return terminalDecision(root, host ? adapterFor(host) : null, name);
  }
  throw new ContextError(usage);
}
