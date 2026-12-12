import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { ContextError } from '../runtime/solo-lib.mjs';
import { SOLO_AGENT_TYPES, SPAWN_TABLE, identity, swarmState } from '../runtime/solo-ceo.mjs';
import { requireHost } from '../runtime/solo-handover.mjs';
import { handleEvent } from '../runtime/solo-policy.mjs';
import { controlFiles, environment } from './environment.mjs';
import { predictOpenCode } from './opencode-predict.mjs';

const roleName = (name) => typeof name === 'string' && /^solo-[a-z-]+$/.test(name) ? name.slice(5) : null;

const permission = {
  '*': 'deny',
  read: {
    '*': 'allow', '.agent-dev/ceo': 'deny', '.agent-dev/ceo/**': 'deny', '**/.agent-dev/ceo/**': 'deny',
    '.git': 'deny', '.git/**': 'deny', '**/.git': 'deny', '**/.git/**': 'deny',
  },
  edit: {
    '*': 'deny', '.agent-dev/decisions/D-*.md': 'ask', '.agent-dev/mission.md': 'ask', '.agent-dev/refined-vision.md': 'ask',
    '.agent-dev/backlog.yaml': 'ask', '.features/*/planned.md': 'ask', '.features/*/verification.md': 'ask',
    '.agent-dev/worktrees/*/**': 'ask', '.agent-dev/worktrees/*/.*': 'deny', '.agent-dev/worktrees/*/**/.*': 'deny',
    ...Object.fromEntries(controlFiles.map((name) => ['**/' + name, 'deny'])),
  },
  task: { '*': 'deny', 'solo-*': 'allow' }, skill: { '*': 'deny', 'solo-*': 'allow' },
  todowrite: 'allow', external_directory: 'deny', bash: 'deny',
};

function rolePermissions(role) {
  const tasks = Object.fromEntries((SPAWN_TABLE[role] ?? []).map((s) => ['solo-' + s, 'allow']));
  return { edit: 'deny', bash: 'deny', task: { '*': 'deny', ...tasks } };
}

export function checkOpenCode(config, cwd) {
  const plugin = pathToFileURL(join(cwd, '.opencode/plugins/solo.js')).href;
  if (!isDeepStrictEqual(config.plugin, [plugin])) throw new ContextError('Expected only the SoloFactory project plugin. Check the effective OpenCode configuration.');
  if (JSON.stringify(config.permission) !== JSON.stringify(permission)) throw new ContextError('Unexpected effective OpenCode permissions or rule order');
  const names = new Set(SOLO_AGENT_TYPES.map((role) => 'solo-' + role));
  if (config.tools || Object.keys(config.mode ?? {}).length || Object.entries(config.agent ?? {}).some(([name, agent]) =>
    agent.tools || (agent.permission && !names.has(name)))) {
    throw new ContextError('Custom OpenCode tools or agent permission overrides are incompatible with this configuration');
  }
  for (const role of SOLO_AGENT_TYPES) {
    const agent = config.agent?.['solo-' + role];
    if (agent?.mode !== 'subagent' || JSON.stringify(agent.permission) !== JSON.stringify(rolePermissions(role))) {
      throw new ContextError('Missing or unrestricted OpenCode agent: solo-' + role);
    }
  }
  return { host: 'opencode', agents: SOLO_AGENT_TYPES.length, plugin, permissions: 'matched' };
}

function verify({ cwd, program = 'opencode', env }) {
  const read = (args) => {
    const r = spawnSync(program, args, { cwd, env, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    if (r.status !== 0) throw new ContextError('OpenCode configuration query failed. Check the executable and project installation.');
    return r.stdout.trim();
  };
  if (read(['--version']) !== '1.19.6') throw new ContextError('This integration has verified the OpenCode 1.19.6 plugin contract only');
  const output = read(['debug', 'config']);
  let config;
  try { config = JSON.parse(output); }
  catch { throw new ContextError('OpenCode returned an invalid configuration response'); }
  return checkOpenCode(config, cwd);
}

function toolAction(tool, args) {
  switch (tool) {
    case 'read': return { kind: 'read', path: args.filePath };
    case 'write':
    case 'edit': return { kind: 'edit', paths: [args.filePath] };
    case 'bash': return { kind: 'command', command: args.command };
    case 'skill': return { kind: 'skill', skill: roleName(args.name) };
    case 'task': return { kind: 'spawn', children: [roleName(args.subagent_type)], resume: args.task_id };
    case 'todowrite': return { kind: 'inspect' };
    default: return { kind: 'unsupported' };
  }
}

function normalize({ tool, sessionID, args, directory, callID, kind = 'before' }) {
  return { kind, cwd: directory, session: sessionID, call: callID, action: toolAction(tool, args) };
}

export const opencode = {
  id: 'opencode', version: 'solo-opencode/1', normalize, canDelegate: true, environment, controlFiles, verify, predict: predictOpenCode,
  launch({ provider, model, effort }) {
    if (Boolean(provider) !== Boolean(model)) throw new ContextError('Set both the OpenCode provider and model ID, or inherit both');
    return ['opencode', ...(effort ? ['run', '--interactive', '--variant', effort] : []), ...(model ? ['--model', `${provider}/${model}`] : [])];
  },
  capabilities: {
    binding: 'operator', observedSettings: ['provider', 'model', 'effort'],
    nested: true, background: true, resume: true, interception: 'V1 plugin', questions: 'terminal', permissions: 'permission rules + plugin',
    isolatedPrediction: true, predictionRequires: 'OpenCode 1.19.6 with a dedicated provider configuration', dispatch: ['nested', 'central'],
    cancellation: 'operator', identity: 'session + parentID',
    completion: 'idle notification + operator evidence review', scheduling: 'supervised', delegatedDecisions: false,
  },
  guidance: 'Load solo-<skill> with skill. Use task with solo-<role> and a fresh session for independent work. Resume only a verified child using task_id.',
  files({ roles, plugin }) {
    const files = {
      '.opencode/plugins/solo.js': `export { createPlugin as default } from ${JSON.stringify(plugin)};\n`,
      '.opencode/opencode.json': JSON.stringify({ $schema: 'https://opencode.ai/config.json', permission }, null, 2),
    };
    for (const { role, description, prompt } of roles) {
      files[`.opencode/agents/solo-${role}.md`] = `---
description: ${JSON.stringify(description)}
mode: subagent
permission: ${JSON.stringify(rolePermissions(role))}
---

${prompt}
`;
    }
    return files;
  },
};

export async function createPlugin({ directory, client }) {
  const root = realpathSync(directory);
  const children = new Map();
  const problems = new Map();
  const run = (event) => handleEvent(root, opencode, { cwd: root, launch_id: process.env.SOLO_LAUNCH_ID, ...event });
  const register = async ({ sessionID, agent, model }) => {
    const role = roleName(agent);
    if (!role) return;
    if (children.has(sessionID)) {
      if (children.get(sessionID).role !== role) throw new ContextError('Cannot change a native child role');
      return;
    }
    const { data } = await client.session.get({ path: { id: sessionID } });
    if (!data?.parentID || data.id !== sessionID) throw new ContextError('Unverified OpenCode child session');
    run({ kind: 'start', session: data.parentID, agent: sessionID, role, model: model?.id ?? model?.modelID, provider: model?.providerID });
    children.set(sessionID, { parent: data.parentID, role });
  };
  return {
    'chat.message': register,
    'experimental.chat.system.transform': async ({ sessionID }, output) => {
      if (!sessionID) return;
      const { context } = run({ kind: 'context', session: sessionID });
      output.system.push(context);
      if (problems.has(sessionID)) output.system.push(problems.get(sessionID));
    },
    'chat.params': async ({ sessionID, agent, model, message }, params) => {
      await register({ sessionID, agent, model });
      const variant = message?.variant && Object.hasOwn(model.variants ?? {}, message.variant) ? message.variant : null;
      run({
        kind: 'inference', session: sessionID, model: model.api?.id ?? model.id, provider: model.providerID, effort: variant,
        inference: { variant, requested_model: model.id, temperature: params.temperature, top_p: params.topP, top_k: params.topK, max_output_tokens: params.maxOutputTokens },
      });
    },
    'tool.execute.before': async ({ tool, sessionID, callID }, { args }) => {
      if (tool === 'task' && args.task_id !== undefined) {
        const a = swarmState(root).byId(identity(opencode.id, args.task_id));
        if (!a || a.parent_id !== identity(opencode.id, sessionID) || a.agent_type !== roleName(args.subagent_type)) {
          throw new ContextError('Cannot resume a different parent or role');
        }
      }
      run(normalize({ tool, sessionID, callID, args, directory: root }));
    },
    'tool.execute.after': async ({ tool, sessionID, callID, args }) => {
      if (['edit', 'write'].includes(tool)) run(normalize({ kind: 'after', tool, sessionID, callID, args, directory: root }));
    },
    event: async ({ event }) => {
      if (event.type !== 'session.idle') return;
      const id = event.properties.sessionID;
      requireHost(root, opencode.id);
      const child = children.get(id);
      if (child) {
        run({ kind: 'finish', session: child.parent, agent: id, role: child.role });
        children.delete(id);
      }
      const { block } = run({ kind: 'stop', session: id });
      if (block) problems.set(id, block);
      else problems.delete(id);
    },
  };
}
