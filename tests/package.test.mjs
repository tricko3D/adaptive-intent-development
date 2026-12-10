// Packs the repository with npm, installs the tarball into an isolated prefix and runs the
// installed `solo` command, without Claude Code. Skipped when npm is not on PATH.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SOLO_VERSION } from '../runtime/solo-lib.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const win = process.platform === 'win32';
const work = mkdtempSync(join(tmpdir(), 'solo-pkg-'));
after(() => rmSync(work, { recursive: true, force: true }));

// An isolated npm: its own cache and global prefix, no user config, no network checks.
const env = {
  ...process.env,
  npm_config_cache: join(work, 'cache'),
  npm_config_prefix: join(work, 'prefix'),
  npm_config_userconfig: join(work, 'npmrc'),
  npm_config_audit: 'false',
  npm_config_fund: 'false',
  npm_config_update_notifier: 'false',
};
const npm = (args, cwd = repo) => spawnSync(win ? 'npm.cmd' : 'npm', args, { cwd, env, encoding: 'utf8', shell: win });
const hasNpm = npm(['--version']).status === 0;

describe('npm package', { skip: !hasNpm && 'npm is not on PATH' }, () => {
  let tarball;

  test('npm pack contains the CLI and the runtime it needs, and nothing else', () => {
    const r = npm(['pack', '--json', '--pack-destination', work]);
    assert.equal(r.status, 0, r.stderr);
    const [info] = JSON.parse(r.stdout);
    tarball = join(work, info.filename);
    assert.equal(info.version, SOLO_VERSION);
    assert.deepEqual(info.files.map((f) => f.path).sort(),
      ['LICENSE', 'README.md', 'bin/solo.mjs', 'package.json', 'runtime/solo-check.mjs', 'runtime/solo-lib.mjs']);
  });

  test('the packed CLI installs and runs without Claude Code, then uninstalls', () => {
    assert.ok(tarball, 'needs the tarball from the previous test');
    const install = npm(['install', '--global', tarball], work);
    assert.equal(install.status, 0, install.stderr);
    const prefix = env.npm_config_prefix;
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

    const remove = npm(['uninstall', '--global', 'solofactory'], work);
    assert.equal(remove.status, 0, remove.stderr);
    assert.equal(existsSync(bin), false, 'uninstall removes the command');
  });
});
