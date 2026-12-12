import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { adapters, adapterFor } from '../hosts/index.mjs';
import { artifacts, bundle, checkBundle, install } from '../hosts/install.mjs';
import { modelOptions } from '../hosts/launch.mjs';
import { skills } from '../hosts/catalog.mjs';
import { checkOpenCode, createPlugin } from '../hosts/opencode.mjs';
import { checkCodex } from '../hosts/codex-discovery.mjs';
import { workerSettings } from '../hosts/antigravity.mjs';
import isolatedPrediction from '../hosts/opencode-isolation.mjs';
import { predictOpenCode, predictionResult } from '../hosts/opencode-predict.mjs';
import { APPROVALS_FILE, OPERATION_LOG, PREDICTION_FILES, SWARM_FILE, appendOperationEvent, git, recordCheck } from '../runtime/solo-lib.mjs';
import { SOLO_AGENT_TYPES, appendLog, delegation, hostState, recordAgentStart, swarmState } from '../runtime/solo-ceo.mjs';
import { HOST_FILE, HOST_LOCK, HOST_NEXT } from '../runtime/solo-lib.mjs';
import { bindSession, endSession, handover, switchHost } from '../runtime/solo-handover.mjs';
import { handleEvent } from '../runtime/solo-policy.mjs';
import { predictWith, requestEnvelope } from '../runtime/solo-predict.mjs';
import * as openCodeConfig from './fixtures/opencode-config.mjs';

const repo = dirname(import.meta.dirname);
const roots = [];
const write = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const project = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'solo-host-')));
  roots.push(root);
  write(root, '.agent-dev/.keep', '');
  write(root, 'README.md', 'app');
  return root;
};
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const cli = (cwd, ...args) => spawnSync(process.execPath, [join(repo, 'bin/solo.mjs'), 'host', ...args], { cwd, encoding: 'utf8' });
const invoke = (root, host, event, input, location = Buffer.from(root).toString('base64url')) => {
  const args = host === 'claude' ? [join(repo, 'runtime/solo-hook.mjs'), event] :
    [join(repo, 'hosts/hook.mjs'), host, location, event];
  const r = spawnSync(process.execPath, args, { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, CLAUDE_PLUGIN_DATA: join(root, 'plugin-data') },
    input: JSON.stringify(input), encoding: 'utf8' });
  if (host === 'claude') {
    assert.ok([0, 2].includes(r.status), r.stderr);
    return { denied: r.status === 2, message: r.stderr || r.stdout };
  }
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  return { denied: out.decision === 'deny' || out.hookSpecificOutput?.permissionDecision === 'deny', message: r.stdout, out };
};

const session = 'native-1';
function native(root, provider) {
  const id = provider.id;
  if (id === 'claude') return async (kind, path, role = 'developer') => {
    const [tool_name, tool_input] = {
      read: ['Read', { file_path: path }], write: ['Write', { file_path: path, content: 'text' }], spawn: ['Agent', { subagent_type: 'solo:' + path }],
    }[kind];
    return invoke(root, id, 'pre-tool-use', { cwd: root, session_id: session, agent_id: 'a', agent_type: role, tool_name, tool_input });
  };
  if (id === 'codex') return async (kind, path) => {
    const [tool_name, tool_input] = {
      read: ['Bash', { command: `cat ${path}` }], write: ['apply_patch', { command: `*** Begin Patch\n*** Add File: ${path}\n+text\n*** End Patch` }],
      spawn: ['spawn_agent', { agent_type: 'solo_' + path.replaceAll('-', '_'), message: 'work' }],
    }[kind];
    return invoke(root, id, 'PreToolUse', { hook_event_name: 'PreToolUse', session_id: session, cwd: root, turn_id: 't1', tool_use_id: 'call1', tool_name, tool_input });
  };
  if (id === 'antigravity') return async (kind, path) => {
    const [name, args] = {
      read: ['read_file', { Path: join(root, path) }], write: ['write_file', { Path: join(root, path), Content: 'text' }],
      spawn: ['invoke_subagent', { Subagents: [{ Prompt: 'work', Role: path, TypeName: 'solo-' + path }] }],
    }[kind];
    return invoke(root, id, 'PreToolUse', { hookEventName: 'PreToolUse', cwd: root, workspacePaths: [root], conversationId: session, modelName: 'test',
      toolCall: { id: 'toolu_01', name, args }, stepIdx: 1 });
  };
  return async (kind, path) => {
    const plugin = await createPlugin({ directory: root });
    const [tool, args] = {
      read: ['read', { filePath: join(root, path) }], write: ['write', { filePath: join(root, path), content: 'text' }],
      spawn: ['task', { subagent_type: 'solo-' + path, description: 'work', prompt: 'work' }],
    }[kind];
    try {
      await plugin['tool.execute.before']({ tool, sessionID: session, callID: 'c1' }, { args });
      return { denied: false };
    } catch (e) { return { denied: true, message: e.message }; }
  };
}

const nestedDelegation = {
  ceo: ['cto', 'product-manager', 'researcher'],
  cto: ['tech-lead', 'reviewer', 'qa-engineer', 'product-analyst'],
  'product-manager': ['product-analyst', 'qa-lead', 'researcher'],
  'tech-lead': ['developer', 'reviewer', 'qa-engineer'],
  'product-analyst': [],
  'qa-lead': [],
  developer: [],
  reviewer: [],
  'qa-engineer': [],
  researcher: [],
  'platform-engineer': [],
};
const delegationByMode = {
  nested: nestedDelegation,
  central: { ...nestedDelegation, 'tech-lead': [] },
};

for (const adapter of adapters) describe(adapter.id, () => {
  test('declares the operational contract and uses one organization', () => {
    const c = adapter.capabilities;
    assert.equal(c.isolatedPrediction, Boolean(adapter.predict));
    for (const k of ['nested', 'background', 'resume', 'delegatedDecisions']) assert.equal(typeof c[k], 'boolean');
    for (const k of ['interception', 'questions', 'permissions', 'identity', 'cancellation', 'completion', 'scheduling']) assert.ok(c[k]);
    const nested = ['claude', 'opencode'].includes(adapter.id);
    assert.equal(c.nested, nested);
    assert.deepEqual(new Set(c.dispatch), new Set(nested ? ['nested', 'central'] : ['central']));
    for (const dispatch of c.dispatch) {
      const organization = delegationByMode[dispatch];
      for (const [role, allowed] of Object.entries(organization)) {
        for (const child of Object.keys(organization)) {
          assert.equal(delegation({ role, child, dispatch }).allowed, allowed.includes(child), `${dispatch} dispatch: ${role} → ${child}`);
        }
      }
    }
  });

  test('reads ordinary files, rejects protected writes, sealed reads and unauthorized children', async () => {
    const root = project();
    switchHost(root, adapter);
    const call = native(root, adapter);
    assert.equal((await call('read', 'README.md')).denied, false);
    for (const name of [APPROVALS_FILE, SWARM_FILE, HOST_FILE, PREDICTION_FILES[0]]) {
      assert.equal((await call('write', name)).denied, true, name);
    }
    write(root, PREDICTION_FILES[0], '');
    assert.equal((await call('read', PREDICTION_FILES[0])).denied, true);
    assert.equal((await call('spawn', 'developer')).denied, true);
    if (adapter.files) bindSession(root, adapter, session, 'cto');
    assert.equal((await call('spawn', 'tech-lead', 'cto')).denied, false);
    assert.equal((await call('spawn', 'cto', 'cto')).denied, true);
  });

  test('a different active host cannot use this integration', async () => {
    const root = project();
    switchHost(root, adapters.find((x) => x !== adapter));
    assert.equal((await native(root, adapter)('read', 'README.md')).denied, true);
  });

  if (!adapter.files) return;

  test('native skills preserve canonical role bodies and local links, with no vendor model selection', () => {
    const files = artifacts(adapter, project());
    for (const [name, meta] of Object.entries(skills)) {
      const dir = `.agents/skills/solo-${name}`;
      const body = files[`${dir}/SKILL.md`];
      if (meta.role) assert.ok(body.includes(meta.role));
      for (const [, path] of body.matchAll(/\]\(((?:references|scripts|assets)\/[^)]+)\)/g)) assert.ok(files[`${dir}/${path}`], path);
      if (meta.userOnly) assert.match(files[`${dir}/agents/openai.yaml`], /allow_implicit_invocation: false/);
    }
    const agents = Object.keys(files).filter((k) => /^\.[\w]+\/agents\/solo-?.*\.(md|toml)$/.test(k));
    assert.equal(agents.length, SOLO_AGENT_TYPES.length + Number(adapter.id === 'antigravity'));
    for (const file of agents) assert.doesNotMatch(files[file], /(?:opus|gpt-|gemini-|sonnet)/i);
  });

  test('a bound drafter can propose a new decision but cannot replace or widen authority', async () => {
    const root = project();
    switchHost(root, adapter);
    const call = native(root, adapter);
    const name = '.agent-dev/decisions/D-0001.md';
    assert.equal((await call('write', name)).denied, true);
    bindSession(root, adapter, session, 'product-analyst');
    assert.equal((await call('write', name)).denied, false);
    write(root, name, 'existing');
    assert.equal((await call('write', name)).denied, true);
    linkSync(join(root, name), join(root, 'alias'));
    assert.equal((await call('read', 'alias')).denied, true);
    assert.equal((await call('write', '.agent-dev/interop/service.yaml')).denied, true);
    assert.equal((await call('spawn', 'researcher')).denied, true);
    assert.throws(() => bindSession(root, adapter, session, 'ceo'), /fresh/);
    assert.throws(() => handleEvent(root, adapter, { kind: 'before', cwd: root, session, action: { kind: 'command', command: 'solo validate && solo approve' } }), /read-only/);
    assert.throws(() => handleEvent(root, adapter, { kind: 'before', cwd: root, session, action: { kind: 'unsupported' } }), /Unsupported/);
  });

  test('unavailable isolation records a failure without falling back', async () => {
    const payload = { options: [{ id: 'one' }] };
    for (const transport of ['host', 'claude']) {
      const { record } = await predictWith('ceo', { transport, model: 'pinned', timeout_seconds: 1 }, requestEnvelope('hash', payload), payload, 'hash', adapter);
      assert.equal(record.status, 'unavailable');
      assert.equal(record.harness.host, adapter.id);
      assert.equal(record.selected, undefined);
    }
  });
});

test('native tool payloads fail closed on missing identity, workspace mismatch and multi-target edits', () => {
  const root = project();
  const codex = adapterFor('codex');
  switchHost(root, codex);
  bindSession(root, codex, session, 'product-manager');
  const input = { cwd: root, session_id: session, hook_event_name: 'PreToolUse', tool_name: 'apply_patch',
    tool_input: { command: '*** Begin Patch\n*** Add File: .agent-dev/mission.md\n+a\n*** Update File: README.md\n*** Move to: .agent-dev/approvals.jsonl\n*** End Patch' } };
  assert.ok(invoke(root, 'codex', 'PreToolUse', input).denied);
  assert.ok(invoke(root, 'codex', 'PreToolUse', { ...input, agent_id: 'worker', tool_name: 'spawn_agent', tool_input: { agent_type: 'solo_qa_lead' } }).denied);
  assert.ok(invoke(root, 'codex', 'PreToolUse', {}).denied);
  endSession(root, 'codex:' + session);
  switchHost(root, adapterFor('antigravity'));
  assert.ok(invoke(root, 'antigravity', 'PreToolUse', { cwd: root, hookEventName: 'PreToolUse', workspacePaths: [root, repo] }).denied);
});

test('native context and stop events use shared validation without an endless continuation', () => {
  for (const id of ['codex', 'antigravity']) {
    const root = project();
    switchHost(root, adapterFor(id));
    const call = (event, retry) => invoke(root, id, event, id === 'codex'
      ? { cwd: root, hook_event_name: event, session_id: session, model: 'test', stop_hook_active: retry }
      : { cwd: root, hookEventName: event, workspacePaths: [root], conversationId: session, modelName: 'test', fullyIdle: true, terminationReason: 'NO_TOOL_CALL', continuationActive: retry });
    assert.match(call('SessionStart').message, /solo-ceo/);
    write(root, APPROVALS_FILE, 'malformed');
    assert.match(call('Stop', false).message, /failed validation/);
    assert.doesNotMatch(call('Stop', true).message, /failed validation/);
  }
});

test('OpenCode plugin loads, attributes child sessions, checks resumes and preserves inference settings', async () => {
  const root = project();
  const adapter = adapterFor('opencode');
  install(root, adapter);
  switchHost(root, adapter);
  bindSession(root, adapter, session, 'cto');
  const { default: init } = await import(pathToFileURL(join(root, '.opencode/plugins/solo.js')));
  const plugin = await init({ directory: root, client: { session: { get: async () => ({ data: { id: 'lead', parentID: session } }) } } });
  const params = { temperature: 0.3, topP: 0.9, options: { secret: 'private' } };
  await plugin['chat.params']({ agent: 'solo-tech-lead', sessionID: 'lead', model: { id: 'm', providerID: 'local' } }, params);
  const log = readFileSync(join(root, SWARM_FILE), 'utf8');
  assert.match(log, /"provider":"local"/);
  assert.match(log, /"temperature":0.3/);
  assert.doesNotMatch(log, /private/);
  assert.equal(swarmState(root).byId('opencode:lead').parent_id, 'opencode:' + session);
  const resume = (subagent_type) => plugin['tool.execute.before']({ sessionID: session, tool: 'task' }, { args: { task_id: 'lead', subagent_type } });
  await resume('solo-tech-lead');
  await assert.rejects(resume('solo-reviewer'), /different parent or role/);
  await plugin.event({ event: { type: 'session.idle', properties: { sessionID: 'lead' } } });
  assert.ok(swarmState(root).byId('opencode:lead').stopped_at);
});

test('host changes keep the same ledger and refuse open, interrupted or corrupt work', () => {
  const root = project();
  const approve = spawnSync(process.execPath, [join(repo, 'bin/solo.mjs'), 'approve', '--kind', 'decision', '--target', 'D-1', '--by', 'tester'], { cwd: root });
  assert.equal(approve.status, 0);
  const ledger = readFileSync(join(root, APPROVALS_FILE), 'utf8');
  for (const adapter of adapters) {
    switchHost(root, adapter);
    assert.equal(hostState(root).host, adapter.id);
    assert.equal(readFileSync(join(root, APPROVALS_FILE), 'utf8'), ledger);
  }
  bindSession(root, adapterFor('antigravity'), session, 'reviewer');
  assert.throws(() => switchHost(root, adapters[0]), /unbind/);
  endSession(root, 'antigravity:' + session);
  write(root, OPERATION_LOG, JSON.stringify({ event: 'assigned', timestamp: new Date().toISOString(), role: 'review', assignment: 'W-1', item: 'B-1' }) + '\n');
  assert.match(handover(root).blockers.join(' '), /W-1/);
  write(root, OPERATION_LOG, '{');
  assert.throws(() => switchHost(root, adapters[0]));
  write(root, HOST_LOCK, 'interrupted');
  assert.throws(() => switchHost(root, adapters[0]), /EEXIST/);
  assert.equal(hostState(root).host, 'antigravity');
  assert.notEqual(cli(root, 'present', 'D-0001').status, 0);
});

test('coexisting installs update idempotently and preserve unmanaged files, links and edits', () => {
  const root = project();
  const codex = adapterFor('codex');
  const ag = adapterFor('antigravity');
  write(root, '.codex/config.toml', 'existing');
  assert.throws(() => install(root, codex), /unmanaged/);
  assert.equal(existsSync(join(root, '.codex/hooks.json')), false);
  rmSync(join(root, '.codex/config.toml'));
  install(root, codex);
  assert.equal(install(root, codex).changed, 0);
  install(root, ag);
  install(root, codex, 'remove');
  assert.ok(existsSync(join(root, '.agents/skills/solo-ceo/SKILL.md')));
  write(root, '.agents/agents/solo-cto.md', 'edited');
  assert.throws(() => install(root, ag, 'check'), /edited/);
  assert.throws(() => install(root, ag, 'remove'), /edited/);
  assert.equal(readFileSync(join(root, '.agents/agents/solo-cto.md'), 'utf8'), 'edited');
});

test('managed paths stay local in Git, with exact rules and reversible removal', () => {
  const root = project();
  git(root, ['init', '-q']);
  const exclude = '.git/info/exclude';
  write(root, exclude, 'keep.me\n/.codex/hooks.json\n');
  const adapter = adapterFor('codex');
  assert.ok(install(root, adapter).changed);
  assert.equal(install(root, adapter).changed, 0);
  const selected = cli(root, 'switch', adapter.id);
  assert.equal(selected.status, 0, selected.stderr);
  assert.equal(install(root, adapter).changed, 0);
  const untracked = () => git(root, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean).sort();
  write(root, '.codex/notes.md', 'local content');
  write(root, '.agents/skills/solo-ceo/user.md', 'unrelated content');
  assert.deepEqual(untracked(), ['.agent-dev/.keep', '.agents/skills/solo-ceo/user.md', '.codex/notes.md', 'README.md']);
  assert.equal(cli(root, 'switch', 'claude').status, 0);
  install(root, adapter, 'remove');
  assert.equal(readFileSync(join(root, exclude), 'utf8'), ['keep.me', '/.codex/hooks.json', ...[HOST_FILE, HOST_LOCK, HOST_NEXT].map((s) => '/' + s), ''].join('\n'));
  assert.equal(readFileSync(join(root, '.codex/notes.md'), 'utf8'), 'local content');
  git(root, ['add', '--force', HOST_FILE]);
  assert.match(cli(root, 'switch', 'claude').stderr, /tracked by Git/);
});

test('a project cannot activate a missing or stale guarded integration', () => {
  const root = project();
  const command = () => cli(root, 'switch', 'codex');
  assert.notEqual(command().status, 0);
  install(root, adapterFor('codex'));
  write(root, '.codex/hooks.json', '{}');
  assert.notEqual(command().status, 0);
  assert.equal(hostState(root).host, null);
});

test('generated Codex sandbox denies Git, sealed project state and sealed worktree state', () => {
  const toml = artifacts(adapterFor('codex'), project())['.codex/config.toml'];
  const [defaults, ...sections] = toml.split(/(?=^\[)/m);
  assert.match(defaults, /^approval_policy\s*=\s*"never"$/m);
  assert.match(defaults, /^default_permissions\s*=\s*"solo"$/m);
  const profile = sections.find((s) => s.startsWith('[permissions.solo]'));
  assert.match(profile, /^extends\s*=\s*":read-only"$/m);
  const workspace = sections.find((s) => s.startsWith('[permissions.solo.filesystem.":workspace_roots"]'));
  assert.ok(workspace, 'missing workspace rules for the solo profile');
  const rules = workspace.split('\n').slice(1).map((line) => line.trim().replace(/\s*=\s*/, ' = ')).filter(Boolean);
  assert.deepEqual(rules.sort(), [
    '".agent-dev/ceo" = "deny"',
    '".agent-dev/worktrees/*/.agent-dev/ceo" = "deny"',
    '".git" = "deny"',
  ]);
});

test('effective Codex configuration rejects untrusted, changed and asynchronous hooks or a shadowed profile', () => {
  const root = project();
  const files = artifacts(adapterFor('codex'), root);
  const sourcePath = join(root, '.codex/hooks.json');
  write(root, '.codex/hooks.json', files['.codex/hooks.json']);
  const hooks = Object.entries(JSON.parse(files['.codex/hooks.json']).hooks).map(([name, rules]) => ({
    sourcePath, command: rules[0].hooks[0].command, eventName: name[0].toLowerCase() + name.slice(1), enabled: true, trustStatus: 'trusted',
  }));
  const workspace = { '.agent-dev/ceo': 'deny', '.git': 'deny', '.agent-dev/worktrees/*/.agent-dev/ceo': 'deny' };
  const config = {
    default_permissions: 'solo', approval_policy: 'never', agents: { enabled: false },
    permissions: { solo: { extends: ':read-only', filesystem: { ':workspace_roots': workspace } } },
  };
  const available = Object.keys(skills).map((name) => ({
    name: 'solo-' + name, enabled: true, path: join(root, '.agents/skills/solo-' + name, 'SKILL.md'),
  }));
  const check = () => checkCodex({ hooks: { hooks }, skills: { skills: available }, config }, root, []);
  assert.equal(check().trusted_hooks, 7);
  for (const change of [{ enabled: false }, { trustStatus: 'untrusted' }, { command: 'different' }, { async: true }]) {
    const original = hooks[0];
    hooks[0] = { ...original, ...change };
    assert.throws(check, /trusted/);
    hooks[0] = original;
  }
  config.sandbox_mode = 'workspace-write';
  assert.throws(check, /sandbox/);
  delete config.sandbox_mode;
  delete workspace['.agent-dev/ceo'];
  assert.throws(check, /sandbox/);
  workspace['.agent-dev/ceo'] = 'deny';
  workspace['.agent-dev'] = 'write';
  assert.throws(check, /sandbox/);
});

test('generated OpenCode native permissions deny shell access, unowned edits and sealed reads', () => {
  const files = artifacts(adapterFor('opencode'), project());
  const { permission } = JSON.parse(files['.opencode/opencode.json']);
  assert.equal(permission.bash, 'deny');
  assert.equal(permission.external_directory, 'deny');
  assert.equal(permission.edit['*'], 'deny');
  assert.equal(permission.edit['.agent-dev/worktrees/*/**'], 'ask');
  assert.equal(permission.read['.agent-dev/ceo/**'], 'deny');
  assert.equal(JSON.stringify(permission, null, 2), JSON.stringify(openCodeConfig.permission, null, 2));
  for (const [name, expected] of Object.entries(openCodeConfig.agent)) {
    const body = files[`.opencode/agents/${name}.md`];
    assert.match(body, /^mode: subagent$/m);
    const policy = JSON.parse(body.match(/^permission: (.+)$/m)[1]);
    assert.equal(JSON.stringify(policy, null, 2), JSON.stringify(expected.permission, null, 2), name);
  }
});

test('OpenCode native permissions require a verified plugin and restricted roles', () => {
  const root = project();
  const agent = structuredClone(openCodeConfig.agent);
  const permission = structuredClone(openCodeConfig.permission);
  const config = { agent, permission, plugin: [pathToFileURL(join(root, '.opencode/plugins/solo.js')).href] };
  assert.equal(checkOpenCode(config, root).agents, 9);
  assert.throws(() => checkOpenCode({ ...config, plugin: [] }, root), /plugin/);
  agent.build = { permission: { bash: 'allow' } };
  assert.throws(() => checkOpenCode(config, root), /overrides/);
  delete agent.build;
  agent['solo-reviewer'].permission.task['solo-developer'] = 'allow';
  assert.throws(() => checkOpenCode(config, root), /unrestricted/);
  delete agent['solo-reviewer'].permission.task['solo-developer'];
  agent['solo-reviewer'].permission.edit = 'allow';
  assert.throws(() => checkOpenCode(config, root), /unrestricted/);
  agent['solo-reviewer'].permission.edit = 'deny';
  permission.bash = 'ask';
  assert.throws(() => checkOpenCode(config, root), /permissions/);
  permission.bash = 'allow';
  assert.throws(() => checkOpenCode(config, root), /permissions/);
});

test('Antigravity worker permissions protect absolute state paths and retain existing restrictions', () => {
  const root = project();
  const home = project();
  write(home, '.gemini/antigravity-cli/settings.json', JSON.stringify({
    permissions: { allow: ['command(*)'], deny: ['read_file(/private)'], ask: ['read_url(example.com)'] },
  }));
  const wt = join(root, '.agent-dev/worktrees/B-001');
  mkdirSync(wt, { recursive: true });
  const { permissions, toolPermission } = workerSettings(root, home);
  assert.equal(toolPermission, 'strict');
  assert.ok(permissions.ask.includes('read_url(example.com)'));
  assert.ok(permissions.deny.includes('read_file(/private)'));
  assert.ok(permissions.deny.includes('command(*)'));
  assert.equal(permissions.allow, undefined);
  for (const dir of [root, wt]) {
    assert.ok(permissions.deny.includes('write_file(' + join(dir, APPROVALS_FILE) + ')'));
    assert.ok(permissions.deny.includes('read_file(' + join(dir, '.agent-dev/ceo') + ')'));
  }
});

test('an interrupted installation cannot partly replace a working installation or erase a preexisting temporary file', () => {
  const root = project();
  const codex = adapterFor('codex');
  const ag = adapterFor('antigravity');
  install(root, codex);
  const manifest = join(root, '.agents/solofactory.json');
  const before = readFileSync(manifest, 'utf8');
  writeFileSync(manifest + '.solo-new', 'preserve');
  assert.throws(() => install(root, ag), /EEXIST/);
  assert.equal(readFileSync(manifest + '.solo-new', 'utf8'), 'preserve');
  assert.equal(readFileSync(manifest, 'utf8'), before);
  assert.equal(existsSync(join(root, '.agents/hooks.json')), false);
  assert.equal(existsSync(join(root, '.agents/hooks.json.solo-new')), false);
  assert.deepEqual(install(root, codex, 'check').hosts, ['codex']);
});

test('model mappings are explicit and preserve provider, model and inference settings', () => {
  const request = modelOptions({ effort: { model_id: 'chosen', provider: 'local', native_setting: 'deep', mapping_evidence_ref: 'evidence' } });
  assert.throws(() => modelOptions({ effort: { native_setting: 'high' } }), /mapping/);
  assert.throws(() => modelOptions({ effort: { model_id: '--disable-guards' } }), /Invalid/);
  for (const adapter of adapters) {
    const inherited = adapter.launch(modelOptions(), []);
    assert.ok(!inherited.includes('--model'));
    if (['claude', 'antigravity'].includes(adapter.id)) assert.throws(() => adapter.launch(request, []), /provider/);
    const args = adapter.launch({ ...request, provider: ['opencode', 'codex'].includes(adapter.id) ? request.provider : null }, []);
    assert.ok(args.some((a) => a.includes('chosen')));
    assert.ok(args.some((a) => a.includes('deep')));
    if (adapter.id === 'codex') {
      assert.ok(args.includes('agents.enabled=false'));
      assert.ok(args.includes('approval_policy="never"'));
      assert.ok(args.includes('permissions.solo.extends=":read-only"'));
      assert.ok(args.includes('model_provider="local"'));
    }
    if (adapter.id === 'opencode') {
      assert.ok(args.includes('local/chosen'));
      assert.throws(() => adapter.launch({ model: 'chosen' }), /both/);
    }
    if (adapter.id === 'antigravity') assert.deepEqual(JSON.parse(args[args.indexOf('--settings') + 1]), { toolPermission: 'strict' });
  }
});

test('native model pins and HTTP failures never turn into substitute predictions', async (t) => {
  const adapter = adapterFor('opencode');
  const payload = { options: [{ id: 'one' }] };
  const body = requestEnvelope('hash', payload);
  const config = { transport: 'http', url: 'https://predict.invalid', timeout_seconds: 1, provider: 'test', model_id: 'local' };
  const answer = { selected: 'one', model: { id: 'local', version: 'v1' }, provider: 'test', config: { temperature: 0.1 } };
  let reply = () => Response.json(answer);
  const fetch = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, config.url);
    assert.equal(opts.body, body);
    assert.equal(opts.method, 'POST');
    return reply();
  });
  const result = async (overrides = {}) => (await predictWith('external', { ...config, ...overrides }, body, payload, 'hash', adapter)).record;
  assert.equal((await result({ host: 'codex' })).status, 'incompatible');
  assert.equal(fetch.mock.callCount(), 0);
  const first = await result();
  assert.equal(first.status, 'ok');
  assert.equal(first.execution.inference.temperature, 0.1);
  assert.equal((await result({ provider: 'different' })).status, 'incompatible');
  assert.equal((await result({ model_id: 'different' })).status, 'incompatible');
  reply = () => Response.json({ ...answer, config: { temperature: 0.2 } });
  assert.notEqual((await result()).cohort, first.cohort);
  reply = () => Response.json({ ...answer, config: { provider: 'other' } });
  assert.equal((await result()).status, 'invalid');
  reply = () => Response.json(answer, { status: 503 });
  assert.equal((await result()).status, 'unavailable');
  reply = () => ({ text: async () => { throw new DOMException('timeout', 'TimeoutError'); } });
  assert.equal((await result()).status, 'timeout');
});

test('OpenCode isolated prediction rejects history, tool calls, extra turns, cross-session calls and changed identity', async (t) => {
  const home = project();
  const original = process.env.HOME;
  process.env.HOME = home;
  t.after(() => { if (original === undefined) delete process.env.HOME; else process.env.HOME = original; });
  const request = { provider: 'p', model: 'm', id: 'm', nonce: 'once', body: 'frozen', variant: null, system: 'prediction only' };
  write(home, 'request.json', JSON.stringify(request));
  const hooks = await isolatedPrediction();
  const messages = [{ info: { role: 'user' }, parts: [{ type: 'text', text: 'once' }] }];
  const send = (input) => hooks['experimental.chat.messages.transform']({}, { messages: input });
  await assert.rejects(send([...messages, ...messages]), /context/);
  await assert.rejects(send([{ info: { role: 'user' }, parts: [{ type: 'file' }] }]), /context/);
  await send(messages);
  assert.equal(messages[0].parts[0].text, 'frozen');
  await assert.rejects(send(messages), /context/);
  const model = { providerID: 'p', id: 'm', api: { id: 'm' } };
  const output = { system: ['system', 'secret'] };
  await assert.rejects(hooks['experimental.chat.system.transform']({ sessionID: 's', model: { ...model, providerID: 'q' } }, output), /model/);
  await hooks['experimental.chat.system.transform']({ sessionID: 's', model }, output);
  assert.deepEqual(output.system, [request.system]);
  const params = (sessionID) => hooks['chat.params']({ sessionID, model, agent: 'solo-predict', message: {} }, { temperature: 0.1 });
  await assert.rejects(params('other'), /settings/);
  await assert.rejects(hooks['tool.execute.before'](), /disabled/);
  await params('s');
  await assert.rejects(params('s'), /EEXIST/);
  const observed = JSON.parse(readFileSync(join(home, 'observed.json')));
  const events = ['step_start', 'text', 'step_finish'].map((type) => ({
    type, sessionID: 's', part: { messageID: 'result', reason: 'stop', text: JSON.stringify({ selected: 'b' }) },
  }));
  const decode = (rows, telemetry = observed) => predictionResult(rows.map((e) => JSON.stringify(e)).join('\n'), telemetry, request, 'digest');
  const result = decode(events);
  assert.equal(result.response.selected, 'b');
  assert.equal(result.response.config.temperature, 0.1);
  assert.doesNotMatch(result.input.serialized, /secret/);
  assert.equal(decode([...events, ...events]).status, 'unavailable');
  assert.equal(decode(events, { ...observed, model: 'changed' }).status, 'unavailable');
  assert.equal(decode(events, { ...observed, session: 'other' }).status, 'unavailable');
  assert.equal(decode([events[0], { type: 'tool_use' }, events[2]]).status, 'unavailable');
});

test('OpenCode predictor ignores operational provider files, plugins and inline credentials', async () => {
  const root = project();
  const file = join(root, 'provider.json');
  const select = (config) => {
    writeFileSync(file, JSON.stringify(config));
    return predictOpenCode({ model: 'm', provider: 'p' }, '{}', {}, 1000, { program: 'absent', variables: { SOLO_OPENCODE_PREDICT_CONFIG: file } });
  };
  const options = { baseURL: 'http://127.0.0.1/api' };
  const base = { npm: '@ai-sdk/openai-compatible', options, models: { m: { name: 'model' } } };
  for (const config of [
    { provider: { p: base }, plugin: ['untrusted'] }, { provider: { p: { ...base, npm: 'other' } } },
    { provider: { p: { ...base, options: { ...options, apiKey: 'secret' } } } },
    { provider: { p: { ...base, options: { ...options, apiKey: '{env:OPENCODE_SESSION_ID}' } } } },
    { provider: { p: { ...base, name: '{file:private}' } } },
  ]) {
    const r = await select(config);
    assert.equal(r.status, 'unavailable');
    assert.match(r.errors[0], /dedicated/);
  }
});

test('interrupted transitions, malformed bindings and unsafe links stay closed', () => {
  const root = project();
  const adapter = adapterFor('codex');
  switchHost(root, adapter);
  write(root, HOST_NEXT, '{}');
  assert.match(handover(root).blockers.join(' '), /interrupted/);
  assert.throws(() => bindSession(root, adapter, session, 'cto'), /Interrupted/);
  assert.equal(existsSync(join(root, HOST_LOCK)), false);
  rmSync(join(root, HOST_NEXT));
  write(root, HOST_FILE, '{"host":"codex","sessions":[{"id":"opencode:wrong","role":"cto","assignment":null}]}');
  assert.throws(() => hostState(root), /Invalid/);
  write(root, HOST_FILE, '{"host":"codex","sessions":[{"id":"codex:spoof","role":"cto","assignment":null}]}');
  const action = { kind: 'spawn', children: ['reviewer'] };
  assert.throws(() => handleEvent(root, adapter, { kind: 'before', cwd: root, session: 'spoof', action }), /binding/);
  const outside = project();
  symlinkSync(outside, join(root, '.codex'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => install(root, adapter), /Unsafe/);
  assert.equal(existsSync(join(outside, 'hooks.json')), false);
  symlinkSync(outside, join(root, 'alias'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => handleEvent(root, adapter, { kind: 'before', cwd: root, session, action: { kind: 'read', path: 'alias/README.md' } }), /Links/);
});

test('changing host during a Claude command cannot suppress ledger restoration or reveal sealed results', () => {
  const root = project();
  const command = { tool_name: 'Bash', tool_use_id: 'changed-selector', tool_input: { command: 'npm test' } };
  write(root, APPROVALS_FILE, 'original\n');
  write(root, PREDICTION_FILES[0], 'sealed-forecast\n');
  linkSync(join(root, PREDICTION_FILES[0]), join(root, 'alias'));
  assert.ok(invoke(root, 'claude', 'pre-tool-use', { tool_name: 'Read', tool_input: { file_path: 'alias' } }).denied);
  assert.ok(invoke(root, 'claude', 'pre-tool-use', command).denied);
  rmSync(join(root, 'alias'));
  assert.equal(invoke(root, 'claude', 'pre-tool-use', command).denied, false);
  write(root, APPROVALS_FILE, 'forged\n');
  write(root, HOST_FILE, '{"host":"codex","sessions":[]}');
  write(root, HOST_LOCK, 'fake');
  write(root, PREDICTION_FILES[0], 'sealed-forecast\nforged-forecast\n');
  const post = invoke(root, 'claude', 'post-tool-use', command);
  assert.equal(post.denied, true);
  assert.match(post.message, /restored/);
  assert.doesNotMatch(post.message, /sealed-forecast|forged-forecast/);
  assert.equal(existsSync(join(root, HOST_FILE)), false);
  assert.equal(existsSync(join(root, HOST_LOCK)), false);
  assert.equal(readFileSync(join(root, APPROVALS_FILE), 'utf8'), 'original\n');
  assert.equal(readFileSync(join(root, PREDICTION_FILES[0]), 'utf8'), 'sealed-forecast\n');
});

test('runtime logs and evidence cannot follow links into protected records', () => {
  const root = project();
  const ledger = join(root, APPROVALS_FILE);
  write(root, APPROVALS_FILE, 'original\n');
  for (const rel of [SWARM_FILE, OPERATION_LOG, '.agent-dev/runs/one/events.jsonl']) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    linkSync(ledger, join(root, rel));
  }
  assert.throws(() => appendLog(root, SWARM_FILE, {}), /Unsafe runtime file/);
  assert.throws(() => appendOperationEvent(root, {}), /Unsafe runtime file/);
  const check = () => recordCheck(root, { runId: 'one', check: 'example', command: [process.execPath, '--version'] });
  assert.throws(check, /Unsafe runtime file/);
  assert.equal(readFileSync(ledger, 'utf8'), 'original\n');
  assert.equal(existsSync(join(root, '.agent-dev/evidence')), false);
});

test('Claude post-hook refuses to follow a replaced state directory and restores unrelated records', () => {
  const root = project();
  const outside = project();
  const command = { tool_name: 'Bash', tool_use_id: 'changed-dir', tool_input: { command: 'npm test' } };
  write(root, APPROVALS_FILE, 'original\n');
  write(root, SWARM_FILE, 'private\n');
  const external = join(outside, 'swarm.jsonl');
  writeFileSync(external, 'untouched\n');
  assert.equal(invoke(root, 'claude', 'pre-tool-use', command).denied, false);
  write(root, APPROVALS_FILE, 'edited\n');
  const ceo = dirname(join(root, SWARM_FILE));
  renameSync(ceo, ceo + '-original');
  symlinkSync(outside, ceo, process.platform === 'win32' ? 'junction' : 'dir');
  const post = invoke(root, 'claude', 'post-tool-use', command);
  assert.equal(post.denied, true);
  assert.match(post.message, /retained snapshot/);
  assert.equal(readFileSync(external, 'utf8'), 'untouched\n');
  assert.equal(readFileSync(join(root, APPROVALS_FILE), 'utf8'), 'original\n');
});

test('Antigravity bundles check all files and scope global hooks to a selected project', () => {
  const root = project();
  const unmanaged = project();
  rmSync(join(unmanaged, '.agent-dev'), { recursive: true });
  const adapter = adapterFor('antigravity');
  const dir = join(unmanaged, 'plugin');
  const created = bundle(adapter, dir);
  assert.equal(checkBundle(adapter, dir).checked, created.files);
  assert.throws(() => bundle(adapter, dir), /EEXIST/);
  assert.match(readFileSync(join(dir, 'agents/solo-ceo.md'), 'utf8'), /\.\.\/skills\/solo-ceo\/references\/host.md/);
  write(dir, 'hooks.json', '{}');
  assert.throws(() => checkBundle(adapter, dir), /hooks.json/);
  const call = (event, ...workspacePaths) => invoke(root, adapter.id, event, {
    hookEventName: event, conversationId: session, modelName: 'm', cwd: workspacePaths[0], workspacePaths,
    toolCall: { id: 'tc', name: 'write_file', args: { Path: join(root, APPROVALS_FILE) } },
  }, 'workspace').out;
  assert.deepEqual(call('SessionStart', unmanaged), {});
  assert.deepEqual(call('PreToolUse', unmanaged), { decision: 'allow' });
  assert.equal(existsSync(join(unmanaged, '.agent-dev')), false);
  const nested = join(root, 'child');
  mkdirSync(nested);
  assert.equal(call('PreInvocation', nested).terminationBehavior, 'terminate');
  assert.equal(call('PreInvocation', root, unmanaged).terminationBehavior, 'terminate');
  switchHost(root, adapterFor('codex'));
  assert.equal(call('PreInvocation', root).terminationBehavior, 'terminate');
  switchHost(root, adapter);
  assert.match(JSON.stringify(call('SessionStart', root)), /Read-only/);
  assert.deepEqual(call('PreInvocation', root), {});
  bindSession(root, adapter, session, 'cto');
  assert.match(JSON.stringify(call('PreInvocation', root)), /Bound role cto/);
  assert.deepEqual(call('PreInvocation', root), {});
  assert.equal(call('PreToolUse', root).decision, 'deny');
});

test('unpaired starts require an explicit stop and cannot be paired after cancellation', () => {
  const root = project();
  const request = { event: 'spawn-requested', parent_id: 'parent', child_type: 'tech-lead' };
  appendLog(root, SWARM_FILE, request);
  assert.throws(() => switchHost(root, adapterFor('codex')), /request:0/);
  endSession(root, 'request:0');
  assert.throws(() => endSession(root, 'request:0'), /Unknown/);
  appendLog(root, SWARM_FILE, { ...request, parent_id: 'new-parent' });
  recordAgentStart(root, { agentId: 'native', agentType: 'solo:tech-lead' });
  assert.equal(swarmState(root).byId('native').parent_id, 'new-parent');
  assert.deepEqual(swarmState(root).pending, []);
  endSession(root, 'native');
  switchHost(root, adapterFor('codex'));
});

test('Codex child requests cannot fork, impersonate the parent, or switch roles', () => {
  const root = project();
  const adapter = adapterFor('codex');
  switchHost(root, adapter);
  bindSession(root, adapter, session, 'cto');
  const spawn = (args) => invoke(root, 'codex', 'PreToolUse', {
    hook_event_name: 'PreToolUse', session_id: session, cwd: root, tool_name: 'spawn_agent', tool_input: { agent_type: 'solo_reviewer', ...args },
  });
  assert.ok(spawn({ fork_context: true }).denied);
  assert.ok(spawn({ fork_turns: 'all' }).denied);
  const child = { cwd: root, session_id: session, hook_event_name: 'SubagentStart', agent_id: 'worker', agent_type: 'solo_reviewer' };
  invoke(root, 'codex', 'SubagentStart', child);
  assert.equal(swarmState(root).byId('codex:worker').parent_id, 'codex:' + session);
  assert.ok(spawn({}).denied);
  assert.throws(() => endSession(root, 'codex:' + session), /child stops/);
  assert.throws(() => handleEvent(root, adapter, adapter.normalize({ ...child, agent_type: 'solo_cto' })), /identity/);
  invoke(root, 'codex', 'SubagentStop', { ...child, hook_event_name: 'SubagentStop', last_assistant_message: 'Reviewed' });
  assert.equal(spawn({}).denied, false);
});

test('Antigravity asks for review on otherwise authorized delegation and rejects daemon and sandbox escapes', () => {
  const root = project();
  const adapter = adapterFor('antigravity');
  switchHost(root, adapter);
  bindSession(root, adapter, session, 'cto');
  const call = (name, args) => invoke(root, 'antigravity', 'PreToolUse', {
    cwd: root, workspacePaths: [root], hookEventName: 'PreToolUse', conversationId: session, toolCall: { name, args },
  }).out;
  const agent = { TypeName: 'solo-reviewer', Prompt: 'Review', Role: 'reviewer' };
  assert.equal(call('invoke_subagent', { Subagents: [agent] }).decision, 'force_ask');
  assert.equal(call('invoke_subagent', { Subagents: [agent, { ...agent, TypeName: 'self' }] }).decision, 'deny');
  for (const key of ['BypassSandbox', 'IsDaemon']) assert.equal(call('run_command', { CommandLine: 'cat README.md', [key]: true }).decision, 'deny');
  assert.equal(call('define_subagent', { name: 'solo-reviewer' }).decision, 'deny');
});

const swarmCommand = (root, ...args) => spawnSync(process.execPath, [
  join(repo, 'skills/ceo/scripts/solo-check.mjs'), 'swarm', ...args, '--json',
], { cwd: root, encoding: 'utf8' });

for (const adapter of adapters) {
  test(`${adapter.id} skills track separate managers without native hooks or authority`, () => {
    const root = project();
    const id = (name) => `${adapter.id}:${name}`;
    const run = (...args) => {
      const result = swarmCommand(root, ...args);
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    };
    run('start', id('main'), 'ceo');
    for (const role of ['cto', 'product-manager']) {
      run('start', id(role), role, id('main'));
      const agent = run('--agent', id(role));
      assert.equal(agent.parent_id, id('main'));
      assert.equal(agent.agent_type, role);
      assert.equal(agent.source, 'reported');
    }
    run('start', id('lead'), 'tech-lead', id('cto'));
    run('start', id('dev'), 'developer', id('lead'));
    run('start', id('qa'), 'qa-lead', id('product-manager'));
    assert.equal(run().length, 6);
    assert.deepEqual(swarmState(root).agents, []);
    assert.deepEqual(hostState(root).sessions, []);
    assert.throws(() => switchHost(root, adapter), /swarm stop/);
    for (const name of ['dev', 'lead', 'qa', 'cto', 'product-manager', 'main']) run('stop', id(name));
    assert.ok(run().every((a) => a.stopped_at));
    switchHost(root, adapter);
  });

  if (adapter.files) test(`${adapter.id} reports under a bound manager confer no native authority`, () => {
    const root = project();
    switchHost(root, adapter);
    const parent = adapter.id + ':main';
    const child = adapter.id + ':worker';
    const start = () => swarmCommand(root, 'start', child, 'cto', parent);
    assert.equal(start().status, 3);
    bindSession(root, adapter, 'main', 'ceo');
    assert.equal(start().status, 0);
    assert.equal(swarmState(root).byId(child), null);
    assert.throws(() => bindSession(root, adapter, 'worker', 'cto'), /fresh session/);
    assert.throws(() => handleEvent(root, adapter, {
      cwd: root, session: 'worker', kind: 'before', action: { kind: 'spawn', children: ['tech-lead'] },
    }), /unverified/);
    assert.throws(() => endSession(root, parent), /child stops/);
    assert.equal(swarmCommand(root, 'stop', parent).status, 3);
    assert.equal(swarmCommand(root, 'stop', child).status, 0);
    endSession(root, parent);
  });
}

test('reported sessions preserve the manager tree, active host and central dispatch', () => {
  const root = project();
  write(root, '.agent-dev/mission.md', '| Setting | Value |\n|---|---|\n| dispatch | central |\n');
  const run = (...args) => swarmCommand(root, ...args).status;
  assert.equal(run('start', 'any:main', 'ceo'), 0);
  assert.equal(run('start', 'any:cto', 'cto', 'any:main'), 0);
  assert.equal(run('start', 'any:lead', 'tech-lead', 'any:cto'), 0);
  assert.equal(run('start', 'any:dev', 'developer', 'any:lead'), 3);
  assert.equal(run('start', 'any:dev', 'developer', 'any:main'), 3);
  assert.equal(run('start', 'any:cto', 'cto', 'any:main'), 3);
  assert.equal(run('start', 'other:main', 'ceo'), 3);
  assert.equal(run('stop', 'any:cto'), 3);
  assert.equal(run('stop', 'any:lead'), 0);
  assert.equal(run('stop', 'any:lead'), 3);
  assert.equal(run('start', 'any:review', 'reviewer', 'any:lead'), 3);
});

test('standalone skills share the portable delegation guide and exclude vendor instructions', () => {
  for (const skill of Object.keys(skills)) {
    const path = join(repo, 'skills', skill);
    const guide = readFileSync(join(path, 'references/host.md'), 'utf8');
    assert.match(guide, /swarm start HOST:CHILD ROLE HOST:PARENT/);
    assert.doesNotMatch(guide, /Claude|AskUserQuestion|Skill tool/);
    assert.ok(!existsSync(join(path, 'scripts/claude-settings.mjs')));
    assert.ok(!existsSync(join(path, 'assets/claude-settings.json')));
  }
});
