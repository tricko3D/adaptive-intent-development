import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SOLO_VERSION } from '../runtime/solo-lib.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const win = process.platform === 'win32';
const work = mkdtempSync(join(tmpdir(), 'solo-pkg-'));
after(() => rmSync(work, { recursive: true, force: true }));

const isolatedNpmEnv = {
  ...process.env,
  npm_config_cache: join(work, 'cache'),
  npm_config_prefix: join(work, 'prefix'),
  npm_config_userconfig: join(work, 'npmrc'),
  npm_config_audit: 'false',
  npm_config_fund: 'false',
  npm_config_update_notifier: 'false',
};
const npm = (args, cwd = repo) => spawnSync(win ? 'npm.cmd' : 'npm', args, { cwd, env: isolatedNpmEnv, encoding: 'utf8', shell: win });
const hasNpm = npm(['--version']).status === 0;

describe('npm package', { skip: !hasNpm && 'npm is not on PATH' }, () => {
  let tarball;

  test('npm pack contains the CLI and the runtime it needs, and nothing else', () => {
    const r = npm(['pack', '--json', '--pack-destination', work]);
    assert.equal(r.status, 0, r.stderr);
    const [info] = JSON.parse(r.stdout);
    tarball = join(work, info.filename);
    assert.equal(info.version, SOLO_VERSION);
    const sources = ['agents', 'hosts', 'playbook', 'runtime', 'templates'].flatMap((dir) =>
      readdirSync(join(repo, dir)).filter((f) => !f.startsWith('.')).map((f) => `${dir}/${f}`));
    const skills = readdirSync(join(repo, 'skills')).filter((f) => !f.startsWith('.')).map((f) => `skills/${f}/SKILL.md`);
    assert.deepEqual(info.files.map((f) => f.path).sort(), [
      'LICENSE', 'README.md', 'bin/solo.mjs', 'docs/hosts.md', 'docs/ceo/decisions.md', 'package.json', ...sources, ...skills,
    ].sort());
  });

  test('the packed CLI installs and runs without Claude Code, then uninstalls', () => {
    assert.ok(tarball, 'needs the tarball from the previous test');
    const install = npm(['install', '--global', tarball], work);
    assert.equal(install.status, 0, install.stderr);
    const prefix = isolatedNpmEnv.npm_config_prefix;
    const bin = win ? join(prefix, 'solo.cmd') : join(prefix, 'bin', 'solo');
    assert.ok(existsSync(bin), `${bin} installed`);
    const solo = (cwd, ...args) => spawnSync(bin, args, { cwd, encoding: 'utf8', shell: win, env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });

    const v = solo(work, '--version');
    assert.equal(v.status, 0, v.stderr);
    assert.equal(v.stdout.trim(), `solo ${SOLO_VERSION} (record format 1)`);

    const project = join(work, 'project');
    mkdirSync(join(project, '.agent-dev'), { recursive: true });
    mkdirSync(join(project, 'src'));
    writeFileSync(join(project, '.agent-dev', '.keep'), '');
    let r = solo(join(project, 'src'), 'approve', '--kind', 'decision', '--target', 'D-1', '--by', 'tester', '--json');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).kind, 'decision');
    assert.match(readFileSync(join(project, '.agent-dev', 'approvals.jsonl'), 'utf8'), /"target":"D-1"/);
    r = solo(project, 'validate');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(solo(work, 'validate').status, 3);
    assert.equal(solo(work, 'nope').status, 2);

    const host = (...args) => {
      const result = solo(project, 'host', ...args);
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    };
    const ledger = readFileSync(join(project, '.agent-dev/approvals.jsonl'), 'utf8');
    const guarded = ['codex', 'opencode', 'antigravity'];
    assert.match(solo(project, 'help', 'host').stdout, /solo host switch/);
    assert.deepEqual(host('capabilities').map((h) => h.id), ['claude', ...guarded]);
    for (const name of guarded) host('install', name);
    for (const name of guarded) {
      assert.deepEqual(host('check', name).hosts, guarded);
      host('switch', name);
      assert.equal(host('status').host, name);
    }
    const dir = join(work, 'plugin');
    assert.ok(host('bundle', 'antigravity', dir).files > 20);
    assert.equal(JSON.parse(readFileSync(join(dir, 'plugin.json'))).name, 'solofactory');
    const { solofactory: hooks } = JSON.parse(readFileSync(join(dir, 'hooks.json')));
    const command = hooks.PreToolUse[0].hooks[0].command;
    const result = spawnSync(command, {
      shell: true, cwd: project, encoding: 'utf8',
      input: JSON.stringify({ cwd: project, workspacePaths: [project], conversationId: 'native', hookEventName: 'PreToolUse',
        toolCall: { name: 'write_file', args: { Path: join(project, '.agent-dev/approvals.jsonl') } } }),
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).decision, 'deny');
    host('switch', 'claude');
    for (const name of guarded) host('remove', name);
    assert.equal(readFileSync(join(project, '.agent-dev/approvals.jsonl'), 'utf8'), ledger);
    const remove = npm(['uninstall', '--global', 'solofactory'], work);
    assert.equal(remove.status, 0, remove.stderr);
    assert.equal(existsSync(bin), false, 'uninstall removes the command');
  });
});
