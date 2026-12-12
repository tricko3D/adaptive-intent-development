import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lifecycleReport } from '../runtime/solo-ceo.mjs';
import { ITEM_STATUS, newApprovalId, requirementState, validateProject } from '../runtime/solo-lib.mjs';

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
