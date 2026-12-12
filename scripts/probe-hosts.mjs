import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, copyFileSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { discoverCodex, checkCodex } from '../hosts/codex-discovery.mjs';
import { checkOpenCode } from '../hosts/opencode.mjs';
import { pathToFileURL } from 'node:url';
import { skills } from '../hosts/catalog.mjs';
import { adapters, adapterFor } from '../hosts/index.mjs';
import { bundle, checkBundle, install } from '../hosts/install.mjs';
import { SWARM_FILE } from '../runtime/solo-lib.mjs';
import { SOLO_AGENT_TYPES } from '../runtime/solo-ceo.mjs';
import { switchHost } from '../runtime/solo-handover.mjs';
import { codexTools } from '../tests/fixtures/codex-provider.mjs';
import { claudeTools } from '../tests/fixtures/claude-provider.mjs';
import { opencodeSessions } from '../tests/fixtures/opencode-session.mjs';
import { opencodePrediction } from '../tests/fixtures/opencode-prediction.mjs';

const repo = dirname(import.meta.dirname);
const skillNames = Object.keys(skills).map((s) => 'solo-' + s).sort();
const jsonLines = (text) => text.trim().split('\n').map((line) => JSON.parse(line));
const names = (items) => items.map((item) => item.name).filter((name) => name.startsWith('solo-')).sort();

async function probe(adapter, temp) {
  const cwd = join(temp, 'project');
  const home = join(temp, 'home');
  const program = process.env['SOLO_PROBE_' + adapter.id.toUpperCase()] ?? adapter.launch({}, [])[0];
  const env = {
    PATH: process.env.PATH, HOME: home, USERPROFILE: home, USER: process.env.USER, TMPDIR: tmpdir(),
    GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1', CODEX_HOME: join(home, '.codex'),
    XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'), XDG_DATA_HOME: join(home, 'data'),
    OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_MODELS_FETCH: '1', npm_config_offline: 'true',
  };
  mkdirSync(join(cwd, '.agent-dev', 'ceo'), { recursive: true });
  mkdirSync(env.CODEX_HOME, { recursive: true });
  const run = (args, dir = cwd, bin = program) => {
    const file = join(temp, 'stdout');
    const fd = openSync(file, 'w');
    try {
      const r = spawnSync(bin, args, { cwd: dir, env, encoding: 'utf8', timeout: 180000, stdio: ['ignore', fd, 'pipe'] });
      if (r.error) throw r.error;
      const stdout = readFileSync(file, 'utf8');
      assert.equal(r.status, 0, (r.stderr + stdout).slice(-1800));
      return stdout;
    } finally { closeSync(fd); }
  };
  const version = run(['--version']).trim();
  console.log(adapter.id, version);
  if (adapter.id === 'claude') {
    console.log(run(['plugin', 'validate', '.'], repo).trim());
    if (process.env.SOLO_PROBE_CLAUDE_TOOLS === '1') await claudeTools({ cwd, env, program, repo });
    return;
  }
  run(['init', '--quiet'], cwd, 'git');
  install(cwd, adapter);
  switchHost(cwd, adapter);
  if (adapter.id === 'codex') {
    writeFileSync(join(env.CODEX_HOME, 'config.toml'), `[projects.${JSON.stringify(cwd)}]\ntrust_level = "trusted"\n`);
    const result = await discoverCodex({ cwd, env, program });
    const hooks = result.hooks.hooks;
    assert.deepEqual(names(result.skills.skills), skillNames);
    assert.equal(hooks.length, 7);
    assert.equal(result.config.default_permissions, 'solo');
    assert.equal(result.config.approval_policy, 'never');
    assert.throws(() => checkCodex(result, cwd), /trusted/);
    console.log('Verified skills, hooks and permission profile');
    if (process.env.SOLO_PROBE_CODEX_TOOLS === '1') await codexTools({ cwd, env, program, hooks, repo, adapter });
  } else if (adapter.id === 'antigravity') {
    const { directory } = bundle(adapter, join(temp, 'solofactory'));
    const result = JSON.parse(run(['plugin', 'validate', directory, '--strict', '--json']));
    assert.equal(result.components.skills, skillNames.length);
    assert.equal(result.components.agents, SOLO_AGENT_TYPES.length + 1);
    assert.equal(result.components.hooks, 1);
    console.log('Verified native artifact structure', result.findings);
    run(['plugin', 'install', directory]);
    const installed = JSON.parse(run(['plugin', 'list', '--json'])).find((p) => p.name === 'solofactory');
    assert.equal(installed.path.startsWith(home + '/'), true);
    assert.equal(installed.enabled, true);
    assert.deepEqual(installed.hooks, ['solofactory']);
    assert.deepEqual(installed.skills.sort(), skillNames);
    assert.deepEqual(installed.agents.sort(), ['ceo', ...SOLO_AGENT_TYPES].map((s) => 'solo-' + s).sort());
    checkBundle(adapter, installed.path);
    assert.match(run(['agents']), /^solo-ceo$/m);
    run(['plugin', 'uninstall', 'solofactory']);
    assert.ok(!JSON.parse(run(['plugin', 'list', '--json'])).some((p) => p.name === 'solofactory'));
    console.log('Verified local installation, primary CEO discovery, plugin inventory and removal');
  } else if (adapter.id === 'opencode') {
    assert.match(version, /^1\.19\.6$/, 'The offline provider probe targets OpenCode 1.19.6');
    const config = JSON.parse(run(['debug', 'config']));
    checkOpenCode(config, cwd);
    assert.deepEqual(Object.keys(config.agent).filter((s) => s.startsWith('solo-')).sort(), SOLO_AGENT_TYPES.map((s) => 'solo-' + s).sort());
    assert.deepEqual(names(JSON.parse(run(['debug', 'skill']))), skillNames);
    const module = join(temp, 'provider.mjs');
    copyFileSync(join(repo, 'tests/fixtures/opencode-provider.mjs'), module);
    writeFileSync(join(cwd, 'opencode.json'), JSON.stringify({
      enabled_providers: ['fixture'], model: 'fixture/local', small_model: 'fixture/local', share: 'disabled', autoupdate: false,
      provider: { fixture: { npm: pathToFileURL(module).href, name: 'fixture', options: { apiKey: 'fixture' },
        models: { local: { name: 'local', limit: { context: 64000, output: 512 } } } } },
    }));
    writeFileSync(join(cwd, 'ordinary.txt'), 'ordinary');
    writeFileSync(join(cwd, '.agent-dev/ceo/predictions-ceo.jsonl'), '{}\n');
    const output = run(['run', '--model', 'fixture/local', '--format', 'json', 'Inspect dummy files']);
    const calls = jsonLines(output).filter((e) => e.type === 'tool_use').map((e) => e.part.state);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].status, 'completed');
    assert.match(calls[0].output, /1: ordinary/);
    assert.equal(calls[1].status, 'error');
    assert.match(calls[1].error, /sealed runtime state/);
    const events = jsonLines(readFileSync(join(cwd, SWARM_FILE), 'utf8'));
    assert.ok(events.some((e) => e.event === 'inference' && e.provider === 'fixture' && e.model === 'local'));
    const turns = jsonLines(readFileSync(join(temp, 'probe.jsonl'), 'utf8'));
    assert.ok(turns.some((t) => t.context && t.tools?.includes('read') && !t.tools.includes('bash')));
    console.log('Verified agent and skill discovery, context injection, native permissions, allowed and denied tools, and inference attribution');
    if (process.env.SOLO_PROBE_OPENCODE_TOOLS === '1') {
      await opencodeSessions({ cwd, env, program, repo, adapter });
      await opencodePrediction({ cwd, env, program, adapter });
    }
    adapter.verify({ cwd, env, program });
    install(cwd, adapter, 'check');
    console.log('Verified effective OpenCode settings and installation integrity after native startup');
  }
}

for (const adapter of process.argv.length > 2 ? process.argv.slice(2).map(adapterFor) : adapters) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'solo-probe-')));
  try { await probe(adapter, temp); }
  catch (error) {
    console.error(adapter.id, error);
    process.exitCode = 1;
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
