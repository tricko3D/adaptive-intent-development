import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lifecycleReport, trustReport } from '../runtime/solo-ceo.mjs';
import {
  ContextError, FRICTION_HEADER, GITHUB_LIST_LIMIT, ITEM_STATUS, commitWork, newApprovalId, operationState, operationStatus, releaseAssignment, requirementState, syncGitHubIssues, validateProject,
} from '../runtime/solo-lib.mjs';

process.env.GIT_CONFIG_GLOBAL = devNull;

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOLO = join(repo, 'bin', 'solo.mjs');
const HOOK = join(repo, 'runtime', 'solo-hook.mjs');
const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'solo-regression-')); temps.push(d); return d; };
const write = (root, files) => {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
};
const solo = (cwd, ...args) => spawnSync(process.execPath, [SOLO, ...args], { cwd, encoding: 'utf8' });
const pluginData = tmp();
const hook = (root, mode, payload) => spawnSync(process.execPath, [HOOK, mode], {
  input: JSON.stringify({ cwd: root, ...payload }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root, CLAUDE_PLUGIN_DATA: pluginData },
});
const ledgerLines = (root, file) => {
  try { return readFileSync(join(root, '.agent-dev', file), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
};

const INDEX = '# Feature map\n\n| Feature ID | User-facing capability | Planned spec |\n|---|---|---|\n| F-001 | Export | [planned](F-001/%zz.md) |\n';

describe('validation never crashes on malformed records', () => {
  test('a link with malformed percent-encoding is reported, not thrown', () => {
    const root = tmp();
    write(root, { '.features/index.md': INDEX });
    const { errors } = validateProject(root);
    assert.ok(errors.some((e) => /F-001\/%zz\.md/.test(e.message)), JSON.stringify(errors));
  });
});

describe('approvals', () => {
  test('an interop invocation cannot be approved before its manifest exists', () => {
    const root = tmp();
    mkdirSync(join(root, '.agent-dev'));
    const r = solo(root, 'approve', '--kind', 'interop-invocation', '--target', 'not-yet', '--by', 'human');
    assert.equal(r.status, 3, r.stdout + r.stderr);
    assert.match(r.stderr, /not-yet/);
    assert.deepEqual(ledgerLines(root, 'approvals.jsonl'), []);
  });

  test('approval IDs are unique even when created in the same instant', () => {
    const now = new Date('2026-12-12T10:00:00Z');
    const ids = new Set(Array.from({ length: 2000 }, () => newApprovalId(now)));
    assert.equal(ids.size, 2000);
  });
});

describe('a gated command uses no approval unless every gated tool in it is approved', () => {
  test('the first tool keeps its approval when the second is refused', () => {
    const root = tmp();
    const manifest = (name) => `name: ${name}\ndescription: ${name}.\npermission_level: writes fixtures\ndeveloper_approval_required: true\nentrypoint: ./tools/${name}\n`;
    write(root, { '.agent-dev/interop/alpha.yaml': manifest('alpha'), '.agent-dev/interop/beta.yaml': manifest('beta') });
    assert.equal(solo(root, 'approve', '--kind', 'interop-invocation', '--target', 'alpha', '--by', 'human').status, 0);
    const pre = hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: 'two', tool_input: { command: './tools/alpha && ./tools/beta' } });
    assert.equal(pre.status, 2);
    assert.match(pre.stderr, /beta/);
    assert.deepEqual(ledgerLines(root, 'approval-uses.jsonl'), []);
    const alone = hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: 'one', tool_input: { command: './tools/alpha' } });
    assert.equal(alone.status, 0, alone.stderr);
    assert.equal(ledgerLines(root, 'approval-uses.jsonl').length, 1);
  });
});

describe('an approved document is judged the same way everywhere', () => {
  test('the lifecycle does not call a refined vision approved when its header cites no approval', () => {
    const root = tmp();
    write(root, {
      'vision.md': 'The original vision.\n',
      '.agent-dev/refined-vision.md': '# Refined vision\n\nStatus: approved\nRevision: pending\nApproval: pending\nVision: vision.md\n\n## Product\nA product.\n',
    });
    assert.equal(solo(root, 'approve', '--kind', 'vision', '--target', 'vision', '--by', 'human').status, 0);
    assert.ok(validateProject(root).errors.some((e) => /refined vision/.test(e.message)));
    assert.equal(lifecycleReport(root).vision.approved, false);
  });
});

describe('requirement state', () => {
  const judgment = [{ proof: 'human-judgment', required: true }];
  test('a failed observation is outstanding even when only the human can judge the requirement', () => {
    assert.equal(requirementState({ checks: judgment, observed: { status: 'failed', issues: [] }, stale: false }).state, 'outstanding');
  });
  test('a requirement judged only by the human, never observed, waits for the human', () => {
    assert.equal(requirementState({ checks: judgment, observed: null, stale: false }).state, 'judgment');
  });
  test('a stale verification is outstanding', () => {
    assert.equal(requirementState({ checks: [], observed: { status: 'verified', tested_revision: 'abc1234' }, stale: true }).state, 'outstanding');
  });
  test('a requirement whose checks are all optional is optional', () => {
    assert.equal(requirementState({ checks: [{ proof: 'automated', required: false }], observed: null, stale: false }).state, 'optional');
  });
});

test('every status the backlog derives is a known item status', () => {
  assert.ok(ITEM_STATUS.includes('awaiting-human'));
});

describe('operation log events are applied only when valid', () => {
  const log = (root, events) => write(root, { '.agent-dev/operation/events.jsonl': events.map((e) => JSON.stringify({ timestamp: '2026-12-12T10:00:00.000Z', ...e })).join('\n') + '\n' });
  test('a release with an unknown outcome leaves the assignment open', () => {
    const root = tmp();
    log(root, [{ event: 'assigned', assignment: 'W-1', item: 'B-001', role: 'review' }, { event: 'released', assignment: 'W-1', outcome: 'vanished' }]);
    const op = operationState(root);
    assert.equal(op.open.length, 1);
    assert.ok(op.problems.some((p) => /outcome must be one of/.test(p.message)));
  });
  test('supervision with an unknown action is not recorded as supervision', () => {
    const root = tmp();
    log(root, [{ event: 'assigned', assignment: 'W-1', item: 'B-001', role: 'review' }, { event: 'supervised', assignment: 'W-1', action: 'shout', detail: 'x' }]);
    assert.deepEqual(operationState(root).assignments[0].supervision, []);
  });
  test('release evidence must be inside the project', () => {
    const outer = tmp();
    const root = join(outer, 'project');
    write(outer, { 'secret.txt': 'outside\n' });
    log(root, [{ event: 'assigned', assignment: 'W-1', item: 'B-001', role: 'review' }]);
    assert.throws(() => releaseAssignment(root, { assignment: 'W-1', outcome: 'cancelled', reason: 'x', evidence: ['../secret.txt'] }), /outside/);
  });
});

test('a defect of unknown severity weighs as critical instead of making trust undefined', () => {
  const root = tmp();
  write(root, { '.agent-dev/friction.csv': `${FRICTION_HEADER}\n2026-12-12T10:00:00Z,E-1,,F-001,,,,human-correction,,,,,,,catastrophic\n` });
  const policy = { severity_weights: { minor: 1, major: 2, critical: 5 }, correction_factor: 2 };
  const t = trustReport(root, policy);
  assert.ok(Number.isFinite(t.trust));
  assert.equal(t.failures[0].weight, 10);
});

test('a refused commit leaves nothing staged', () => {
  const root = tmp();
  const g = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' });
  g(root, 'init', '-q', '-b', 'main');
  write(root, { '.agent-dev/backlog.yaml': 'items: []\n', 'src/a.ts': 'a\n' });
  g(root, 'add', '-A'); g(root, 'commit', '-qm', 'base');
  g(root, 'worktree', 'add', '-q', '-b', 'solo/B-001', join(root, '.agent-dev/worktrees/B-001'));
  write(root, { '.agent-dev/operation/events.jsonl': `${JSON.stringify({ timestamp: '2026-12-12T10:00:00.000Z', event: 'assigned', assignment: 'W-1', item: 'B-001', role: 'feature', worktree: '.agent-dev/worktrees/B-001', branch: 'solo/B-001' })}\n` });
  const wt = join(root, '.agent-dev/worktrees/B-001');
  write(wt, { 'src/a.ts': 'changed\n' });
  assert.throws(() => commitWork(root, { item: 'B-001', message: 'm', checkStaged: () => { throw new ContextError('refused'); } }), /refused/);
  assert.equal(g(wt, 'diff', '--cached', '--name-only').trim(), '');
});

test('a truncated GitHub listing never deletes mirrors of issues it could not list', () => {
  const root = tmp();
  write(root, {
    '.agent-dev/issue-tracker.md': '# Issue tracker\n\nTracker: github\nFiling: autonomous\nRepository: owner/repo\n',
    '.agent-dev/issues/GH-5000.md': '# #5000: Older defect\n',
  });
  const issue = (number) => ({ number, title: `issue ${number}`, body: 'Feature: none\n', state: 'OPEN', stateReason: null, labels: [{ name: 'solo:defect' }], assignees: [], comments: [], url: `https://github.com/owner/repo/issues/${number}`, updatedAt: '2026-12-12T10:00:00Z' });
  const full = Array.from({ length: GITHUB_LIST_LIMIT }, (_, k) => issue(k + 1));
  const runGh = (args) => JSON.stringify(args.includes('solo:defect') ? full : []);
  const res = syncGitHubIssues(root, { runGh });
  assert.deepEqual(res.truncated, ['solo:defect']);
  assert.deepEqual(res.removed, []);
  assert.ok(existsSync(join(root, '.agent-dev/issues/GH-5000.md')));
});

test('a cost limit caps the operation when a run\'s spend cannot be read', () => {
  const root = tmp();
  write(root, {
    '.agent-dev/mission.md': readFileSync(join(repo, 'templates/mission.md'), 'utf8').replace('| cost_limit | none |', '| cost_limit | 10 |'),
    '.agent-dev/operation/events.jsonl': [
      { event: 'assigned', assignment: 'W-1', item: 'B-001', role: 'feature', worktree: '.agent-dev/worktrees/B-001', run_id: 'R-1' },
      { event: 'released', assignment: 'W-1', outcome: 'failed', reason: 'x' },
    ].map((e) => JSON.stringify({ timestamp: new Date().toISOString(), ...e })).join('\n') + '\n',
    '.agent-dev/worktrees/B-001/.agent-dev/runs/R-1/metrics.json': '{ not json',
  });
  const st = operationStatus(root);
  assert.equal(st.cost, null);
  assert.ok(st.caps.some((c) => /R-1/.test(c)), JSON.stringify(st.caps));
});

test('moving a gated tool\'s entrypoint needs the human\'s interop-permission, since the old command would run ungated', () => {
  const root = tmp();
  const manifest = (entry) => `name: seed\ndescription: Seed.\npermission_level: writes fixtures\ndeveloper_approval_required: true\nentrypoint: ${entry}\n`;
  write(root, { '.agent-dev/interop/seed.yaml': manifest('./tools/seed') });
  const edit = () => hook(root, 'pre-tool-use', { tool_name: 'Edit', tool_input: { file_path: join(root, '.agent-dev/interop/seed.yaml'), old_string: './tools/seed', new_string: './tools/other' } });
  const refused = edit();
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /interop-permission/);
  const tighten = hook(root, 'pre-tool-use', { tool_name: 'Edit', tool_input: { file_path: join(root, '.agent-dev/interop/seed.yaml'), old_string: 'writes fixtures', new_string: 'writes fixtures only' } });
  assert.equal(tighten.status, 0, tighten.stderr);
  assert.equal(solo(root, 'approve', '--kind', 'interop-permission', '--target', 'seed', '--by', 'human').status, 0);
  assert.equal(edit().status, 0);
});
