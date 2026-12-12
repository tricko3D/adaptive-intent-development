import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual } from 'node:util';
import { ContextError } from '../runtime/solo-lib.mjs';
import { skills } from './catalog.mjs';

export const workspaceRules = (scope) => ({
  '.agent-dev/ceo': 'deny', '.git': 'deny', '.agent-dev/worktrees/*/.agent-dev/ceo': 'deny',
  ...Object.fromEntries(scope.map((path) => [path, 'write'])),
});

export async function discoverCodex({ cwd, env, program = 'codex', args = ['--strict-config'] }) {
  const proc = spawn(program, [...args, 'app-server'], { cwd, env, timeout: 30000, stdio: ['pipe', 'pipe', 'ignore'] });
  const send = (id, method, params) => proc.stdin.write(JSON.stringify({ id, method, params }) + '\n');
  const results = new Map();
  let failed;
  proc.on('error', (error) => { failed = error; });
  proc.stdin.on('error', (error) => { failed = error; });
  send(1, 'initialize', { clientInfo: { name: 'solofactory', version: '1.0.0' }, capabilities: { experimentalApi: true } });
  try {
    for await (const line of createInterface({ input: proc.stdout })) {
      const { id, result, error } = JSON.parse(line);
      if (error) throw new ContextError('Codex rejected the configuration query');
      if (id === 1) {
        send(undefined, 'initialized', {});
        send(2, 'skills/list', { cwds: [cwd] });
        send(3, 'hooks/list', { cwds: [cwd] });
        send(4, 'config/read', { cwd });
      }
      if ([2, 3, 4].includes(id)) results.set(id, result);
      if (results.size === 3) break;
    }
  } finally {
    proc.stdin.end();
    proc.kill();
  }
  if (failed || results.size !== 3) throw new ContextError('Could not inspect the local Codex app server. Verify the executable, project trust and configuration.');
  return { skills: results.get(2).data[0], hooks: results.get(3).data[0], config: results.get(4).config };
}

export function checkCodex({ skills: available, hooks, config }, cwd, scope) {
  const profile = config.permissions?.solo;
  const { glob_scan_max_depth: depth, ...filesystem } = profile?.filesystem ?? {};
  if (config.default_permissions !== 'solo' || config.approval_policy !== 'never' || config.sandbox_mode || config.sandbox_workspace_write ||
    profile?.extends !== ':read-only' || profile.workspace_roots || profile.network || profile.credentials || depth ||
    !isDeepStrictEqual(filesystem, { ':workspace_roots': workspaceRules(scope ?? []) }) ||
    (scope && config.agents?.enabled !== false)) {
    throw new ContextError('Unexpected effective Codex sandbox. Check the solo profile, legacy sandbox settings, agent controls and approval policy');
  }
  const path = join(cwd, '.codex/hooks.json');
  const expected = JSON.parse(readFileSync(path, 'utf8')).hooks;
  const project = hooks.hooks.filter((h) => h.sourcePath === path);
  if (hooks.errors?.length || project.length !== Object.keys(expected).length || Object.entries(expected).some(([event, entries]) =>
    !project.some((h) => h.eventName === event[0].toLowerCase() + event.slice(1) && h.enabled && !h.async && !h.matcher
      && h.trustStatus === 'trusted' && h.command === entries[0].hooks[0].command))) {
    throw new ContextError('SoloFactory hooks must be loaded, enabled and trusted. Review the project and /hooks in Codex before launch.');
  }
  if (hooks.hooks.some((h) => h.enabled && h.sourcePath !== path && h.eventName === 'preToolUse' && ['trusted', 'managed'].includes(h.trustStatus))) {
    throw new ContextError('An additional pre-tool hook could alter the authorized action. Use an isolated Codex configuration.');
  }
  for (const name of Object.keys(skills)) {
    const expectedPath = join(cwd, '.agents/skills/solo-' + name, 'SKILL.md');
    if (!available.skills.some((s) => s.name === 'solo-' + name && s.path === expectedPath && s.enabled)) {
      throw new ContextError('Missing or disabled SoloFactory skill: ' + name);
    }
  }
  return { host: 'codex', skills: Object.keys(skills).length, trusted_hooks: project.length, profile: 'solo', scope: scope ?? [] };
}

export async function verifyCodex(options) {
  return checkCodex(await discoverCodex(options), options.cwd, options.scope);
}
