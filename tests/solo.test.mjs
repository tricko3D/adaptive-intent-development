// Run with: node --test tests/
import { BASE_CLAUDE_SETTINGS, soloClaudeSettings, mergeClaudeSettings, trackerSandboxExclusions } from '../runtime/claude-settings.mjs';
import { adapterFor } from '../hosts/index.mjs';
import { assignmentScope, prepareLaunch } from '../hosts/launch.mjs';
import { install } from '../hosts/install.mjs';
import { handleEvent } from '../runtime/solo-policy.mjs';
import { commitSession } from '../runtime/solo-provenance.mjs';
import { provenanceReport } from '../runtime/solo-ceo.mjs';
import { bindSession, endSession, handover, switchHost } from '../runtime/solo-handover.mjs';
import { chmodSync } from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  SOLO_VERSION, TRACKER_TEMPLATE_VERSION, docRevision, fileRevision, isTrackerWrite, parseYaml,
  operationState, syncGitHubIssues, validateProject,
} from '../runtime/solo-lib.mjs';

process.env.GIT_CONFIG_GLOBAL = devNull;

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = join(repo, 'runtime', 'solo-check.mjs');
const HOOK = join(repo, 'runtime', 'solo-hook.mjs');
const SoloFactory = join(repo, 'bin', 'solo.mjs');
const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

function tmp() { const d = mkdtempSync(join(tmpdir(), 'solo-test-')); temps.push(d); return d; }
function write(root, files) {
  for (const [p, text] of Object.entries(files)) {
    const abs = join(root, p);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
}
const cli = (cwd, ...args) => spawnSync(process.execPath, [CHECK, ...args], { cwd, encoding: 'utf8' });
const solo = (cwd, ...args) => spawnSync(process.execPath, [SoloFactory, ...args], { cwd, encoding: 'utf8' });
const pluginData = tmp();
const hook = (root, mode, payload) => spawnSync(process.execPath, [HOOK, mode], {
  input: JSON.stringify({ cwd: root, ...payload }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root, CLAUDE_PLUGIN_DATA: pluginData },
});
const messages = (root) => validateProject(root).errors.map((e) => `${e.file}: ${e.message}`);

const PLANNED = (status = 'draft', extra = '') => `# Planned Feature Spec: F-001 Export

Status: ${status}
Revision: pending
Approval: pending
${extra}
## Behaviour
| Requirement ID | Expected observable behaviour | Acceptance condition |
|---|---|---|
| F-001.R1 | Export a CSV | File downloads |
`;
const VERIFIED = (rows, status = 'unverified', sources = '') => `# Verified Feature Spec: F-001

Status: ${status}

## Observed behaviour
| Requirement ID | Journey and entrypoint | Observed outcome | Status | Tested revision | Evidence reference |
|---|---|---|---|---|---|
${rows}

## Source entry points
Last mapped revision: none

| Path or glob | Role |
|---|---|
${sources}
`;

function baseline() {
  const root = tmp();
  write(root, {
    '.features/index.md': `# Feature map

| Feature ID | User-facing capability | How users find it | Planned spec | Verified spec | Verification strategy | Interop tool IDs | Dependencies |
|---|---|---|---|---|---|---|---|
| F-001 | Export data | File menu, Export | [planned](F-001/planned.md) | [verified](F-001/verified.md) | - | \`seed-data\` | - |
`,
    '.features/F-001/planned.md': PLANNED(),
    '.features/F-001/verified.md': VERIFIED('| F-001.R1 | File > Export | - | unverified | - | - |'),
    '.agent-dev/interop/seed-data.yaml': `permission_level: >
  Seeds fixture rows into the isolated dev database.
developer_approval_required: true
name: seed-data
description: Seed rows.
entrypoint: ./tools/seed
feature_refs: [F-001]
`,
  });
  return root;
}

function setHeader(file, status, revision, approval) {
  let text = readFileSync(file, 'utf8');
  text = text.replace(/^Status: .*$/m, `Status: ${status}`).replace(/^Revision: .*$/m, `Revision: ${revision}`).replace(/^Approval: .*$/m, `Approval: ${approval}`);
  writeFileSync(file, text);
}

describe('YAML subset parser', () => {
  test('parses every template', () => {
    for (const f of readdirSync(join(repo, 'templates')).filter((x) => x.endsWith('.yaml'))) {
      assert.doesNotThrow(() => parseYaml(readFileSync(join(repo, 'templates', f), 'utf8'), f), f);
    }
  });
  test('supports the record shapes agents write', () => {
    const doc = parseYaml(`a: 1
b: "x: y"
c: [F-1, 'two', 3]
d: {}
e:
  - id: s1
    depends_on: []
    nested:
      k: true
  - id: s2
f:
- plain
- http://example.com/x
g: >
  one
  two
h: null # comment
i: '#notcomment'
`);
    assert.deepEqual(doc, {
      a: 1, b: 'x: y', c: ['F-1', 'two', 3], d: {},
      e: [{ id: 's1', depends_on: [], nested: { k: true } }, { id: 's2' }],
      f: ['plain', 'http://example.com/x'], g: 'one two', h: null, i: '#notcomment',
    });
  });
  test('rejects what it does not support', () => {
    assert.throws(() => parseYaml('a: &x 1\nb: *x\n'), /unsupported/);
    assert.throws(() => parseYaml('a:\n\tb: 1\n'), /tab/);
    assert.throws(() => parseYaml('a: 1\na: 2\n'), /duplicate key/);
    assert.throws(() => parseYaml('a: b: c\n'), /quote values/);
    assert.throws(() => parseYaml('a: 1\n---\nb: 2\n'), /multiple documents/);
    assert.throws(() => parseYaml('a: [1, [2]]\n'), /nested flow/);
  });
});

describe('solo-check validate', () => {
  test('a consistent project has no errors', () => {
    assert.deepEqual(messages(baseline()), []);
    const r = cli(baseline(), 'validate');
    assert.equal(r.status, 0, r.stdout + r.stderr);
  });

  test('an approved spec needs a matching human approval and stays unchanged', () => {
    const root = baseline();
    const planned = join(root, '.features/F-001/planned.md');
    setHeader(planned, 'approved', docRevision(readFileSync(planned, 'utf8')), 'pending');
    assert.match(messages(root).join('\n'), /must cite exactly one approval record/);

    const out = cli(root, 'approve', '--kind', 'pfs', '--target', 'F-001', '--by', 'tester');
    assert.equal(out.status, 0, out.stderr);
    const id = out.stdout.match(/Approval: (A-\S+)/)[1];
    const revision = out.stdout.match(/Revision: (\S+)/)[1];
    setHeader(planned, 'approved', revision, id);
    assert.deepEqual(messages(root), []);

    writeFileSync(planned, readFileSync(planned, 'utf8').replace('Export a CSV', 'Export a CSV or JSON'));
    assert.match(messages(root).join('\n'), /changed since approval/);
  });

  test('a verified claim needs a revision and evidence that exists', () => {
    const root = baseline();
    const vfs = join(root, '.features/F-001/verified.md');
    writeFileSync(vfs, VERIFIED('| F-001.R1 | File > Export | ok | verified | - | - |'));
    const errs = messages(root).join('\n');
    assert.match(errs, /needs the tested revision/);
    assert.match(errs, /needs an evidence reference/);

    writeFileSync(vfs, VERIFIED('| F-001.R1 | File > Export | ok | verified | abc123 | .agent-dev/evidence/r1/trace.txt |'));
    assert.match(messages(root).join('\n'), /does not exist/);

    write(root, { '.agent-dev/evidence/r1/trace.txt': 'trace' });
    assert.deepEqual(messages(root), []);
    assert.match(validateProject(root).warnings.map((w) => w.message).join('\n'), /no source entry points/);
  });

  test('overall verified status needs every row verified; statuses are a closed set', () => {
    const root = baseline();
    const vfs = join(root, '.features/F-001/verified.md');
    writeFileSync(vfs, VERIFIED('| F-001.R1 | File > Export | - | unverified | - | - |', 'verified'));
    assert.match(messages(root).join('\n'), /requires every observed requirement/);
    writeFileSync(vfs, VERIFIED('| F-001.R1 | File > Export | - | probably | - | - |'));
    assert.match(messages(root).join('\n'), /status must be one of/);
    writeFileSync(vfs, VERIFIED('| F-009.R1 | File > Export | - | unverified | - | - |'));
    assert.match(messages(root).join('\n'), /not a requirement in planned.md/);
  });

  test('every feature folder must be in the index', () => {
    const root = baseline();
    write(root, { '.features/F-002/planned.md': PLANNED() });
    assert.match(messages(root).join('\n'), /F-002 is not listed/);
  });

  test('interop manifests need a real boolean flag and known features', () => {
    const root = baseline();
    const m = join(root, '.agent-dev/interop/seed-data.yaml');
    writeFileSync(m, readFileSync(m, 'utf8').replace('developer_approval_required: true', 'developer_approval_required: "true"').replace('[F-001]', '[F-404]'));
    const errs = messages(root).join('\n');
    assert.match(errs, /YAML boolean/);
    assert.match(errs, /unknown feature F-404/);
  });

  test('run configuration, plans, friction, mechanisms and rules are checked', () => {
    const root = baseline();
    write(root, {
      '.agent-dev/config.yaml': 'approved: true\napproval_ref: null\nexecution:\n  developer_acceptance_required: false\n',
      '.agent-dev/runs/R1/plan.yaml': 'run_id: R2\nmode: full\nstatus: running\nslices:\n  - id: s1\n    status: verified\n    evidence_refs: []\n  - id: s2\n    status: planned\n    depends_on: [s9]\n',
      '.agent-dev/runs/R1/events.jsonl': '{"timestamp":"2026-12-10T10:00:00Z","run_id":"R1","event_type":"start"}\nnot json\n',
      '.agent-dev/runs/R1/metrics.json': '{"accepted_slices": 3, "attempted_slices": 2, "reverts": -1}',
      '.agent-dev/friction.csv': 'timestamp,event_id\n',
      '.agent-dev/harness-mechanisms.yaml': 'mechanisms:\n  - id: m1\n    classification: adaptive\n    status: retired\n    measurement_refs: []\n',
      '.agent-dev/architecture-rules.yaml': 'rules:\n  - id: r1\n    constraint: No renderer imports from main\n    reason: jank\n    enforced_by: dependency-check\n    check_command: null\n    status: active\n',
    });
    const errs = messages(root).join('\n');
    for (const re of [/approved run configuration must cite/, /developer_acceptance_required must be true/, /run_id must equal/,
      /a verified slice needs evidence_refs/, /depends_on names unknown slice s9/, /invalid JSON/, /accepted_slices cannot exceed/,
      /non-negative number/, /header must be/, /retiring a mechanism needs measurement_refs/, /needs check_command/]) {
      assert.match(errs, re);
    }
  });

  test('friction rows must match the header', () => {
    const root = baseline();
    const header = readFileSync(join(repo, 'templates/friction.csv'), 'utf8').trim();
    write(root, { '.agent-dev/friction.csv': `${header}\n2026-12-10T10:00:00Z,E1,R1,F-001,s1,lead,build,revert,D1,1,"reason, with comma",ev,,\n2026-12-10T10:00:00Z,E1,R1\n` });
    const errs = messages(root).join('\n');
    assert.match(errs, new RegExp(`expected ${header.split(',').length} columns, found 3`));
    assert.doesNotMatch(errs, /duplicate event_id/);
  });
});

const ISSUE = (id, { status = 'open', type = 'defect', feature = 'F-001', requirements = 'F-001.R1', blockedBy = 'none', resolution = '', approval = 'none' } = {}) => `# ${id}: Export drops the header row

Status: ${status}
Type: ${type}
Feature: ${feature}
Requirements: ${requirements}
Blocked by: ${blockedBy}
Source: e2e-review R-20261210-1
Approval: ${approval}

## Description
The exported CSV has no header row.

## Evidence
.agent-dev/evidence/R-20261210-1/s1.replay.yaml

## Comments

## Resolution
${resolution}
`;

const grantDecision = (root, target) => {
  const r = solo(root, 'approve', '--kind', 'decision', '--target', target, '--by', 'human', '--json');
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout).id;
};

function localTracker() {
  const root = baseline();
  write(root, {
    '.agent-dev/issue-tracker.md': readFileSync(join(repo, 'templates/issue-tracker-local.md'), 'utf8'),
    '.agent-dev/domain.md': readFileSync(join(repo, 'templates/domain.md'), 'utf8').replace('Layout: single-context | multi-context', 'Layout: single-context'),
  });
  return root;
}

describe('issue tracker and domain context', () => {
  const warnings = (root) => validateProject(root).warnings.map((w) => `${w.file}: ${w.message}`);

  test('the local tracker template and well-formed issues validate', () => {
    const root = localTracker();
    const decided = grantDecision(root, 'I-0003');
    write(root, {
      '.agent-dev/issues/I-0001-export-header.md': ISSUE('I-0001'),
      '.agent-dev/issues/I-0002-export-encoding.md': ISSUE('I-0002', { status: 'blocked', blockedBy: 'I-0001' }),
      '.agent-dev/issues/I-0003-pick-delimiter.md': ISSUE('I-0003', { status: 'resolved', type: 'decision', requirements: 'none', resolution: 'Comma, decided by the human in abc123.', approval: decided }),
      '.agent-dev/issues/I-0004-harness-retry.md': ISSUE('I-0004', { type: 'harness', feature: 'none', requirements: 'none' }),
    });
    assert.deepEqual(messages(root), []);
    assert.deepEqual(warnings(root), []);
  });

  test('tracker configuration records a known tracker, filing authority and repository', () => {
    const cases = [
      ['Tracker: jira\nFiling: autonomous\n', /Tracker must be one of local, github, gitlab, other/],
      ['Tracker: local\n', /Filing must be one of autonomous, draft-only/],
      ['Tracker: local\nFiling: draft-only\n', /local tracker .* Filing must be autonomous/],
      ['Tracker: github\nFiling: draft-only\n', /github tracker needs Repository/],
      ['Tracker: gitlab\nRepository: <group/name>\nFiling: autonomous\n', /gitlab tracker needs Repository/],
    ];
    for (const [header, expected] of cases) {
      const root = baseline();
      write(root, { '.agent-dev/issue-tracker.md': `# Issue tracker\n\n${header}` });
      assert.match(messages(root).join('\n'), expected, header);
    }
    const root = baseline();
    write(root, { '.agent-dev/issue-tracker.md': '# Issue tracker\n\nTracker: github\nRepository: acme/shop\nFiling: draft-only\n' });
    assert.deepEqual(messages(root), []);
  });

  test('domain context names a known layout', () => {
    const root = baseline();
    write(root, { '.agent-dev/domain.md': readFileSync(join(repo, 'templates/domain.md'), 'utf8') });
    assert.match(messages(root).join('\n'), /Layout must be one of single-context, multi-context/);
  });

  test('issue files are named, headed and classified consistently', () => {
    const root = localTracker();
    write(root, {
      '.agent-dev/issues/export bug.md': ISSUE('I-0009'),
      '.agent-dev/issues/I-0001-export.md': ISSUE('I-0002'),
      '.agent-dev/issues/I-0003-export.md': ISSUE('I-0003', { status: 'done', type: 'bug' }),
      '.agent-dev/issues/I-0004-export.md': ISSUE('I-0004', { feature: 'F-404', requirements: 'none' }),
      '.agent-dev/issues/I-0005-export.md': ISSUE('I-0005', { requirements: 'F-001.R9' }),
      '.agent-dev/issues/I-0006-export.md': ISSUE('I-0006', { feature: 'none' }),
    });
    const errs = messages(root).join('\n');
    for (const re of [/export bug.md: issue files are named I-NNNN-<lowercase-slug>.md/, /heading names I-0002 but the file is I-0001/,
      /I-0003: Status must be one of/, /I-0003: Type must be one of/, /I-0004: Feature F-404 is not in .features\/index.md/,
      /I-0005: F-001.R9 is not a requirement in F-001\/planned.md/, /I-0006: requirement F-001.R1 needs a Feature/]) {
      assert.match(errs, re);
    }
  });

  test('blockers must exist, and a blocked issue must name one', () => {
    const root = localTracker();
    write(root, {
      '.agent-dev/issues/I-0001-a.md': ISSUE('I-0001', { status: 'blocked', blockedBy: 'I-0001' }),
      '.agent-dev/issues/I-0002-b.md': ISSUE('I-0002', { blockedBy: 'I-0042' }),
      '.agent-dev/issues/I-0003-c.md': ISSUE('I-0003', { status: 'blocked' }),
    });
    const errs = messages(root).join('\n');
    assert.match(errs, /I-0001: an issue cannot block itself/);
    assert.match(errs, /I-0002: Blocked by names I-0042, which has no file/);
    assert.match(errs, /I-0003: a blocked issue lists its blockers/);
  });

  test('closing an issue needs a resolution', () => {
    const root = localTracker();
    const template = readFileSync(join(repo, 'templates/issue.md'), 'utf8');
    const placeholder = template.slice(template.indexOf('## Resolution'));
    write(root, {
      '.agent-dev/issues/I-0001-a.md': ISSUE('I-0001', { status: 'resolved' }),
      '.agent-dev/issues/I-0002-b.md': ISSUE('I-0002', { status: 'wontfix' }).replace(/## Resolution[\s\S]*$/, placeholder),
    });
    const errs = messages(root).join('\n');
    assert.match(errs, /I-0001: a resolved issue needs a "## Resolution" section/);
    assert.match(errs, /I-0002: a wontfix issue needs a "## Resolution" section/);
  });

  test('warns when local issues outlive the local tracker, or a blocked issue is startable', () => {
    const root = baseline();
    write(root, {
      '.agent-dev/issue-tracker.md': '# Issue tracker\n\nTracker: github\nRepository: acme/shop\nFiling: autonomous\n',
      '.agent-dev/issues/I-0001-a.md': ISSUE('I-0001', { status: 'resolved', resolution: 'Fixed in abc123, see I-0001 evidence.' }),
      '.agent-dev/issues/I-0002-b.md': ISSUE('I-0002', { status: 'blocked', blockedBy: 'I-0001' }),
    });
    assert.deepEqual(messages(root), []);
    const ws = warnings(root).join('\n');
    assert.match(ws, /local issue files exist but the tracker is github/);
    assert.match(ws, /I-0002: every blocker is closed/);
  });

  test('closing as wontfix, or settling a decision, cites a human decision approval for that issue', () => {
    const root = localTracker();
    write(root, {
      '.agent-dev/issues/I-0001-a.md': ISSUE('I-0001', { status: 'wontfix', resolution: 'Not worth it.' }),
      '.agent-dev/issues/I-0002-b.md': ISSUE('I-0002', { status: 'resolved', type: 'decision', requirements: 'none', resolution: 'Comma.' }),
      '.agent-dev/issues/I-0003-c.md': ISSUE('I-0003', { status: 'resolved', resolution: 'Fixed in abc123.' }),
    });
    let errs = messages(root).join('\n');
    assert.match(errs, /I-0001: a wontfix issue is a human decision and must cite exactly one approval record \(kind decision, target I-0001\)/);
    assert.match(errs, /I-0002: a resolved decision issue is a human decision and must cite/);
    assert.doesNotMatch(errs, /I-0003/);

    const forOther = grantDecision(root, 'I-0002');
    write(root, { '.agent-dev/issues/I-0001-a.md': ISSUE('I-0001', { status: 'wontfix', resolution: 'Not worth it.', approval: forOther }) });
    assert.match(messages(root).join('\n'), /I-0001: .* cites A-\S+, which is not a usable approval for kind decision, target I-0001/);

    write(root, {
      '.agent-dev/issues/I-0001-a.md': ISSUE('I-0001', { status: 'wontfix', resolution: 'Not worth it.', approval: grantDecision(root, 'I-0001') }),
      '.agent-dev/issues/I-0002-b.md': ISSUE('I-0002', { status: 'resolved', type: 'decision', requirements: 'none', resolution: 'Comma.', approval: forOther }),
    });
    assert.deepEqual(messages(root), []);
  });

  test('specs, plans and replay sessions cite issues that exist', () => {
    const root = localTracker();
    write(root, { '.agent-dev/issues/I-0001-export-header.md': ISSUE('I-0001') });
    const planned = join(root, '.features/F-001/planned.md');
    writeFileSync(planned, PLANNED('draft', 'Issues: I-0001, I-0404\n'));
    const vfs = join(root, '.features/F-001/verified.md');
    writeFileSync(vfs, VERIFIED('| F-001.R1 | File > Export | no header | failed | abc123 | .agent-dev/evidence/r1/trace.txt | I-0405 |')
      .replace('| Evidence reference |\n|---|---|---|---|---|---|', '| Evidence reference | Issue |\n|---|---|---|---|---|---|---|'));
    write(root, {
      '.agent-dev/evidence/r1/trace.txt': 'trace',
      '.agent-dev/runs/R1/plan.yaml': 'run_id: R1\nmode: full\nstatus: running\nslices:\n  - id: s1\n    status: planned\n    issue_refs: [I-0406, "#12"]\n',
      '.agent-dev/evidence/R1/s1.replay.yaml': 'status: failed\nissue_refs: [I-0407]\n',
    });
    const errs = messages(root).join('\n');
    for (const re of [/planned.md: Issues cites I-0404, which has no file/, /F-001.R1: Issue cites I-0405, which has no file/,
      /slice s1: issue_refs cites I-0406, which has no file/, /slice s1: issue_refs cites "#12", which is not a local issue ID/,
      /s1.replay.yaml: issue_refs cites I-0407, which has no file/]) {
      assert.match(errs, re);
    }
    assert.doesNotMatch(errs, /I-0001/);

    writeFileSync(vfs, readFileSync(vfs, 'utf8').replace('| I-0405 |', '| - |'));
    assert.match(warnings(root).join('\n'), /F-001.R1: a failed claim cites no issue/);
  });

  test('a slice cannot be verified while an open defect covers one of its requirements', () => {
    const root = localTracker();
    const plan = (status) => `run_id: R1\nmode: full\nstatus: running\nslices:\n  - id: s1\n    status: ${status}\n    requirement_refs: [F-001.R1]\n    evidence_refs: [.agent-dev/evidence/r1/trace.txt]\n`;
    write(root, {
      '.agent-dev/evidence/r1/trace.txt': 'trace',
      '.agent-dev/issues/I-0001-export-header.md': ISSUE('I-0001'),
      '.agent-dev/issues/I-0002-follow-up.md': ISSUE('I-0002', { type: 'follow-up' }),
      '.agent-dev/runs/R1/plan.yaml': plan('verified'),
    });
    assert.match(messages(root).join('\n'), /slice s1: cannot be verified while defect I-0001 is open on F-001.R1/);
    assert.doesNotMatch(messages(root).join('\n'), /I-0002/);

    write(root, { '.agent-dev/runs/R1/plan.yaml': plan('in-progress') });
    assert.deepEqual(messages(root), []);

    write(root, {
      '.agent-dev/runs/R1/plan.yaml': plan('verified'),
      '.agent-dev/issues/I-0001-export-header.md': ISSUE('I-0001', { status: 'resolved', resolution: 'Header restored in abc123.' }),
    });
    assert.deepEqual(messages(root), []);
  });
});

const GITHUB_TRACKER = `# Issue tracker: GitHub\n\nTracker: github\nRepository: acme/shop\nFiling: autonomous\nTemplate version: ${TRACKER_TEMPLATE_VERSION}\n`;
const ghIssue = (overrides) => ({
  number: 7, title: 'Export drops the header row', state: 'OPEN', stateReason: '', labels: [{ name: 'solo:defect' }, { name: 'priority' }],
  assignees: [], comments: [], url: 'https://github.com/acme/shop/issues/7', blockedBy: { nodes: [], totalCount: 0 }, parent: null,
  updatedAt: '2026-12-10T10:00:00Z',
  body: 'Feature: F-001\nRequirements: F-001.R1\nSource: e2e-review R1\n\n## Description\nNo header row.\n\n## Comments\n<placeholder>\n',
  ...overrides,
});
const ghOnly = (byLabel) => ({ runGh: fakeGh(byLabel).runGh });
const fakeGh = (byLabel) => {
  const calls = [];
  const runGh = (args) => {
    calls.push(args);
    return JSON.stringify(byLabel[args[args.indexOf('--label') + 1]] ?? []);
  };
  return { calls, runGh };
};

describe('GitHub issues mirrored locally', () => {
  const githubProject = () => { const root = baseline(); write(root, { '.agent-dev/issue-tracker.md': GITHUB_TRACKER }); return root; };
  const mirror = (root, n) => readFileSync(join(root, `.agent-dev/issues/GH-${n}.md`), 'utf8');

  test('sync writes each solo-labelled issue as a mirror file, read only from the configured repository', () => {
    const root = githubProject();
    const { calls, runGh } = fakeGh({ 'solo:defect': [ghIssue({ assignees: [{ login: 'dev' }], parent: { number: 3, state: 'OPEN' } })] });
    const res = syncGitHubIssues(root, { runGh });
    assert.deepEqual(res.written, [7]);
    assert.deepEqual(calls.map((a) => [a[0], a[1], a[a.indexOf('--repo') + 1], a[a.indexOf('--label') + 1]]),
      ['defect', 'gap', 'decision', 'follow-up', 'harness', 'feature'].map((t) => ['issue', 'list', 'acme/shop', `solo:${t}`]));
    assert.equal(mirror(root, 7), `# #7: Export drops the header row

Status: in-progress
Type: defect
Feature: F-001
Requirements: F-001.R1
Blocked by: none
Source: e2e-review R1
Approval: none
Parent: #3
GitHub: https://github.com/acme/shop/issues/7
Updated: 2026-12-10T10:00:00Z
Mirror: written by "solo sync-issues"; change the issue on GitHub, then sync again

## Description
No header row.

## Comments

## Resolution
`);
    assert.deepEqual(messages(root), []);
    assert.deepEqual(syncGitHubIssues(root, { runGh }).unchanged, [7]);
  });

  test('status comes from GitHub state, blockers and assignees; the last comment resolves a closed issue', () => {
    const root = githubProject();
    const comment = (body) => ({ createdAt: '2026-12-11T09:00:00Z', author: { login: 'dev' }, body });
    syncGitHubIssues(root, ghOnly({
      'solo:defect': [
        ghIssue({ number: 1, blockedBy: { nodes: [{ number: 2, state: 'OPEN' }], totalCount: 1 } }),
        ghIssue({ number: 2 }),
        ghIssue({ number: 3, state: 'CLOSED', stateReason: 'COMPLETED', comments: [comment('Looking.'), comment('Fixed in abc123.')] }),
        ghIssue({ number: 4, state: 'CLOSED', stateReason: 'NOT_PLANNED', comments: [comment('Out of scope.')] }),
      ],
    }));
    const header = (n, field) => mirror(root, n).match(new RegExp(`^${field}: (.*)$`, 'm'))[1];
    assert.deepEqual([1, 2, 3, 4].map((n) => header(n, 'Status')), ['blocked', 'open', 'resolved', 'wontfix']);
    assert.equal(header(1, 'Blocked by'), '#2');
    assert.match(mirror(root, 3), /## Resolution\nFixed in abc123\.\n$/);
    assert.match(mirror(root, 3), /### 2026-12-11T09:00:00Z dev\nLooking\./);
    assert.match(messages(root).join('\n'), /#4: a wontfix issue is a human decision and must cite exactly one approval record \(kind decision, target #4\)/);
  });

  test('mirrored issues are checked against the feature map; unknown references are reported', () => {
    const root = githubProject();
    syncGitHubIssues(root, ghOnly({
      'solo:gap': [ghIssue({ number: 5, labels: [{ name: 'solo:gap' }], body: 'Feature: F-404\nRequirements: none\nBlocked by: #99\n' })],
      'solo:defect': [ghIssue({ number: 6, body: 'Feature: F-001\nRequirements: F-001.R9\n' })],
    }));
    write(root, { '.agent-dev/runs/R1/plan.yaml': 'run_id: R1\nmode: full\nstatus: running\nslices:\n  - id: s1\n    status: planned\n    issue_refs: ["#5", "#77", I-0001, x]\n' });
    const errs = messages(root).join('\n');
    assert.match(errs, /#5: Feature F-404 is not in .features\/index.md/);
    assert.match(errs, /#6: F-001.R9 is not a requirement in F-001\/planned.md/);
    assert.match(errs, /issue_refs cites I-0001, which has no file/);
    assert.match(errs, /issue_refs cites "x", which is not a github issue reference/);
    const ws = validateProject(root).warnings.map((w) => w.message).join('\n');
    assert.match(ws, /#5: blocker #99 is not in the mirror/);
    assert.match(ws, /issue_refs cites #77, which is not in the local mirror/);
    assert.doesNotMatch(ws, /cites #5/);
  });

  test('sync removes mirrors of issues that lost their label and refuses a non-GitHub tracker', () => {
    const root = githubProject();
    syncGitHubIssues(root, ghOnly({ 'solo:defect': [ghIssue({ number: 1 }), ghIssue({ number: 2 })] }));
    write(root, { '.agent-dev/issues/I-0001-local.md': ISSUE('I-0001') });
    const res = syncGitHubIssues(root, ghOnly({ 'solo:defect': [ghIssue({ number: 2 })] }));
    assert.deepEqual(res.removed, [1]);
    assert.deepEqual(readdirSync(join(root, '.agent-dev/issues')).sort(), ['GH-2.md', 'I-0001-local.md']);

    write(root, { '.agent-dev/issue-tracker.md': readFileSync(join(repo, 'templates/issue-tracker-local.md'), 'utf8') });
    assert.throws(() => syncGitHubIssues(root, ghOnly({})), /must say "Tracker: github"/);
    const r = cli(root, 'sync-issues');
    assert.equal(r.status, 3);
    assert.match(r.stderr, /must say "Tracker: github"/);
  });
});

const FEATURE_ISSUE = (id, { status = 'open', feature = 'F-001', parent = 'none', approval = 'none', resolution = '', description = 'Anyone with a workspace can export its rows as a CSV file from File > Export and open it in a spreadsheet.', records } = {}) => `# ${id}: Export data

Status: ${status}
Type: feature
Feature: ${feature}
Requirements: none
Blocked by: none
Parent: ${parent}
Source: refine
Approval: ${approval}

## Description
${description}

## Feature records
${records ?? `- Planned Feature Spec: \`.features/${feature}/planned.md\`\n- Verified Feature Spec: \`.features/${feature}/verified.md\`\n- Feature map: \`.features/index.md\`, row ${feature}`}

## Comments

## Resolution
${resolution}
`;

const withFeatureIssues = (root, cells) => {
  const index = join(root, '.features/index.md');
  let text = readFileSync(index, 'utf8')
    .replace('| Interop tool IDs | Dependencies |\n|---|---|---|---|---|---|---|---|', '| Interop tool IDs | Dependencies | Feature issues |\n|---|---|---|---|---|---|---|---|---|');
  for (const [featureId, value] of Object.entries(cells)) text = text.replace(new RegExp(`^(\\| ${featureId} \\|.*\\|)$`, 'm'), `$1 ${value} |`);
  writeFileSync(index, text);
};

describe('feature issues', () => {
  const warnings = (root) => validateProject(root).warnings.map((w) => `${w.file}: ${w.message}`);
  const linkedFeatureIssue = (issue = FEATURE_ISSUE('I-0001')) => {
    const root = localTracker();
    write(root, { '.agent-dev/issues/I-0001-export-data.md': issue });
    withFeatureIssues(root, { 'F-001': 'I-0001' });
    return root;
  };

  test('a feature issue built from the template, linked from the feature map, validates', () => {
    const fromTemplate = readFileSync(join(repo, 'templates/feature-issue.md'), 'utf8')
      .replace('# I-0001: <the feature\'s user-facing name, in the glossary\'s vocabulary>', '# I-0001: Export data')
      .replace(/^Status: .*$/m, 'Status: open')
      .replace(/^(Feature): .*$/m, '$1: F-001')
      .replace(/^(Requirements|Blocked by|Parent|Approval): .*$/gm, '$1: none')
      .replace(/^Source: .*$/m, 'Source: refine')
      .replace(/^<What the feature does[^\n]*$/m, 'Export rows as a CSV file from File > Export.')
      .replaceAll('<feature ID>', 'F-001')
      .replace(/^<Append dated entries[^\n]*$/m, '')
      .replace(/^<Required once Status[^\n]*$/m, '');
    const root = linkedFeatureIssue(fromTemplate);
    assert.deepEqual(messages(root), []);
    assert.deepEqual(warnings(root), []);
  });

  test('a project without feature issues or the Feature issues column stays valid', () => {
    const root = localTracker();
    assert.deepEqual(messages(root), []);
    withFeatureIssues(root, { 'F-001': '-' });
    assert.deepEqual(messages(root), []);
    assert.deepEqual(warnings(root), []);
  });

  test('linking a feature issue to an approved spec needs no new approval', () => {
    const root = linkedFeatureIssue();
    const planned = join(root, '.features/F-001/planned.md');
    const out = cli(root, 'approve', '--kind', 'pfs', '--target', 'F-001', '--by', 'tester', '--json');
    assert.equal(out.status, 0, out.stderr);
    const { id, revision } = JSON.parse(out.stdout);
    setHeader(planned, 'approved', revision, id);
    const approvedSpec = readFileSync(planned, 'utf8');
    write(root, { '.agent-dev/issues/I-0002-export-data-scheduling.md': FEATURE_ISSUE('I-0002', { parent: 'I-0001' }) });
    const index = join(root, '.features/index.md');
    writeFileSync(index, readFileSync(index, 'utf8').replace('| I-0001 |', '| I-0001, I-0002 |'));
    assert.equal(readFileSync(planned, 'utf8'), approvedSpec);
    assert.deepEqual(messages(root), []);
  });

  test('a feature issue describes its feature and names its records', () => {
    const root = localTracker();
    write(root, {
      '.features/F-002/planned.md': PLANNED().replaceAll('F-001', 'F-002'),
      '.agent-dev/issues/I-0001-a.md': FEATURE_ISSUE('I-0001', { feature: 'none' }),
      '.agent-dev/issues/I-0002-b.md': FEATURE_ISSUE('I-0002', { description: '<What the feature does and for whom>' }),
      '.agent-dev/issues/I-0003-c.md': FEATURE_ISSUE('I-0003').replace(/## Feature records[\s\S]*?\n\n/, ''),
      '.agent-dev/issues/I-0004-d.md': FEATURE_ISSUE('I-0004', { records: '- `.features/F-001/verified.md`' }),
      '.agent-dev/issues/I-0005-e.md': FEATURE_ISSUE('I-0005', { records: '- `.features/index.md`\n- `.features/F-001/planned.md`\n- `.features/F-002/planned.md`\n- `.features/F-001/notes.md`' }),
    });
    const index = join(root, '.features/index.md');
    writeFileSync(index, `${readFileSync(index, 'utf8').trimEnd()}\n| F-002 | Import data | File menu, Import | [planned](F-002/planned.md) | - | - | - | - |\n`);
    const errs = messages(root).join('\n');
    for (const re of [/I-0001: a feature issue names the feature it describes/, /I-0002: a feature issue needs a "## Description"/,
      /I-0003: a feature issue needs a "## Feature records" section/, /I-0004: "## Feature records" must name .features\/index.md/,
      /I-0004: "## Feature records" must name .features\/F-001\/planned.md/, /I-0005: "## Feature records" names .features\/F-002\/planned.md, which belongs to another feature/,
      /I-0005: "## Feature records" names .features\/F-001\/notes.md, which does not exist/]) {
      assert.match(errs, re);
    }
  });

  test('a feature issue holds no verification state; comments may', () => {
    const state = {
      'an evidence section': '\n## Evidence\n.agent-dev/evidence/r1/trace.txt\n',
      'an acceptance checklist': '\n- [x] F-001.R1 exports a CSV\n- [ ] F-001.R2 keeps the header\n',
      'a requirement status table': '\n| Requirement ID | Status |\n|---|---|\n| F-001.R1 | verified |\n',
      'an evidence table': '\n| Journey | Tested revision |\n|---|---|\n| Export | abc123 |\n',
    };
    for (const [name, extra] of Object.entries(state)) {
      const root = linkedFeatureIssue(FEATURE_ISSUE('I-0001').replace('\n## Feature records', `${extra}\n## Feature records`));
      assert.match(messages(root).join('\n'), /I-0001: a feature issue describes the feature and holds no verification state/, name);
    }
    const root = linkedFeatureIssue(FEATURE_ISSUE('I-0001').replace('## Comments\n', '## Comments\n\n2026-12-10 human: still to do\n- [ ] announce it\n'));
    assert.deepEqual(messages(root), []);
  });

  test('the feature map lists only feature issues of its own feature, and every feature issue is listed', () => {
    const root = localTracker();
    write(root, {
      '.agent-dev/issues/I-0001-export-data.md': FEATURE_ISSUE('I-0001'),
      '.agent-dev/issues/I-0002-export-header.md': ISSUE('I-0002'),
      '.agent-dev/issues/I-0003-export-data-scheduling.md': FEATURE_ISSUE('I-0003'),
    });
    withFeatureIssues(root, { 'F-001': 'I-0002, I-0404' });
    const errs = messages(root).join('\n');
    assert.match(errs, /F-001: Feature issues lists I-0002, a defect issue; list only feature issues there/);
    assert.match(errs, /F-001: Feature issues cites I-0404, which has no file/);
    const ws = warnings(root).join('\n');
    assert.match(ws, /F-001: feature issue I-0001 is not listed in the "Feature issues" column/);
    assert.match(ws, /F-001: feature issue I-0003 is not listed/);

    write(root, { '.features/F-002/planned.md': PLANNED().replaceAll('F-001', 'F-002') });
    const index = join(root, '.features/index.md');
    writeFileSync(index, `${readFileSync(index, 'utf8').replace('| I-0002, I-0404 |', '| I-0001 |').trimEnd()}\n| F-002 | Import data | File menu, Import | [planned](F-002/planned.md) | - | - | - | - | I-0003 |\n`);
    assert.match(messages(root).join('\n'), /F-002: Feature issues lists I-0003, which describes F-001/);
  });

  test('the PFS Issues line never cites a feature issue', () => {
    const root = linkedFeatureIssue();
    write(root, { '.agent-dev/issues/I-0002-export-header.md': ISSUE('I-0002') });
    writeFileSync(join(root, '.features/F-001/planned.md'), PLANNED('draft', 'Issues: I-0002, I-0001\n'));
    const errs = messages(root);
    assert.equal(errs.length, 1, errs.join('\n'));
    assert.match(errs[0], /planned.md: Issues cites feature issue I-0001; the Issues line lists the issues this feature resolves/);
  });

  test('a feature issue closes only when the human says the feature has shipped', () => {
    const root = linkedFeatureIssue(FEATURE_ISSUE('I-0001', { status: 'resolved', resolution: 'Shipped in v1.4 (abc123).' }));
    assert.match(messages(root).join('\n'), /I-0001: a shipped feature issue is a human decision; it cites an acceptance of F-001 that covers ship, or it must cite exactly one approval record \(kind decision, target I-0001\)/);
    const shipped = grantDecision(root, 'I-0001');
    write(root, { '.agent-dev/issues/I-0001-export-data.md': FEATURE_ISSUE('I-0001', { status: 'resolved', resolution: 'Shipped in v1.4 (abc123).', approval: shipped }) });
    assert.deepEqual(messages(root), []);
  });

  test('gaps, defects and parts of a feature may sit under its feature issue', () => {
    const root = linkedFeatureIssue();
    const child = (id, parent, feature = 'F-001') => ISSUE(id, { feature, requirements: feature === 'F-001' ? 'F-001.R1' : 'none' })
      .replace('Blocked by: none\n', `Blocked by: none\nParent: ${parent}\n`);
    write(root, {
      '.agent-dev/issues/I-0002-a.md': child('I-0002', 'I-0001'),
      '.agent-dev/issues/I-0003-b.md': child('I-0003', 'I-0404'),
      '.agent-dev/issues/I-0004-c.md': child('I-0004', 'I-0004'),
      '.agent-dev/issues/I-0005-d.md': child('I-0005', 'I-0001', 'none'),
    });
    const errs = messages(root).join('\n');
    assert.doesNotMatch(errs, /I-0002/);
    assert.match(errs, /I-0003: Parent names I-0404, which has no file/);
    assert.match(errs, /I-0004: an issue cannot be its own parent/);
    assert.match(errs, /I-0005: parent I-0001 is the feature issue for F-001, so Feature must be F-001/);
  });

  test('GitHub feature issues are mirrored with their sub-issues and checked against the feature map', () => {
    const root = baseline();
    write(root, { '.agent-dev/issue-tracker.md': GITHUB_TRACKER });
    const body = FEATURE_ISSUE('#2').replace(/^# .*\n\n/, '').replace(/^(Status|Type|Parent): .*\n/gm, '');
    syncGitHubIssues(root, ghOnly({
      'solo:feature': [ghIssue({ number: 2, title: 'Export data', labels: [{ name: 'solo:feature' }], body })],
      'solo:gap': [ghIssue({ number: 3, labels: [{ name: 'solo:gap' }], parent: { number: 2, state: 'OPEN' } })],
    }));
    const mirrored = readFileSync(join(root, '.agent-dev/issues/GH-2.md'), 'utf8');
    assert.match(mirrored, /^Type: feature$/m);
    assert.match(mirrored, /## Feature records\n- Planned Feature Spec: `.features\/F-001\/planned.md`/);
    assert.match(readFileSync(join(root, '.agent-dev/issues/GH-3.md'), 'utf8'), /^Parent: #2$/m);
    assert.deepEqual(messages(root), []);
    assert.match(validateProject(root).warnings.map((w) => w.message).join('\n'), /F-001: feature issue #2 is not listed/);

    withFeatureIssues(root, { 'F-001': '#2' });
    assert.deepEqual(validateProject(root).warnings, []);

    writeFileSync(join(root, '.features/index.md'), readFileSync(join(root, '.features/index.md'), 'utf8').replace('| #2 |', '| #3 |'));
    assert.match(messages(root).join('\n'), /F-001: Feature issues lists #3, a gap issue/);
  });
});

describe('Claude Code settings for the sandbox', () => {
  const covers = (patterns, command) => patterns.some((p) => command === p.slice(0, -2) || command.startsWith(p.slice(0, -1)));
  const prescribed = (template, cli) => [...readFileSync(join(repo, 'templates', template), 'utf8').matchAll(new RegExp(`\`(${cli} [^\`]+)\``, 'g'))].map((m) => m[1]);

  test('the base settings are the template, and no tracker CLI leaves the sandbox without a remote tracker', () => {
    assert.deepEqual(JSON.parse(readFileSync(join(repo, 'templates/claude-settings.json'), 'utf8')), BASE_CLAUDE_SETTINGS);
    for (const tracker of [null, 'local', 'other']) assert.deepEqual(soloClaudeSettings({ tracker, filing: 'autonomous' }), BASE_CLAUDE_SETTINGS);
    assert.deepEqual(soloClaudeSettings({ localServers: true }).sandbox.network, { allowLocalBinding: true });
    const github = soloClaudeSettings({ tracker: 'github', filing: 'autonomous' }).sandbox.excludedCommands;
    assert.deepEqual(github.slice(0, 4), ['solo operation assign *', 'solo operation commit *', 'solo operation integrate *', 'solo operation base *'], 'the sandbox makes .git/worktrees read-only, so the operation creates its worktrees outside it');
    assert.ok(github.includes('gh issue create *') && github.includes('solo sync-issues *'), 'tracker commands are added, not substituted');
    assert.equal('enableWeakerNetworkIsolation' in soloClaudeSettings({ tracker: 'github', filing: 'autonomous', localServers: true }).sandbox, false);
  });

  test('autonomous filing lets out every tracker command the tracker file prescribes, and a portable sync-issues', () => {
    const github = trackerSandboxExclusions('github', 'autonomous');
    for (const c of prescribed('issue-tracker-github.md', 'gh')) assert.ok(covers(github, c), `not excluded: ${c}`);
    assert.ok(covers(github, 'solo sync-issues') && covers(github, 'solo sync-issues --json'));
    assert.ok(github.every((p) => /^(gh|solo) [a-z -]+ \*$/.test(p)), `machine-specific or unanchored entry in ${github}`);
    const gitlab = trackerSandboxExclusions('gitlab', 'autonomous');
    for (const c of prescribed('issue-tracker-gitlab.md', 'glab')) assert.ok(covers(gitlab, c), `not excluded: ${c}`);
    assert.ok(!gitlab.some((p) => p.startsWith('solo ')));
  });

  test('tracker commands are written as standalone calls with no piped input', () => {
    for (const template of ['issue-tracker-github.md', 'issue-tracker-gitlab.md']) {
      const text = readFileSync(join(repo, 'templates', template), 'utf8');
      assert.doesNotMatch(text, /--(body|description)-file -/, template);
      for (const c of [...prescribed(template, 'gh'), ...prescribed(template, 'glab')]) assert.doesNotMatch(c, /[|;]|&&|\$\(|(^|\s)\d*[<>]{1,2}(\s|$)/, c);
    }
  });

  test('draft-only filing lets out only reads, and the hook blocks every write autonomous filing would let out', () => {
    for (const tracker of ['github', 'gitlab']) {
      const draft = trackerSandboxExclusions(tracker, 'draft-only');
      const auto = trackerSandboxExclusions(tracker, 'autonomous');
      assert.ok(draft.length && draft.every((p) => !isTrackerWrite(p.slice(0, -2))), `${tracker}: ${draft}`);
      const writesOnlyWhenAutonomous = auto.filter((p) => !draft.includes(p));
      assert.ok(writesOnlyWhenAutonomous.length);
      for (const p of writesOnlyWhenAutonomous) assert.ok(isTrackerWrite(p.slice(0, -2)), `${p} would escape the sandbox but the hook does not treat it as a write`);
    }
    const root = baseline();
    write(root, { '.agent-dev/issue-tracker.md': GITHUB_TRACKER.replace('Filing: autonomous', 'Filing: draft-only') });
    const autonomousOnly = trackerSandboxExclusions('github', 'autonomous').filter((p) => !trackerSandboxExclusions('github', 'draft-only').includes(p));
    for (const [k, p] of autonomousOnly.entries()) {
      const command = `${p.slice(0, -2)} 7 --repo acme/shop`;
      assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: `s${k}`, tool_input: { command } }).status, 2, command);
    }
  });

  test('merging keeps existing keys and entries, adds what is missing, and reports replaced values', () => {
    const existing = {
      model: 'opus',
      permissions: { allow: ['Bash(npm test)'], deny: ['Edit(/.agent-dev/approvals.jsonl)', 'Read(.env)'] },
      sandbox: { enabled: false, enableWeakerNetworkIsolation: true, excludedCommands: ['docker *', 'gh issue list *'], filesystem: { denyRead: ['~/secrets'] } },
    };
    const required = soloClaudeSettings({ tracker: 'github', filing: 'autonomous', localServers: true });
    const { settings, changed } = mergeClaudeSettings(existing, required);
    assert.equal(settings.model, 'opus');
    assert.deepEqual(settings.permissions.allow, ['Bash(npm test)']);
    assert.deepEqual(settings.permissions.deny, ['Edit(/.agent-dev/approvals.jsonl)', 'Read(.env)', ...BASE_CLAUDE_SETTINGS.permissions.deny.filter((d) => d !== 'Edit(/.agent-dev/approvals.jsonl)')]);
    assert.equal(settings.sandbox.enabled, true);
    assert.equal(settings.sandbox.allowUnsandboxedCommands, false);
    assert.equal(settings.sandbox.enableWeakerNetworkIsolation, true);
    assert.deepEqual(settings.sandbox.excludedCommands.slice(0, 2), ['docker *', 'gh issue list *']);
    assert.equal(settings.sandbox.excludedCommands.filter((c) => c === 'gh issue list *').length, 1);
    assert.ok(settings.sandbox.excludedCommands.includes('solo sync-issues *'));
    assert.deepEqual(settings.sandbox.filesystem, { denyRead: ['~/secrets'], denyWrite: BASE_CLAUDE_SETTINGS.sandbox.filesystem.denyWrite });
    assert.deepEqual(settings.sandbox.network, { allowLocalBinding: true });
    assert.deepEqual(changed, [{ key: 'sandbox.enabled', from: false, to: true }]);
    assert.deepEqual(existing.sandbox.excludedCommands, ['docker *', 'gh issue list *']);

    const again = mergeClaudeSettings(settings, required);
    assert.deepEqual(again, { settings, changed: [] });
    assert.throws(() => mergeClaudeSettings([], required), /must hold a JSON object/);
  });

  test('solo claude-settings prints the project settings merged with what its tracker needs, and writes nothing', () => {
    const root = baseline();
    write(root, {
      '.agent-dev/issue-tracker.md': GITHUB_TRACKER,
      '.claude/settings.json': JSON.stringify({ sandbox: { enabled: false, excludedCommands: ['node /Users/someone/solo-check.mjs sync-issues'] } }),
    });
    const before = readFileSync(join(root, '.claude/settings.json'), 'utf8');
    const r = solo(root, 'claude-settings', '--local-servers');
    assert.equal(r.status, 0, r.stderr);
    const printed = JSON.parse(r.stdout);
    assert.ok(printed.sandbox.excludedCommands.includes('gh issue create *'));
    assert.ok(printed.sandbox.excludedCommands.includes('node /Users/someone/solo-check.mjs sync-issues'));
    assert.equal(printed.sandbox.network.allowLocalBinding, true);
    assert.ok(printed.sandbox.excludedCommands.includes('solo sync-issues *'));
    assert.match(r.stderr, /replaces sandbox.enabled: false -> true/);
    assert.equal(readFileSync(join(root, '.claude/settings.json'), 'utf8'), before);

    const json = JSON.parse(solo(root, 'claude-settings', '--json').stdout);
    assert.equal(json.file, '.claude/settings.json');
    assert.equal(json.settings.sandbox.network, undefined);

    write(root, { '.claude/settings.json': '{ nope' });
    const bad = solo(root, 'claude-settings');
    assert.equal(bad.status, 3);
    assert.match(bad.stderr, /not valid JSON/);
  });

  test('validate warns when the tracker file was written from an older template', () => {
    const tracker = (header) => { const root = baseline(); write(root, { '.agent-dev/issue-tracker.md': header }); return validateProject(root); };
    const current = tracker(GITHUB_TRACKER);
    assert.deepEqual([current.errors, current.warnings], [[], []]);
    for (const header of [GITHUB_TRACKER.replace(/Template version: .*\n/, ''), GITHUB_TRACKER.replace(/Template version: .*/, `Template version: ${TRACKER_TEMPLATE_VERSION - 1}`)]) {
      const res = tracker(header);
      assert.deepEqual(res.errors, []);
      assert.match(res.warnings.map((w) => w.message).join('\n'), new RegExp(`issue-tracker template version .* the current one is ${TRACKER_TEMPLATE_VERSION}`));
    }
    for (const template of ['issue-tracker-github.md', 'issue-tracker-gitlab.md', 'issue-tracker-local.md']) {
      assert.match(readFileSync(join(repo, 'templates', template), 'utf8'), new RegExp(`^Template version: ${TRACKER_TEMPLATE_VERSION}$`, 'm'));
    }
  });
});

describe('solo-check stale', () => {
  const git = (root, ...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' });
  test('flags verified claims whose sources changed and unmapped changes', () => {
    const root = baseline();
    git(root, 'init', '-q');
    write(root, { 'src/export.js': 'v1\n', 'src/other.js': 'x\n', '.agent-dev/evidence/r1/trace.txt': 't' });
    git(root, 'add', '-A'); git(root, 'commit', '-qm', 'one');
    const rev = git(root, 'rev-parse', 'HEAD').trim();
    write(root, { '.features/F-001/verified.md': VERIFIED(`| F-001.R1 | File > Export | ok | verified | ${rev} | .agent-dev/evidence/r1/trace.txt |`, 'verified', '| src/export.js | handler |') });
    git(root, 'add', '-A'); git(root, 'commit', '-qm', 'two');

    let r = cli(root, 'stale', '--json');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(JSON.parse(r.stdout).stale.length, 0);

    write(root, { 'src/export.js': 'v2\n', 'src/new-surface.js': 'new\n' });
    r = cli(root, 'stale', '--since', rev, '--json');
    assert.equal(r.status, 1);
    const out = JSON.parse(r.stdout);
    assert.deepEqual(out.stale.map((s) => s.changed), [['src/export.js']]);
    assert.deepEqual(out.unmapped, ['src/new-surface.js']);
  });
});

describe('solo-check metrics', () => {
  test('rates carry numerator and denominator; zero denominators are undefined', () => {
    const root = baseline();
    const header = readFileSync(join(repo, 'templates/friction.csv'), 'utf8').trim();
    write(root, {
      '.agent-dev/friction.csv': `${header}\n2026-12-10T10:00:00Z,E1,R1,F-001,s1,lead,build,revert,D1,1,r,ev\n2026-12-10T11:00:00Z,E2,R1,F-001,s1,lead,build,retry,D1,2,r,ev\n`,
      '.agent-dev/runs/R1/metrics.json': JSON.stringify({ accepted_slices: 2, attempted_slices: 3, reverts: 1, total_cost: 4, cost_currency: 'USD' }),
    });
    const m = JSON.parse(cli(root, 'metrics', '--json').stdout);
    const rate = (label) => m.rates.find((x) => x.label === label);
    assert.equal(rate('reverts per accepted slice').value, 0.5);
    assert.equal(rate('cost per accepted slice (USD)').value, 2);
    assert.equal(rate('avoidable share of engineering interventions').value, null);
    assert.equal(m.friction_events_by_type.revert, 1);
  });
});

describe('solo CLI', () => {
  test('version and help', () => {
    const v = solo(tmp(), '--version');
    assert.equal(v.status, 0);
    assert.equal(v.stdout.trim(), `solo ${SOLO_VERSION} (record format 1)`);
    assert.equal(cli(tmp(), '--version').stdout.trim(), `solo-check ${SOLO_VERSION} (record format 1)`);
    const h = solo(tmp(), '--help');
    assert.equal(h.status, 0);
    for (const c of ['validate', 'stale', 'metrics', 'hash', 'approval-status', 'approvals', 'approve']) assert.match(h.stdout, new RegExp(`^  ${c} `, 'm'));
    assert.match(h.stdout, /Exit codes/);
    for (const args of [['approve', '--help'], ['help', 'approve'], ['approve', '-h']]) {
      const r = solo(tmp(), ...args);
      assert.equal(r.status, 0, args.join(' '));
      assert.match(r.stdout, /^usage: solo approve --kind KIND/);
      assert.match(r.stdout, /--expires DATE/);
    }
    const bare = solo(tmp());
    assert.equal(bare.status, 2);
    assert.match(bare.stderr, /^usage: solo <command>/);
  });

  test('invalid arguments exit 2 with an actionable message', () => {
    const root = baseline();
    const cases = [
      [['nope'], /unknown command "nope"/],
      [['validate', '--bogus', 'x'], /validate does not take --bogus/],
      [['validate', 'extra'], /unexpected argument extra/],
      [['validate', '-x'], /unknown option -x/],
      [['approve', '--kind'], /missing value for --kind/],
      [['approve', '--kind', 'nope', '--target', 'F-001'], /--kind must be one of/],
      [['approve', '--kind', 'decision'], /--target is required/],
      [['approve', '--kind', 'decision', '--target', 'x', '--uses', '0'], /--uses must be an integer >= 1/],
      [['hash'], /hash needs a file/],
    ];
    for (const [args, expected] of cases) {
      const r = solo(root, ...args);
      assert.equal(r.status, 2, args.join(' '));
      assert.match(r.stderr, expected, args.join(' '));
      assert.match(r.stderr, /Run "solo --help" for usage/);
    }
    assert.equal(readdirSync(join(root, '.agent-dev')).includes('approvals.jsonl'), false, 'no record written on bad input');
  });

  test('finds the project from a subdirectory and reports missing context with exit 3', () => {
    const root = baseline();
    mkdirSync(join(root, 'src/deep'), { recursive: true });
    assert.equal(solo(join(root, 'src/deep'), 'validate').status, 0);
    const out = solo(join(root, 'src/deep'), 'approve', '--kind', 'decision', '--target', 'D-1', '--by', 'tester');
    assert.equal(out.status, 0, out.stderr);
    assert.ok(existsSync(join(root, '.agent-dev/approvals.jsonl')), 'recorded at the project root');
    assert.equal(existsSync(join(root, 'src/deep/.agent-dev')), false);

    const empty = tmp();
    for (const args of [['validate'], ['stale'], ['metrics'], ['approve', '--kind', 'decision', '--target', 'D-1']]) {
      const r = solo(empty, ...args);
      assert.equal(r.status, 3, args.join(' '));
      assert.match(r.stderr, /no SoloFactory project found/);
    }
    assert.equal(existsSync(join(empty, '.agent-dev')), false, 'approve does not create a project');
    let r = solo(root, 'validate', '--root', empty);
    assert.equal(r.status, 3);
    assert.match(r.stderr, /is not a SoloFactory project/);
    r = solo(root, 'validate', '--root', join(empty, 'missing'));
    assert.equal(r.status, 3);
    r = solo(root, 'hash', 'missing.md');
    assert.equal(r.status, 3);
    assert.match(r.stderr, /missing.md not found/);
  });

  test('rejects a project whose record format is newer than this runtime', () => {
    const root = baseline();
    write(root, { '.agent-dev/solo.json': '{"format": 2}\n' });
    for (const args of [['validate'], ['metrics'], ['approve', '--kind', 'decision', '--target', 'D-1', '--by', 'x']]) {
      const r = solo(root, ...args);
      assert.equal(r.status, 3, args.join(' '));
      assert.match(r.stderr, /record format 2, but SoloFactory .* supports format 1/);
    }
    assert.equal(existsSync(join(root, '.agent-dev/approvals.jsonl')), false);
    assert.match(messages(root).join('\n'), /record format 2/, 'the Stop hook sees it through validateProject');
    write(root, { '.agent-dev/solo.json': '{"format": "1"}\n' });
    assert.equal(solo(root, 'validate').status, 3);
    write(root, { '.agent-dev/solo.json': '{"format": 1}\n' });
    assert.equal(solo(root, 'validate').status, 0);
  });

  test('solo and solo-check are the same implementation', () => {
    const root = baseline();
    for (const args of [['validate', '--json'], ['metrics', '--json'], ['hash', '.features/F-001/planned.md']]) {
      const a = solo(root, ...args); const b = cli(root, ...args);
      assert.equal(a.status, b.status, args.join(' '));
      assert.equal(a.stdout, b.stdout, args.join(' '));
    }
    const skillCopy = join(repo, 'skills', 'developer', 'scripts', 'solo-check.mjs');
    const c = spawnSync(process.execPath, [skillCopy, 'hash', '.features/F-001/planned.md'], { cwd: root, encoding: 'utf8' });
    assert.equal(c.stdout, cli(root, 'hash', '.features/F-001/planned.md').stdout);
  });

  test('machine-readable output for hash and approve keeps the record format', () => {
    const root = baseline();
    const h = JSON.parse(solo(root, 'hash', '.features/F-001/planned.md', '--json').stdout);
    assert.equal(h.revision, docRevision(readFileSync(join(root, '.features/F-001/planned.md'), 'utf8')));
    const r = solo(root, 'approve', '--kind', 'pfs', '--target', 'F-001', '--by', 'tester', '--json');
    assert.equal(r.status, 0, r.stderr);
    const record = JSON.parse(r.stdout);
    const stored = JSON.parse(readFileSync(join(root, '.agent-dev/approvals.jsonl'), 'utf8').trim());
    assert.deepEqual(record, stored);
    assert.deepEqual(Object.keys(stored), ['id', 'kind', 'target', 'revision', 'scope', 'decided_by', 'timestamp', 'expires_at', 'uses']);
    assert.equal(stored.revision, h.revision);
    assert.deepEqual(messages(root), []);
  });
});

describe('approval inspection and validation', () => {
  const status = (root, ...args) => {
    const r = solo(root, 'approval-status', ...args, '--json');
    return { code: r.status, ...JSON.parse(r.stdout) };
  };
  const approve = (root, ...args) => {
    const r = solo(root, 'approve', ...args, '--by', 'human', '--json');
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const ledger = (root) => join(root, '.agent-dev/approvals.jsonl');
  const LEGACY_PFS = (revision) => JSON.stringify({ id: 'A-20261201T090000Z-ab12', kind: 'pfs', target: 'F-001', revision, scope: null, decided_by: 'Dev', timestamp: '2026-12-01T09:00:00.000Z', expires_at: null, uses: null });

  test('a valid human approval is discovered without being told its ID', () => {
    const root = baseline();
    const planned = join(root, '.features/F-001/planned.md');
    const recorded = approve(root, '--kind', 'pfs', '--target', 'F-001');
    const found = status(root, '--kind', 'pfs', '--target', 'F-001');
    assert.equal(found.code, 0);
    assert.equal(found.status, 'valid');
    assert.equal(found.approval.id, recorded.id);
    assert.equal(found.revision, docRevision(readFileSync(planned, 'utf8')));
    assert.equal(solo(root, 'approval-status', '--kind', 'pfs', '--target', 'F-001').stdout.split(' ')[1], recorded.id);
  });

  test('the verification workflow proceeds from the ledger alone', () => {
    const root = baseline();
    const bash = (command) => hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: 'wf', tool_input: { command } });
    const after = () => hook(root, 'post-tool-use', { tool_name: 'Bash', tool_use_id: 'wf', tool_input: {} });
    write(root, { '.features/F-001/verification.md': '# Verification strategy: F-001\n\nStatus: draft\nRevision: pending\nApproval: pending\n\n## Checks\nExport test.\n' });
    approve(root, '--kind', 'strategy', '--target', 'F-001');

    const command = 'solo approval-status --kind strategy --target F-001 --json && cat .agent-dev/approvals.jsonl | jq -r .id';
    assert.equal(bash(command).status, 0);
    const found = status(root, '--kind', 'strategy', '--target', 'F-001');
    assert.equal(after().status, 0);
    setHeader(join(root, '.features/F-001/verification.md'), 'approved', found.revision, found.approval.id);
    assert.deepEqual(messages(root), []);
  });

  test('approvals are not reused outside their kind, target or revision', () => {
    const root = baseline();
    const planned = join(root, '.features/F-001/planned.md');
    const pfs = approve(root, '--kind', 'pfs', '--target', 'F-001');
    assert.equal(status(root, '--kind', 'strategy', '--target', 'F-001').status, 'missing');
    assert.equal(status(root, '--kind', 'pfs', '--target', 'F-002').status, 'missing');
    const misused = status(root, '--kind', 'strategy', '--target', 'F-001', '--id', pfs.id);
    assert.equal(misused.code, 1);
    assert.equal(misused.status, 'scope-mismatch');

    const decision = approve(root, '--kind', 'decision', '--target', 'D-1');
    setHeader(planned, 'approved', pfs.revision, decision.id);
    assert.match(messages(root).join('\n'), /cites A-\S+, which is not a usable approval for kind pfs, target F-001.*scope-mismatch/);
    setHeader(planned, 'approved', pfs.revision, `${pfs.id} ${decision.id}`);
    assert.match(messages(root).join('\n'), /must cite exactly one approval record.*it cites 2/);
    setHeader(planned, 'approved', pfs.revision, pfs.id);
    assert.deepEqual(messages(root), []);
  });

  test('a stale revision is rejected', () => {
    const root = baseline();
    const planned = join(root, '.features/F-001/planned.md');
    const pfs = approve(root, '--kind', 'pfs', '--target', 'F-001');
    writeFileSync(planned, readFileSync(planned, 'utf8').replace('Export a CSV', 'Export a CSV or JSON'));
    const res = status(root, '--kind', 'pfs', '--target', 'F-001');
    assert.equal(res.code, 1);
    assert.equal(res.status, 'stale');
    assert.deepEqual(res.candidates.map((c) => [c.id, c.reasons]), [[pfs.id, ['revision-mismatch']]]);
    assert.equal(status(root, '--kind', 'pfs', '--target', 'F-001', '--revision', pfs.revision).status, 'valid');
    assert.equal(status(root, '--kind', 'pfs', '--target', 'F-404').status, 'missing');
  });

  test('expired and used-up approvals are rejected', () => {
    const root = baseline();
    approve(root, '--kind', 'decision', '--target', 'D-1', '--expires', '2020-01-01T00:00:00Z');
    assert.equal(status(root, '--kind', 'decision', '--target', 'D-1').status, 'expired');
    const once = approve(root, '--kind', 'decision', '--target', 'D-2', '--uses', '1');
    assert.equal(status(root, '--kind', 'decision', '--target', 'D-2').uses_remaining, 1);
    write(root, { '.agent-dev/approval-uses.jsonl': JSON.stringify({ approval_id: once.id, target: 'D-2', timestamp: '2026-12-10T10:00:00Z' }) + '\n' });
    assert.equal(status(root, '--kind', 'decision', '--target', 'D-2').status, 'exhausted');
  });

  test('missing, malformed and ambiguous records fail closed', () => {
    const root = baseline();
    assert.equal(status(root, '--kind', 'pfs', '--target', 'F-001').status, 'missing');
    const revision = docRevision(readFileSync(join(root, '.features/F-001/planned.md'), 'utf8'));
    const record = JSON.parse(LEGACY_PFS(revision));

    writeFileSync(ledger(root), JSON.stringify({ ...record, decided_by: '' }) + '\n');
    let res = status(root, '--kind', 'pfs', '--target', 'F-001');
    assert.equal(res.status, 'malformed');
    assert.deepEqual(res.candidates[0].problems, ['approval needs decided_by']);

    writeFileSync(ledger(root), `${JSON.stringify(record)}\n${JSON.stringify({ ...record, scope: 'other' })}\n`);
    res = status(root, '--kind', 'pfs', '--target', 'F-001');
    assert.equal(res.status, 'ambiguous');
    assert.equal(status(root, '--kind', 'pfs', '--target', 'F-001', '--id', record.id).status, 'ambiguous');

    writeFileSync(ledger(root), `${JSON.stringify(record)}\n{"id": "A-broken\n`);
    res = status(root, '--kind', 'pfs', '--target', 'F-001');
    assert.equal(res.status, 'ledger-invalid');
    assert.match(res.ledger_problems[0].message, /invalid JSON/);
    assert.equal(solo(root, 'approvals').status, 1);

    writeFileSync(ledger(root), `${JSON.stringify(record)}\n`);
    write(root, { '.agent-dev/approval-uses.jsonl': '{"approval_id":"A-20260101T000000Z-ffff","target":"x","timestamp":"2026-12-10T10:00:00Z"}\n' });
    assert.equal(status(root, '--kind', 'pfs', '--target', 'F-001').status, 'ledger-invalid');
    rmSync(join(root, '.agent-dev/approval-uses.jsonl'));
    assert.equal(status(root, '--kind', 'pfs', '--target', 'F-001').status, 'valid');
  });

  test('records written by earlier versions stay valid', () => {
    const root = baseline();
    const planned = join(root, '.features/F-001/planned.md');
    const revision = docRevision(readFileSync(planned, 'utf8'));
    const legacyInvocation = JSON.stringify({ id: 'A-20261201T090500Z-cd34', kind: 'interop-invocation', target: 'seed-data', revision: null, scope: 'seed', decided_by: 'Dev', timestamp: '2026-12-01T09:05:00.000Z', expires_at: null, uses: 1 });
    writeFileSync(ledger(root), `${LEGACY_PFS(revision)}\n${legacyInvocation}\n`);
    setHeader(planned, 'approved', revision, 'A-20261201T090000Z-ab12');
    assert.deepEqual(messages(root), []);
    assert.equal(status(root, '--kind', 'pfs', '--target', 'F-001').approval.id, 'A-20261201T090000Z-ab12');
    assert.equal(status(root, '--kind', 'interop-invocation', '--target', 'seed-data').approval.id, 'A-20261201T090500Z-cd34');
  });

  test('approvals lists every record with its validity', () => {
    const root = baseline();
    const pfs = approve(root, '--kind', 'pfs', '--target', 'F-001');
    const old = approve(root, '--kind', 'decision', '--target', 'D-1', '--expires', '2020-01-01T00:00:00Z');
    const r = solo(root, 'approvals', '--json');
    assert.equal(r.status, 0, r.stderr);
    const list = JSON.parse(r.stdout).approvals;
    assert.deepEqual(list.map((a) => [a.id, a.usable, a.reasons]), [[pfs.id, true, []], [old.id, false, ['expired']]]);
    assert.deepEqual(JSON.parse(solo(root, 'approvals', '--kind', 'decision', '--json').stdout).approvals.map((a) => a.id), [old.id]);
  });
});

describe('Claude Code hook', () => {
  test('does nothing outside SoloFactory projects', () => {
    const r = hook(tmp(), 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: 'x/.agent-dev/approvals.jsonl', content: '' } });
    assert.equal(r.status, 0);
  });

  test('built-in file tools cannot write the ledger under any name', () => {
    const root = baseline();
    write(root, { '.agent-dev/approvals.jsonl': '', '.agent-dev/approval-uses.jsonl': '' });
    const denied = (tool_name, tool_input) => {
      const r = hook(root, 'pre-tool-use', { tool_name, tool_input });
      assert.equal(r.status, 2, `${tool_name} ${JSON.stringify(tool_input)}`);
      assert.match(r.stderr, /agents cannot write it/);
    };
    denied('Write', { file_path: join(root, '.agent-dev/approvals.jsonl'), content: '{}' });
    denied('Write', { file_path: '.agent-dev/approval-uses.jsonl', content: '' });
    denied('Edit', { file_path: join(root, 'src/../.agent-dev/approvals.jsonl'), old_string: 'a', new_string: 'b' });
    denied('MultiEdit', { file_path: join(root, '.agent-dev/approvals.jsonl'), edits: [] });
    denied('NotebookEdit', { notebook_path: join(root, '.agent-dev/approvals.jsonl') });
    if (process.platform !== 'linux') denied('Write', { file_path: join(root, '.agent-dev/APPROVALS.JSONL'), content: '' });
    if (process.platform !== 'win32') {
      symlinkSync(join(root, '.agent-dev/approvals.jsonl'), join(root, 'alias.jsonl'));
      symlinkSync(join(root, '.agent-dev'), join(root, 'state-alias'));
      linkSync(join(root, '.agent-dev/approvals.jsonl'), join(root, 'hardlink.jsonl'));
      denied('Write', { file_path: join(root, 'alias.jsonl'), content: '' });
      denied('Write', { file_path: join(root, 'state-alias/approval-uses.jsonl'), content: '' });
      denied('Edit', { file_path: join(root, 'hardlink.jsonl'), old_string: 'a', new_string: 'b' });
    }
    denied('Write', { file_path: join(pluginData, 'ledger-snapshots', 'x', 'y.json'), content: '{}' });
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(root, 'notes/approvals.md'), content: '' } }).status, 0);
  });

  const bashRound = (root, id, command, effect = () => {}) => {
    const pre = hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: id, tool_input: { command } });
    if (pre.status !== 0) return { pre };
    effect();
    return { pre, post: hook(root, 'post-tool-use', { tool_name: 'Bash', tool_use_id: id, tool_input: { command } }) };
  };

  test('read-only commands that name the ledger run untouched', () => {
    const root = baseline();
    const record = solo(root, 'approve', '--kind', 'decision', '--target', 'D-1', '--by', 'human').status;
    assert.equal(record, 0);
    const reads = [
      'cat docs/vision.md .features/index.md .features/F-001/planned.md .agent-dev/approvals.jsonl; git log --oneline | head',
      'cat .agent-dev/approvals.jsonl',
      "sed -n '1,5p' .agent-dev/approvals.jsonl",
      "awk -F, '{print $1}' .agent-dev/approvals.jsonl | sort -u",
      'node -e "console.log(require(\'fs\').readFileSync(\'.agent-dev/approvals.jsonl\', \'utf8\'))"',
      'python3 -c "print(open(\'.agent-dev/approvals.jsonl\').read())"',
      'echo "ids: $(jq -r .id .agent-dev/approvals.jsonl)"',
      'find .agent-dev -name "approval*.jsonl" -print0 | xargs -0 wc -l',
      'grep -c interop .agent-dev/approvals.jsonl > /tmp/count.txt',
      'cat <<EOF\n$(cat .agent-dev/approvals.jsonl)\nEOF',
      'solo approvals --json; solo approval-status --kind decision --target D-1',
      'grep -n approve runtime/solo-check.mjs',
    ];
    for (const [k, command] of reads.entries()) {
      const { pre, post } = bashRound(root, `read-${k}`, command);
      assert.equal(pre.status, 0, `${command}\n${pre.stderr}`);
      assert.equal(post.status, 0, `${command}\n${post.stderr}`);
    }
  });

  test('a Bash command that changes the ledger is undone and reported', () => {
    const root = baseline();
    const file = join(root, '.agent-dev/approvals.jsonl');
    const uses = join(root, '.agent-dev/approval-uses.jsonl');
    assert.equal(solo(root, 'approve', '--kind', 'decision', '--target', 'D-1', '--by', 'human', '--uses', '1').status, 0);
    const genuine = readFileSync(file, 'utf8');
    const id = JSON.parse(genuine).id;
    const consumed = JSON.stringify({ approval_id: id, target: 'D-1', timestamp: '2026-12-10T10:00:00Z' }) + '\n';
    writeFileSync(uses, consumed);
    const forged = JSON.stringify({ ...JSON.parse(genuine), id: 'A-20261210T100000Z-beef', kind: 'pfs', target: 'F-001' }) + '\n';
    const mutations = [
      ['echo {...} >> .agent-dev/approvals.jsonl', () => appendFileSync(file, forged)],
      ['solo approve --kind decision --target D-9', () => assert.equal(solo(root, 'approve', '--kind', 'decision', '--target', 'D-9', '--by', 'agent').status, 0)],
      ["python3 -c \"open('.agent-dev/appr' + 'ovals.jsonl', 'w')\"", () => writeFileSync(file, '')],
      ['rm .agent-dev/approvals.jsonl', () => rmSync(file)],
      ['./tools/rewrite-ledger', () => writeFileSync(file, genuine.replace('"uses":1', '"uses":99'))],
      ['git checkout -- .agent-dev', () => writeFileSync(uses, '')],
      ['sed -i "" 1d .agent-dev/approval-uses.jsonl', () => rmSync(uses)],
    ];
    for (const [k, [command, effect]] of mutations.entries()) {
      const { pre, post } = bashRound(root, `write-${k}`, command, effect);
      assert.equal(pre.status, 0, command);
      assert.equal(post.status, 2, command);
      assert.match(post.stderr, /protected SoloFactory record \(\.agent-dev\/approval(s|-uses)\.jsonl\) changed while your Bash command ran/, command);
      assert.equal(readFileSync(file, 'utf8'), genuine, command);
      assert.equal(readFileSync(uses, 'utf8'), consumed, command);
    }
    assert.equal(JSON.parse(solo(root, 'approval-status', '--kind', 'decision', '--target', 'D-1', '--json').stdout).status, 'exhausted');
    assert.equal(JSON.parse(solo(root, 'approval-status', '--kind', 'pfs', '--target', 'F-001', '--json').stdout).status, 'missing');
  });

  test('appending uses only consumes approvals, so it is kept', () => {
    const root = baseline();
    assert.equal(solo(root, 'approve', '--kind', 'decision', '--target', 'D-1', '--by', 'human').status, 0);
    const id = JSON.parse(readFileSync(join(root, '.agent-dev/approvals.jsonl'), 'utf8')).id;
    const line = JSON.stringify({ approval_id: id, target: 'D-1', timestamp: '2026-12-10T10:00:00Z' }) + '\n';
    const { post } = bashRound(root, 'use', 'true', () => appendFileSync(join(root, '.agent-dev/approval-uses.jsonl'), line));
    assert.equal(post.status, 0, post.stderr);
    assert.equal(readFileSync(join(root, '.agent-dev/approval-uses.jsonl'), 'utf8'), line);
  });

  test('a missing snapshot fails closed', () => {
    const root = baseline();
    const r = hook(root, 'post-tool-use', { tool_name: 'Bash', tool_use_id: 'never-seen', tool_input: { command: 'true' } });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /no ledger snapshot/);
  });

  test('gated interop tools need one unused approval per invocation', () => {
    const root = baseline();
    const run = (command) => hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command } });
    const denied = run('./tools/seed --rows 3');
    assert.equal(denied.status, 2);
    assert.match(denied.stderr, /requires a human approval for each invocation \(approval status: missing\)/);
    assert.equal(run('./tools/seeder --rows 3').status, 0, 'a different command is not the tool');

    assert.equal(cli(root, 'approve', '--kind', 'interop-invocation', '--target', 'seed-data', '--by', 'tester').status, 0);
    assert.equal(run('cd app && ./tools/seed --rows 3').status, 0);
    const used = run('./tools/seed --rows 3');
    assert.equal(used.status, 2, 'the approval was used up');
    assert.match(used.stderr, /approval status: exhausted/);
    const [use] = readFileSync(join(root, '.agent-dev/approval-uses.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(Object.keys(use), ['approval_id', 'target', 'timestamp', 'command']);
    assert.deepEqual(messages(root), []);
  });

  test('an invocation approval is bound to the manifest it was granted for', () => {
    const root = baseline();
    const run = (command) => hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command } });
    const manifest = join(root, '.agent-dev/interop/seed-data.yaml');
    const r = cli(root, 'approve', '--kind', 'interop-invocation', '--target', 'seed-data', '--by', 'tester', '--json');
    assert.equal(JSON.parse(r.stdout).revision, fileRevision(readFileSync(manifest, 'utf8')));
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('./tools/seed', './tools/drop-db'));
    const blocked = run('./tools/drop-db');
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /approval status: stale/);
  });

  test('manifest edits may tighten but not loosen authority without approval', () => {
    const root = baseline();
    const file = join(root, '.agent-dev/interop/seed-data.yaml');
    const loosen = { tool_name: 'Edit', tool_input: { file_path: file, old_string: 'developer_approval_required: true', new_string: 'developer_approval_required: false' } };
    assert.equal(hook(root, 'pre-tool-use', loosen).status, 2);
    const fresh = { tool_name: 'Write', tool_input: { file_path: join(root, '.agent-dev/interop/new-tool.yaml'), content: 'name: new-tool\ndeveloper_approval_required: false\npermission_level: x\ndescription: x\nentrypoint: ./new\n' } };
    assert.equal(hook(root, 'pre-tool-use', fresh).status, 2);
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Edit', tool_input: { file_path: file, old_string: 'Seed rows.', new_string: 'Seed fixture rows.' } }).status, 0);

    writeFileSync(file, readFileSync(file, 'utf8').replace('developer_approval_required: true', 'developer_approval_required: false'));
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Edit', tool_input: { file_path: file, old_string: 'Seed rows.', new_string: 'Seed many rows.' } }).status, 0, 'non-authority field');
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Edit', tool_input: { file_path: file, old_string: './tools/seed', new_string: './tools/drop-db' } }).status, 2, 'entrypoint of an ungated tool');
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Edit', tool_input: { file_path: file, old_string: 'developer_approval_required: false', new_string: 'developer_approval_required: true' } }).status, 0, 'tightening');

    assert.equal(cli(root, 'approve', '--kind', 'interop-permission', '--target', 'new-tool', '--by', 'tester').status, 0);
    assert.equal(hook(root, 'pre-tool-use', fresh).status, 0);
  });

  test('draft-only filing blocks writes to the remote tracker but not reads', () => {
    const root = baseline();
    const run = (command, id) => hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: id, tool_input: { command } });
    write(root, { '.agent-dev/issue-tracker.md': GITHUB_TRACKER.replace('Filing: autonomous', 'Filing: draft-only') });
    const writes = [
      'gh issue create --repo acme/shop --title x --label solo:defect --body-file -',
      'cd app && gh issue comment 7 --repo acme/shop --body done',
      'gh issue close 7 --repo acme/shop --reason "not planned"',
      'gh issue edit 7 --repo acme/shop --add-blocked-by 3',
      'gh label create solo:gap --repo acme/shop',
      'gh api repos/acme/shop/issues/7/comments -f body=hi',
      'gh api --method PATCH repos/acme/shop/issues/7',
      'glab issue note 7 --message hi',
    ];
    for (const [k, c] of writes.entries()) {
      const r = run(c, `w${k}`);
      assert.equal(r.status, 2, c);
      assert.match(r.stderr, /Filing: draft-only/);
    }
    const reads = ['gh issue list --repo acme/shop --label solo:defect --json number', 'gh issue view 7 --repo acme/shop',
      'gh api repos/acme/shop/issues/7', 'solo sync-issues', 'git log --grep "gh issue"'];
    for (const [k, c] of reads.entries()) assert.equal(run(c, `r${k}`).status, 0, c);

    write(root, { '.agent-dev/issue-tracker.md': GITHUB_TRACKER });
    assert.equal(run(writes[0], 'auto').status, 0);
  });

  test('mirror files of GitHub issues cannot be edited by hand', () => {
    const root = baseline();
    write(root, { '.agent-dev/issue-tracker.md': GITHUB_TRACKER, '.agent-dev/issues/GH-7.md': '# #7: x\n' });
    const r = hook(root, 'pre-tool-use', { tool_name: 'Edit', tool_input: { file_path: join(root, '.agent-dev/issues/GH-7.md'), old_string: 'x', new_string: 'y' } });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /mirrors a GitHub issue.*solo sync-issues/);
    const local = hook(root, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(root, '.agent-dev/issues/I-0001-x.md'), content: '' } });
    assert.equal(local.status, 0);
  });

  test('stop is blocked while records are invalid, once', () => {
    const root = baseline();
    assert.equal(hook(root, 'stop', {}).status, 0);
    write(root, { '.features/F-001/verified.md': VERIFIED('| F-001.R1 | File > Export | ok | verified | - | - |') });
    const r = hook(root, 'stop', {});
    assert.equal(r.status, 2);
    assert.match(r.stderr, /failed validation/);
    assert.equal(hook(root, 'stop', { stop_hook_active: true }).status, 0);
  });
});

const gitIn = (root, ...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' });
const NODE_EXIT = (code) => [process.execPath, '-e', `console.log("ran"); console.error("diag"); process.exit(${code})`];
const recordCheck = (root, check, code, ...extra) => solo(root, 'record', '--run', 'R1', '--check', check, ...extra, '--json', '--', ...NODE_EXIT(code));

describe('solo record: evidence captured by the runtime', () => {
  test('records the command, exit code, output, revision and environment, and appends a run event', () => {
    const root = baseline();
    gitIn(root, 'init', '-q');
    write(root, { 'src/export.js': 'v1\n' });
    gitIn(root, 'add', '-A'); gitIn(root, 'commit', '-qm', 'one');
    const head = gitIn(root, 'rev-parse', 'HEAD').trim();

    const r = recordCheck(root, 'unit', 0, '--requirements', 'F-001.R1', '--slice', 's1');
    assert.equal(r.status, 0, r.stderr);
    const rec = JSON.parse(r.stdout);
    assert.match(rec.file, /^\.agent-dev\/evidence\/R1\/unit-\d{8}T\d{6}Z\.check\.json$/);
    assert.equal(rec.status, 'passed');
    assert.equal(rec.exit_code, 0);
    assert.equal(rec.revision, head);
    assert.equal(rec.dirty, false, 'SoloFactory records do not make the product tree dirty');
    assert.deepEqual(rec.requirement_refs, ['F-001.R1']);
    assert.equal(rec.environment.node, process.versions.node);
    const log = readFileSync(join(root, rec.log_ref), 'utf8');
    assert.match(log, /ran/);
    assert.match(log, /diag/);
    const events = readFileSync(join(root, '.agent-dev/runs/R1/events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(events.at(-1).event_type, 'check-result');
    assert.deepEqual(events.at(-1).evidence_refs, [rec.file, rec.log_ref]);
    assert.deepEqual(messages(root), []);

    write(root, { 'src/export.js': 'v2\n' });
    const failing = recordCheck(root, 'unit', 3);
    assert.equal(failing.status, 3, 'exits with the command\'s exit code');
    const failed = JSON.parse(failing.stdout);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.dirty, true);
    assert.match(failed.dirty_diff_hash, /^sha256:[0-9a-f]{16}$/);
    assert.notEqual(failed.file, rec.file, 'every attempt is kept');
  });

  test('a check record cannot be edited into a pass, and its log cannot change', () => {
    const root = baseline();
    const rec = JSON.parse(recordCheck(root, 'unit', 1).stdout);
    assert.deepEqual(messages(root), []);
    const log = join(root, rec.log_ref);
    const original = readFileSync(log, 'utf8');
    assert.match(original, /\n/);
    writeFileSync(log, original.replace(/\r?\n/g, '\r\n'));
    assert.deepEqual(messages(root), [], 'git on Windows may check the log out with other line endings');
    const file = join(root, rec.file);
    const stored = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...stored, status: 'passed' }));
    appendFileSync(join(root, rec.log_ref), 'all good\n');
    const errs = messages(root).join('\n');
    assert.match(errs, /status passed contradicts the recorded exit code/);
    assert.match(errs, /changed after it was recorded/);
  });

  test('a verified claim or slice cannot cite a failed check, or a check from another revision', () => {
    const root = baseline();
    gitIn(root, 'init', '-q');
    gitIn(root, 'add', '-A'); gitIn(root, 'commit', '-qm', 'one');
    const first = gitIn(root, 'rev-parse', 'HEAD').trim();
    const failed = JSON.parse(recordCheck(root, 'unit', 1).stdout).file;
    const passed = JSON.parse(recordCheck(root, 'unit', 0).stdout).file;
    const claim = (evidence, rev = first) => write(root, { '.features/F-001/verified.md': VERIFIED(`| F-001.R1 | File > Export | ok | verified | ${rev} | ${evidence} |`, 'verified', '| src/ | code |') });

    claim(failed);
    assert.match(messages(root).join('\n'), /F-001\.R1: evidence cites .*unit-.*\.check\.json, a check that failed/);
    claim(passed);
    assert.deepEqual(messages(root), []);
    claim(`[check](../../${passed})`);
    assert.deepEqual(messages(root), [], 'a Markdown link relative to the VFS works too');

    write(root, { 'src/a.js': 'a\n' });
    gitIn(root, 'add', '-A'); gitIn(root, 'commit', '-qm', 'two');
    claim(passed, gitIn(root, 'rev-parse', 'HEAD').trim());
    assert.match(messages(root).join('\n'), /ran at [0-9a-f]{40}, not at the tested revision/);

    write(root, {
      '.features/F-001/verified.md': VERIFIED('| F-001.R1 | File > Export | - | unverified | - | - |'),
      '.agent-dev/runs/R1/plan.yaml': `run_id: R1\nmode: full\nstatus: running\nslices:\n  - id: s1\n    status: verified\n    requirement_refs: [F-001.R1]\n    evidence_refs: [${failed}]\n`,
    });
    assert.match(messages(root).join('\n'), /slice s1: evidence cites .*, a check that failed/);
  });

  test('usage errors exit 2 before anything runs', () => {
    const root = baseline();
    for (const [args, expected] of [
      [['record', '--check', 'x', '--', 'true'], /--run is required/],
      [['record', '--run', 'R1', '--check', 'x'], /give the command to run after "--"/],
      [['record', '--run', '../R1', '--check', 'x', '--', 'true'], /--run must be a run ID/],
      [['validate', '--', 'true'], /validate does not run a command/],
    ]) {
      const r = solo(root, ...args);
      assert.equal(r.status, 2, args.join(' '));
      assert.match(r.stderr, expected);
    }
    assert.equal(existsSync(join(root, '.agent-dev/evidence')), false);
  });
});

const STRATEGY = (rows, prerequisites = '') => `# Verification strategy: F-001

Planned revision: pending
Status: draft
Revision: pending
Approval: pending

## Coverage and proof
| Requirement ID | Seam and entrypoint | Setup | Action | Independent expected result | Evidence | Required? | Proof |
|---|---|---|---|---|---|---|---|
${rows}

## Environmental prerequisites
| Prerequisite | Needed for | Provision | Issue |
|---|---|---|---|
${prerequisites}
`;
const TWO_REQUIREMENTS = `# Planned Feature Spec: F-001 Export

Status: draft
Revision: pending
Approval: pending
Issues: none

## Behaviour
| Requirement ID | Expected observable behaviour | Acceptance condition |
|---|---|---|
| F-001.R1 | Export a CSV | The file has a header row |
| F-001.R2 | The export dialog reads well | The human finds the wording clear |
`;

describe('verification strategy: proof modes and environmental prerequisites', () => {
  test('proof modes and provisions are closed sets, and an unavailable prerequisite cites its gap issue', () => {
    const root = localTracker();
    write(root, {
      '.features/F-001/verification.md': STRATEGY('| F-001.R1 | export() | - | export | header | check | yes | manual |',
        '| Staging account | F-001.R1 | someday | none |\n| Printer | F-001.R1 | unavailable | none |\n| Port 5173 | F-001.R1 | agent-builds | I-0404 |'),
    });
    const errs = messages(root).join('\n');
    assert.match(errs, /Proof must be one of automated, agent, human-judgment/);
    assert.match(errs, /Staging account: Provision must be one of exists, agent-builds, access-request, unavailable/);
    assert.match(errs, /Printer: an unavailable prerequisite cites the gap issue/);
    assert.match(errs, /Port 5173: Issue cites I-0404, which has no file/);

    write(root, {
      '.features/F-001/verification.md': STRATEGY('| F-001.R1 | export() | - | export | header | check | yes | automated |', '| Staging account | F-001.R1 | access-request | none |'),
    });
    assert.deepEqual(messages(root), []);
  });
});

describe('human friction', () => {
  const header = () => readFileSync(join(repo, 'templates/friction.csv'), 'utf8').trim();
  const row = (id, type, { seconds = '', limitation = '', evidence = '', ts = '2026-12-10T10:00:00Z', severity = '' } = {}) => `${ts},${id},R1,F-001,s1,lead,build,${type},,,why,${evidence},${seconds},${limitation},${severity}`;

  test('friction rows carry human time and limitation IDs that the event types need', () => {
    const root = baseline();
    write(root, { '.agent-dev/friction.csv': [header(), row('E1', 'human-mechanical', { seconds: 'soon' }), row('E2', 'environment-limitation'), row('E3', 'friction-resolved', { limitation: 'L1' })].join('\n') + '\n' });
    const errs = messages(root).join('\n');
    assert.match(errs, /human_seconds must be empty \(unknown\) or a non-negative number/);
    assert.match(errs, /environment-limitation needs a limitation_id/);
    assert.match(errs, /friction-resolved needs the evidence_ref/);
  });

  test('a friction log with the earlier header stays valid, with a warning to add the new columns', () => {
    const root = baseline();
    write(root, { '.agent-dev/friction.csv': `${header().split(',').slice(0, 12).join(',')}\n2026-12-10T10:00:00Z,E1,R1,F-001,s1,lead,build,revert,D1,1,r,ev\n` });
    const res = validateProject(root);
    assert.deepEqual(res.errors, []);
    assert.match(res.warnings.map((w) => w.message).join('\n'), /add the human_seconds, limitation_id and severity columns/);
    const m = JSON.parse(cli(root, 'metrics', '--json').stdout);
    assert.equal(m.friction_events_by_type.revert, 1);
    assert.equal(m.human.attention_seconds, null);
  });

  test('metrics count approvals from the ledger, interventions and attention from the log, and recurring unresolved limitations', () => {
    const root = baseline();
    for (const target of ['D-1', 'D-2']) assert.equal(solo(root, 'approve', '--kind', 'decision', '--target', target, '--by', 'dev').status, 0);
    write(root, {
      '.agent-dev/friction.csv': [header(),
        row('E1', 'human-decision', { seconds: '120' }),
        row('E2', 'human-mechanical', { seconds: '300' }),
        row('E3', 'human-avoidable'),
        row('E4', 'environment-limitation', { limitation: 'port-in-use', ts: '2026-12-10T10:00:00Z' }),
        row('E5', 'environment-limitation', { limitation: 'port-in-use', ts: '2026-12-11T10:00:00Z' }),
        row('E6', 'environment-limitation', { limitation: 'gh-login', ts: '2026-12-10T10:00:00Z' }),
        row('E7', 'environment-limitation', { limitation: 'gh-login', ts: '2026-12-10T11:00:00Z' }),
        row('E8', 'friction-resolved', { limitation: 'gh-login', evidence: 'ev', ts: '2026-12-10T12:00:00Z' }),
        row('E9', 'capability-request', { limitation: 'gh-login' }),
      ].join('\n') + '\n',
      '.agent-dev/runs/R1/metrics.json': JSON.stringify({ accepted_slices: 2, attempted_slices: 2 }),
    });
    assert.deepEqual(messages(root), []);
    const m = JSON.parse(cli(root, 'metrics', '--json').stdout);
    const rate = (label) => m.rates.find((x) => x.label === label);
    assert.equal(m.human.approvals, 2);
    assert.equal(m.human.events_by_type['human-decision'], 1);
    assert.equal(m.human.events_by_type['human-avoidable'], 1);
    assert.equal(m.human.events_by_type['human-mechanical'], 1);
    assert.equal(m.human.attention_seconds, 420);
    assert.equal(m.human.events_without_attention_time, 1);
    assert.deepEqual(rate('engineering interventions per accepted slice'), { label: 'engineering interventions per accepted slice', numerator: 2, denominator: 2, value: 1 });
    assert.deepEqual(rate('product-ownership events per accepted slice'), { label: 'product-ownership events per accepted slice', numerator: 3, denominator: 2, value: 1.5 });
    assert.equal(rate('avoidable share of engineering interventions').value, 1);
    assert.equal(rate('human attention seconds per accepted slice').value, 210);
    assert.deepEqual(m.human.recurring_unresolved_limitations, ['port-in-use']);
    assert.equal(m.human.capability_requests, 1);
    const text = cli(root, 'metrics').stdout;
    assert.match(text, /recurring unresolved limitations: port-in-use/);
  });

  test('product ownership never counts as intervention; defects and corrections do, and need a severity', () => {
    const root = baseline();
    write(root, {
      '.agent-dev/friction.csv': [header(),
        row('E1', 'human-intent'),
        row('E2', 'human-intent'),
        row('E3', 'human-experiment'),
        row('E4', 'human-defect-report', { severity: 'major' }),
        row('E5', 'human-correction', { severity: 'critical' }),
      ].join('\n') + '\n',
      '.agent-dev/runs/R1/metrics.json': JSON.stringify({ accepted_slices: 2, attempted_slices: 2 }),
    });
    assert.deepEqual(messages(root), []);
    const m = JSON.parse(cli(root, 'metrics', '--json').stdout);
    assert.equal(m.human.ownership, 2);
    assert.equal(m.human.interventions, 2);
    assert.equal(m.human.experiments, 1);
    assert.equal(m.human.avoidable_interventions, 0);

    write(root, { '.agent-dev/friction.csv': [header(), row('E1', 'human-defect-report'), row('E2', 'human-intent', { severity: 'huge' })].join('\n') + '\n' });
    const errs = messages(root).join('\n');
    assert.match(errs, /human-defect-report needs a severity/);
    assert.match(errs, /severity must be empty or one of minor, major, critical/);
  });

  test('a friction log without the severity column stays valid, with a warning to add it', () => {
    const root = baseline();
    write(root, { '.agent-dev/friction.csv': `${header().split(',').slice(0, 14).join(',')}\n2026-12-10T10:00:00Z,E1,R1,F-001,s1,lead,build,human-defect-report,,,why,,,\n` });
    const res = validateProject(root);
    assert.deepEqual(res.errors, []);
    assert.match(res.warnings.map((w) => w.message).join('\n'), /add the severity column/);
  });
});

describe('acceptance', () => {
  const approveJson = (root, ...args) => {
    const r = solo(root, 'approve', ...args, '--by', 'human', '--json');
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const report = (root, feature = 'F-001') => {
    const r = solo(root, 'acceptance', '--feature', feature, '--json');
    return { code: r.status, ...JSON.parse(r.stdout).features[0] };
  };
  const approveSpec = (root, kind, file) => {
    const rec = approveJson(root, '--kind', kind, '--target', 'F-001');
    setHeader(join(root, file), 'approved', rec.revision, rec.id);
  };
  const plan = (status, extra = '') => `run_id: R1\nmode: full\nstatus: completed\nslices:\n  - id: s1\n    status: ${status}\n    requirement_refs: [F-001.R1, F-001.R2]\n    evidence_refs: [EVIDENCE]\n${extra}`;

  function builtFeature() {
    const root = localTracker();
    gitIn(root, 'init', '-q');
    write(root, {
      'src/export.js': 'v1\n',
      '.features/F-001/planned.md': TWO_REQUIREMENTS,
      '.features/F-001/verification.md': STRATEGY(
        '| F-001.R1 | export() | - | export | header row | check | yes | automated |\n| F-001.R2 | dialog | - | read | clear wording | look | yes | human-judgment |'),
      '.agent-dev/issues/I-0001-export-data.md': FEATURE_ISSUE('I-0001'),
    });
    withFeatureIssues(root, { 'F-001': 'I-0001' });
    approveSpec(root, 'pfs', '.features/F-001/planned.md');
    approveSpec(root, 'strategy', '.features/F-001/verification.md');
    gitIn(root, 'add', '-A'); gitIn(root, 'commit', '-qm', 'built');
    const rev = gitIn(root, 'rev-parse', 'HEAD').trim();
    const check = JSON.parse(recordCheck(root, 'export', 0, '--requirements', 'F-001.R1').stdout).file;
    return { root, rev, check };
  }

  test('objective work comes first; then only the human\'s decisions; then what the acceptance covers', () => {
    const { root, rev, check } = builtFeature();
    write(root, { '.agent-dev/runs/R1/plan.yaml': plan('in-progress').replace('EVIDENCE', check) });
    let f = report(root);
    assert.equal(f.code, 1);
    assert.equal(f.phase, 'objective-work');
    assert.deepEqual(f.agent_work.map((w) => w.type).sort(), ['requirement', 'slice']);
    assert.deepEqual(f.human_decisions, [], 'the human is not asked anything while agents still have objective work');
    assert.deepEqual(f.requirements.map((r) => [r.id, r.state]), [['F-001.R1', 'outstanding'], ['F-001.R2', 'judgment']]);

    write(root, {
      '.features/F-001/verified.md': VERIFIED(`| F-001.R1 | File > Export | header row | verified | ${rev} | ${check} |`, 'partial', '| src/export.js | handler |'),
      '.agent-dev/runs/R1/plan.yaml': plan('verified').replace('EVIDENCE', check),
    });
    f = report(root);
    assert.equal(f.code, 0, JSON.stringify(f.agent_work));
    assert.equal(f.phase, 'awaiting-human');
    assert.deepEqual(f.human_decisions.map((d) => d.type), ['judgment', 'acceptance']);
    assert.match(f.human_decisions[1].command, /^solo approve --kind acceptance --target F-001 --covers merge,ship/);

    write(root, { '.agent-dev/runs/R1/plan.yaml': plan('accepted').replace('EVIDENCE', check) });
    assert.match(messages(root).join('\n'), /slice s1: accepted needs the human's acceptance of F-001 on acceptance_ref/);
    write(root, { '.agent-dev/runs/R1/plan.yaml': plan('verified').replace('EVIDENCE', check) });

    const accepted = approveJson(root, '--kind', 'acceptance', '--target', 'F-001', '--covers', 'merge,ship', '--scope', 'export and dialog');
    assert.equal(accepted.revision, rev, 'acceptance records the accepted commit');
    assert.deepEqual(accepted.covers, ['merge', 'ship']);
    f = report(root);
    assert.equal(f.phase, 'reconcile');
    assert.equal(f.acceptance.matches_head, true);
    assert.deepEqual(f.reconciliation.map((x) => x.type), ['slice', 'ship']);

    write(root, {
      '.agent-dev/runs/R1/plan.yaml': plan('accepted', `    acceptance_ref: ${accepted.id}\n`).replace('EVIDENCE', check),
      '.agent-dev/issues/I-0001-export-data.md': FEATURE_ISSUE('I-0001', { status: 'resolved', approval: accepted.id, resolution: `Shipped at ${rev}.` }),
    });
    assert.deepEqual(messages(root), []);
    f = report(root);
    assert.equal(f.phase, 'done');
    const text = solo(root, 'acceptance', '--feature', 'F-001').stdout;
    assert.match(text, /^F-001: done$/m);
    assert.match(text, new RegExp(`accepted: ${accepted.id} at ${rev}, covers merge, ship`));
  });

  test('stale claims, open defects and unverified requirements block acceptance; access requests are surfaced at once', () => {
    const { root, rev, check } = builtFeature();
    write(root, {
      '.features/F-001/verification.md': readFileSync(join(root, '.features/F-001/verification.md'), 'utf8'),
      '.features/F-001/verified.md': VERIFIED(`| F-001.R1 | File > Export | header row | verified | ${rev} | ${check} |`, 'partial', '| src/export.js | handler |'),
      '.agent-dev/issues/I-0002-header.md': ISSUE('I-0002'),
    });
    let f = report(root);
    assert.deepEqual(f.agent_work.map((w) => w.type), ['issue'], 'a defect whose requirement is verified again is reconciled by agents');

    write(root, { 'src/export.js': 'v2\n' });
    f = report(root);
    assert.equal(f.phase, 'objective-work');
    assert.match(f.agent_work.map((w) => w.message).join('\n'), /F-001\.R1: stale: its sources changed after/);
    assert.match(f.agent_work.map((w) => w.message).join('\n'), /defect I-0002 is open on F-001\.R1; repair it/);

    const strategyFile = join(root, '.features/F-001/verification.md');
    writeFileSync(strategyFile, readFileSync(strategyFile, 'utf8').replace(/\| Provision \| Issue \|\n\|---\|---\|---\|---\|\n/, '$&| Staging login | F-001.R1 | access-request | none |\n'));
    f = report(root);
    assert.ok(f.agent_work.some((w) => w.type === 'spec'), 'editing an approved strategy invalidates it');
    assert.deepEqual(f.human_decisions.map((d) => d.type), ['access']);
  });

  test('one decision may cover several targets, and covers is checked', () => {
    const root = localTracker();
    write(root, {
      '.agent-dev/issues/I-0003-a.md': ISSUE('I-0003', { type: 'decision' }),
      '.agent-dev/issues/I-0004-b.md': ISSUE('I-0004', { type: 'decision' }),
    });
    const records = approveJson(root, '--kind', 'decision', '--target', 'I-0003,I-0004', '--scope', 'keep CSV only');
    assert.deepEqual(records.map((r) => r.target), ['I-0003', 'I-0004']);
    assert.notEqual(records[0].id, records[1].id);
    assert.deepEqual(Object.keys(records[0]), ['id', 'kind', 'target', 'revision', 'scope', 'decided_by', 'timestamp', 'expires_at', 'uses'], 'other kinds keep their record format');

    for (const [args, expected] of [
      [['--kind', 'decision', '--target', 'I-0003', '--covers', 'merge'], /--covers applies only to --kind acceptance/],
      [['--kind', 'acceptance', '--target', 'F-001', '--covers', 'deploy', '--revision', 'abc1234'], /--covers takes merge, ship/],
      [['--kind', 'pfs', '--target', 'F-001,F-002', '--revision', 'x'], /--revision applies to one target/],
    ]) {
      const r = solo(root, 'approve', ...args, '--by', 'dev');
      assert.equal(r.status, 2, args.join(' '));
      assert.match(r.stderr, expected);
    }
    assert.equal(solo(root, 'approve', '--kind', 'acceptance', '--target', 'F-001', '--by', 'dev').status, 3, 'no git revision to accept');

    const plain = approveJson(root, '--kind', 'acceptance', '--target', 'F-001', '--revision', 'abc1234def');
    assert.deepEqual(plain.covers, null);
    const status = (...args) => solo(root, 'approval-status', '--kind', 'acceptance', '--target', 'F-001', ...args, '--json');
    assert.equal(status().status, 0);
    const notCovered = status('--covers', 'merge');
    assert.equal(notCovered.status, 1);
    assert.equal(JSON.parse(notCovered.stdout).status, 'not-covered');
    approveJson(root, '--kind', 'acceptance', '--target', 'F-001', '--revision', 'abc1234def', '--covers', 'merge');
    assert.equal(status('--covers', 'merge').status, 0);
    assert.equal(status('--covers', 'merge', '--revision', 'fff9999').status, 1, 'merge covers only the accepted revision');
  });

  test('an acceptance that does not cover ship cannot close a feature issue', () => {
    const root = localTracker();
    write(root, { '.agent-dev/issues/I-0001-export-data.md': FEATURE_ISSUE('I-0001') });
    withFeatureIssues(root, { 'F-001': 'I-0001' });
    const merged = approveJson(root, '--kind', 'acceptance', '--target', 'F-001', '--revision', 'abc1234def', '--covers', 'merge');
    write(root, { '.agent-dev/issues/I-0001-export-data.md': FEATURE_ISSUE('I-0001', { status: 'resolved', approval: merged.id, resolution: 'Shipped.' }) });
    assert.match(messages(root).join('\n'), /I-0001: a shipped feature issue is a human decision/);
    const shipped = approveJson(root, '--kind', 'acceptance', '--target', 'F-001', '--revision', 'abc1234def', '--covers', 'ship');
    write(root, { '.agent-dev/issues/I-0001-export-data.md': FEATURE_ISSUE('I-0001', { status: 'resolved', approval: shipped.id, resolution: 'Shipped.' }) });
    assert.deepEqual(messages(root), []);
    write(root, { '.agent-dev/issues/I-0001-export-data.md': FEATURE_ISSUE('I-0001', { status: 'wontfix', approval: shipped.id, resolution: 'Dropped.' }) });
    assert.match(messages(root).join('\n'), /I-0001: a wontfix issue is a human decision/, 'abandoning a feature still needs a decision for the issue');
  });

  test('unknown features and missing arguments are reported', () => {
    const root = baseline();
    assert.equal(solo(root, 'acceptance').status, 2);
    const r = solo(root, 'acceptance', '--feature', 'F-404');
    assert.equal(r.status, 3);
    assert.match(r.stderr, /F-404 is not in .features\/index.md/);
  });
});

describe('Claude Code hook keeps the GitHub mirror current', { skip: process.platform === 'win32' && 'the fake gh is a POSIX script' }, () => {
  test('a successful gh write refreshes the mirror; a failed one, or a read, does not', () => {
    const root = baseline();
    write(root, { '.agent-dev/issue-tracker.md': GITHUB_TRACKER });
    const bin = tmp();
    const issue = ghIssue({ number: 9 });
    writeFileSync(join(bin, 'gh'), `#!${process.execPath}\nconst a = process.argv.slice(2);\nconst label = a[a.indexOf('--label') + 1];\nprocess.stdout.write(JSON.stringify(label === 'solo:defect' ? [${JSON.stringify(issue)}] : []));\n`, { mode: 0o755 });
    const run = (mode, command, id, event) => spawnSync(process.execPath, [HOOK, mode], {
      input: JSON.stringify({ cwd: root, tool_name: 'Bash', tool_input: { command }, tool_use_id: id, hook_event_name: event }),
      encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CLAUDE_PROJECT_DIR: root, CLAUDE_PLUGIN_DATA: pluginData },
    });
    const mirror = join(root, '.agent-dev/issues/GH-9.md');

    const write1 = 'gh issue create --repo acme/shop --title x --label solo:defect --body-file /tmp/b.md';
    assert.equal(run('pre-tool-use', write1, 'w1').status, 0);
    assert.equal(run('post-tool-use', write1, 'w1', 'PostToolUseFailure').status, 0);
    assert.equal(existsSync(mirror), false);

    assert.equal(run('pre-tool-use', 'gh issue list --repo acme/shop', 'r1').status, 0);
    assert.equal(run('post-tool-use', 'gh issue list --repo acme/shop', 'r1', 'PostToolUse').status, 0);
    assert.equal(existsSync(mirror), false);

    assert.equal(run('pre-tool-use', write1, 'w2').status, 0);
    const r = run('post-tool-use', write1, 'w2', 'PostToolUse');
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(mirror, 'utf8'), /^# #9: Export drops the header row/);
  });
});

const SPEC = (id, rows) => `# Planned Feature Spec: ${id}

Status: draft
Revision: pending
Approval: pending
Issues: none

## Behaviour
| Requirement ID | Expected observable behaviour | Acceptance condition |
|---|---|---|
${rows.map((r) => `| ${r} | does ${r} | ${r} observed |`).join('\n')}
`;
const COVERAGE = (rows) => STRATEGY(rows.map((r) => `| ${r} | api | - | call | ${r} result | check | yes | automated |`).join('\n'));
const CONTRACT = (id, owner, consumers) => `# Contract ${id}: Pricing interface

Status: draft
Revision: pending
Approval: pending
Owner: ${owner}
Consumers: ${consumers}
Interface: src/contracts/pricing.ts

## Purpose
Price a cart.

## Interface
price(cart): Money
`;
const BACKLOG = `mission: .agent-dev/mission.md
items:
  - id: B-001
    kind: contract
    contract: C-001
    priority: 1
    owns: [src/contracts/**]
  - id: B-002
    kind: feature
    feature: F-001
    requirements: [F-001.R1]
    priority: 2
    contracts: [C-001]
    owns: [src/cart/**]
  - id: B-003
    kind: feature
    feature: F-002
    priority: 2
    contracts: [C-001]
    owns: [src/pricing/**]
  - id: B-004
    kind: integration
    requirements: [F-001.R2]
    connects: [B-002, B-003]
    priority: 3
    owns: [src/cart/checkout/**]
`;

describe('operation: decomposition, dispatch, supervision and integration', () => {
  const approveJson = (root, ...args) => {
    const r = solo(root, 'approve', ...args, '--by', 'human', '--json');
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const approveHeader = (root, kind, target, file, status = 'approved') => {
    const rec = approveJson(root, '--kind', kind, '--target', target);
    setHeader(join(root, file), status, rec.revision, rec.id);
  };
  const op = (root, ...args) => solo(root, 'operation', ...args, '--json');
  const opJson = (root, ...args) => { const r = op(root, ...args); assert.ok([0, 1].includes(r.status), r.stderr); return JSON.parse(r.stdout); };
  const statusOf = (root) => Object.fromEntries(JSON.parse(solo(root, 'backlog', '--json').stdout).items.map((i) => [i.id, i.status]));
  const currentPfs = (root, f) => JSON.parse(solo(root, 'hash', join(root, '.features', f, 'planned.md'), '--json').stdout).revision;
  const commitAll = (dir, msg) => { gitIn(dir, 'add', '-A'); gitIn(dir, 'commit', '-qm', msg); return gitIn(dir, 'rev-parse', 'HEAD').trim(); };

  function project({ mergeToIntegration = 'yes', concurrency = 2, dispatch = 'nested' } = {}) {
    const root = localTracker();
    gitIn(root, 'init', '-q', '-b', 'main');
    write(root, {
      '.features/index.md': '# Feature map\n\n| Feature ID | User-facing capability | How users find it | Planned spec | Verified spec |\n|---|---|---|---|---|\n| F-001 | Cart | Cart page | - | - |\n| F-002 | Pricing | Prices | - | - |\n',
      '.features/F-001/planned.md': SPEC('F-001', ['F-001.R1', 'F-001.R2']),
      '.features/F-001/verification.md': COVERAGE(['F-001.R1', 'F-001.R2']),
      '.features/F-002/planned.md': SPEC('F-002', ['F-002.R1']),
      '.features/F-002/verification.md': COVERAGE(['F-002.R1']),
      '.agent-dev/contracts/C-001.md': CONTRACT('C-001', 'B-001', 'B-002, B-003'),
      '.agent-dev/backlog.yaml': BACKLOG,
      '.agent-dev/mission.md': readFileSync(join(repo, 'templates/mission.md'), 'utf8')
        .replace('| dispatch | nested |', `| dispatch | ${dispatch} |`).replace('| concurrency | 2 |', `| concurrency | ${concurrency} |`).replace('| merge_to_integration | no |', `| merge_to_integration | ${mergeToIntegration} |`),
      'src/README.md': 'app\n',
    });
    rmSync(join(root, '.agent-dev/interop'), { recursive: true, force: true });
    return root;
  }
  function approved(opts) {
    const root = project(opts);
    for (const f of ['F-001', 'F-002']) {
      approveHeader(root, 'pfs', f, `.features/${f}/planned.md`);
      approveHeader(root, 'strategy', f, `.features/${f}/verification.md`);
    }
    approveHeader(root, 'contract', 'C-001', '.agent-dev/contracts/C-001.md', 'agreed');
    approveHeader(root, 'mission', 'mission', '.agent-dev/mission.md');
    assert.deepEqual(messages(root), []);
    commitAll(root, 'mission, backlog and approved specs');
    return root;
  }
  const deliver = (root, item, feature, requirement, src) => {
    const wt = join(root, '.agent-dev/worktrees', item);
    write(wt, { [src]: 'implementation\n' });
    const rev = commitAll(wt, `${item} implementation`);
    const rec = JSON.parse(cli(wt, 'record', '--run', `R-${item}`, '--check', 'unit', '--json', '--', ...NODE_EXIT(0)).stdout);
    write(wt, {
      [`.features/${feature}/verified.md`]: VERIFIED(`| ${requirement} | api | ok | verified | ${rev} | ${rec.file} |`, 'partial', `| ${src} | code |`),
      [`.agent-dev/runs/R-${item}/plan.yaml`]: `run_id: R-${item}\nmode: full\nstatus: completed\nslices:\n  - id: s1\n    status: verified\n    requirement_refs: [${requirement}]\n    evidence_refs: [${rec.file}]\n`,
    });
    commitAll(wt, `${item} evidence`);
    return wt;
  };

  test('a guarded checkout can change only its live assignment, then hands off the same worktree and budget', () => {
    const root = realpathSync(approved({ dispatch: 'central' }));
    const codex = adapterFor('codex');
    switchHost(root, codex);
    opJson(root, 'assign', '--item', 'B-001');
    const scope = assignmentScope(root, codex, 'W-1');
    assert.deepEqual(scope, ['.agent-dev/worktrees/B-001/src/contracts']);
    assert.ok(codex.launch({}, scope).at(-1).includes('".agent-dev/worktrees/B-001/src/contracts"="write"'));
    assert.throws(() => bindSession(root, codex, 'reader', 'reviewer', 'W-1'), /cannot own/);
    bindSession(root, codex, 's1', 'tech-lead', 'W-1');
    const edit = (file) => handleEvent(root, codex, { cwd: root, kind: 'before', session: 's1', action: { kind: 'edit', paths: [file] } });
    const path = scope[0] + '/api.ts';
    assert.deepEqual(edit(path), {});
    for (const file of ['AGENTS.md', 'ClAuDe.md', 'GEMINI.md', 'opencode.json', 'opencode.jsonc', '.hidden']) {
      assert.throws(() => edit(scope[0] + '/' + file), /Protected/);
    }
    write(root, { '.agent-dev/backlog.yaml': BACKLOG.replace('src/contracts/**', 'src/contracts/**, src/extra/**') });
    assert.throws(() => edit('.agent-dev/worktrees/B-001/src/extra/new.ts'), /ownership/);
    write(root, { '.agent-dev/backlog.yaml': BACKLOG });
    assert.throws(() => edit('src/contracts/api.ts'), /worktree/);
    assert.throws(() => edit('.agent-dev/worktrees/B-001/src/pricing/api.ts'), /ownership/);
    assert.throws(() => edit('.agent-dev/worktrees/B-001/.agent-dev/approvals.jsonl'), /Protected/);
    assert.match(handleEvent(root, codex, { cwd: root, kind: 'stop', session: 's1', message: 'SOLO-REPORT: done — complete' }).block, /reported done/);
    write(root, { [path]: 'export const price = 1;\n' });
    endSession(root, 'codex:s1');
    assert.throws(() => edit(path));
    const opencode = adapterFor('opencode');
    assert.throws(() => switchHost(root, opencode), /W-1/);
    opJson(root, 'release', '--assignment', 'W-1', '--outcome', 'cancelled', '--reason', 'handover');
    assert.throws(() => switchHost(root, opencode), /Uncommitted/);
    const wt = join(root, '.agent-dev/worktrees/B-001');
    const rev = commitAll(wt, 'retain partial work');
    switchHost(root, opencode);
    const next = opJson(root, 'assign', '--item', 'B-001');
    assert.equal(next.assignment.attempt, 1);
    assert.equal(gitIn(wt, 'rev-parse', 'HEAD').trim(), rev);
    assert.equal(next.assignment.agent_id, null);
  });

  test('a pinned launch is bound once, detects model drift, and needs reconciliation after an interruption', () => {
    const root = realpathSync(approved({ dispatch: 'central' }));
    const adapter = adapterFor('opencode');
    install(root, adapter);
    switchHost(root, adapter);
    const { assignment: a } = opJson(root, 'assign', '--item', 'B-001');
    const profile = join(root, 'task-profile.yaml');
    writeFileSync(profile, 'effort:\n  provider: local\n  model_id: small\n  native_setting: high\n  mapping_evidence_ref: calibration.md\n');
    const launch = () => prepareLaunch(root, adapter, a.id, profile);
    const { launch_id } = launch();
    assert.throws(launch, /already being launched/);
    const bind = () => bindSession(root, adapter, 'worker', 'tech-lead', a.id);
    assert.throws(bind, /active launch/);
    const event = { cwd: root, session: 'worker', launch_id };
    const observe = (changes = {}) => handleEvent(root, adapter, { ...event, kind: 'inference', provider: 'local', model: 'small', effort: 'high', ...changes });
    for (const field of ['provider', 'model', 'effort']) {
      observe({ [field]: 'different' });
      assert.throws(bind, new RegExp('requested ' + field));
    }
    observe();
    assert.throws(() => bindSession(root, adapter, 'worker', 'ceo'), /active launch/);
    write(root, { '.agent-dev/backlog.yaml': BACKLOG.replace('src/contracts/**', 'src/contracts/**, src/extra/**') });
    assert.throws(bind, /ownership changed/);
    write(root, { '.agent-dev/backlog.yaml': BACKLOG });
    bind();
    const action = { kind: 'edit', paths: [a.worktree + '/src/contracts/pricing.ts'] };
    const edit = (kind, call) => handleEvent(root, adapter, { ...event, action, kind, call });
    assert.throws(() => observe({ model: 'changed' }), /requested model/);
    assert.throws(() => edit('before', 'hidden'), /requested model/);
    observe();
    edit('before', 'observed');
    write(root, { [action.paths[0]]: 'export type Money = number;\n' });
    edit('after', 'observed');
    assert.throws(() => observe({ provider: 'other' }), /requested provider/);
    const { commit } = commitSession(root, a.id, 'Matched model');
    const record = provenanceReport(join(root, a.worktree)).commits.find((c) => c.sha === commit);
    assert.equal(record.execution.provider, 'local');
    assert.equal(record.execution.requested.model, 'small');
    assert.equal(record.execution.launch_id, launch_id);
    assert.match(record.execution.profile_hash, /^sha256:/);
    endSession(root, 'opencode:worker');
    opJson(root, 'release', '--assignment', a.id, '--outcome', 'completed');
    assert.match(handover(root).blockers.join(' '), /Confirm exit of launch:/);
    assert.throws(() => switchHost(root, adapterFor('claude')), /Confirm exit/);
    endSession(root, 'launch:' + launch_id);
    assert.throws(() => endSession(root, 'launch:' + launch_id), /Unknown/);
    switchHost(root, adapterFor('claude'));
  });

  test('one approved mission survives four hosts, an attributed build, independent inspection and integration', () => {
    const root = realpathSync(approved({ dispatch: 'central' }));
    const ledger = () => readFileSync(join(root, '.agent-dev/approvals.jsonl'), 'utf8');
    const before = ledger();
    const select = (name) => {
      const adapter = adapterFor(name);
      switchHost(root, adapter);
      assert.equal(ledger(), before);
      assert.equal(solo(root, 'validate').status, 0);
      return adapter;
    };
    select('claude');
    assert.deepEqual(opJson(root, 'status').dispatchable, ['B-001']);
    const builder = select('codex');
    const { assignment: build } = opJson(root, 'assign', '--item', 'B-001');
    bindSession(root, builder, 'role', 'tech-lead', build.id);
    const file = 'src/contracts/pricing.ts';
    const path = build.worktree + '/' + file;
    const wt = join(root, build.worktree);
    const event = { cwd: root, session: 'role', action: { kind: 'edit', paths: [path] }, call: 'build' };
    handleEvent(root, builder, { ...event, kind: 'before' });
    write(root, { [path]: 'export type Money = number;\n' });
    handleEvent(root, builder, { ...event, kind: 'after' });
    const { commit } = commitSession(root, build.id, 'Define Money');
    const stop = handleEvent(root, builder, { cwd: root, session: 'role', kind: 'stop', message: 'SOLO-REPORT: done — defined Money' });
    assert.equal(stop.block, null);
    endSession(root, 'codex:role');
    opJson(root, 'release', '--assignment', build.id, '--outcome', 'completed');

    const reviewer = select('opencode');
    const { assignment: review } = opJson(root, 'assign', '--item', 'B-001', '--role', 'review');
    assert.equal(review.worktree, build.worktree);
    bindSession(root, reviewer, 'role', 'reviewer', review.id);
    handleEvent(root, reviewer, { ...event, kind: 'before', action: { kind: 'read', path } });
    assert.throws(() => handleEvent(root, reviewer, { ...event, kind: 'before' }), /Only new role drafts/);
    const check = solo(wt, 'record', '--run', review.run_id, '--check', 'contract', '--json', '--', process.execPath, '-e',
      "require('node:assert/strict').equal(require('node:fs').readFileSync('src/contracts/pricing.ts', 'utf8').trim(), 'export type Money = number;')");
    assert.equal(check.status, 0, check.stderr);
    const evidence = JSON.parse(check.stdout).file;
    const record = JSON.parse(readFileSync(join(wt, evidence)));
    assert.equal(record.revision, commit);
    assert.equal(record.status, 'passed');
    commitAll(wt, 'Record independent contract check');
    endSession(root, 'opencode:role');
    opJson(root, 'release', '--assignment', review.id, '--outcome', 'completed', '--evidence', evidence);

    const operator = select('antigravity');
    assert.equal(opJson(root, 'integrate', '--item', 'B-001').integrated, true);
    bindSession(root, operator, 'role', 'product-manager');
    const status = handleEvent(root, operator, { kind: 'context', cwd: root, session: 'role' });
    assert.match(status.context, /product-manager/);
    assert.equal(gitIn(root, 'show', 'solo/integration:' + file), 'export type Money = number;\n');
    assert.equal(JSON.parse(gitIn(root, 'show', 'solo/integration:' + evidence)).revision, commit);
    endSession(root, 'antigravity:role');
    select('claude');
    const final = opJson(root, 'status');
    assert.deepEqual(final.dispatchable, ['B-002', 'B-003']);
    assert.deepEqual(operationState(root).assignments.map((a) => a.agent_id), ['codex:role', 'opencode:role']);
    assert.equal(provenanceReport(wt).commits.find((c) => c.sha === commit).agent_id, 'codex:role');
  });

  for (const host of ['codex', 'opencode', 'antigravity']) test(`${host} supervised provenance follows observed edits and rejects mixed authorship`, () => {
    const root = realpathSync(approved({ dispatch: 'central' }));
    const adapter = adapterFor(host);
    switchHost(root, adapter);
    const { assignment: a } = opJson(root, 'assign', '--item', 'B-001');
    bindSession(root, adapter, 'worker', 'tech-lead', a.id);
    const file = 'src/contracts/index.ts';
    const path = a.worktree + '/' + file;
    const wt = join(root, a.worktree);
    const event = (kind, call) => {
      const hook = kind === 'before' ? 'PreToolUse' : 'PostToolUse';
      const input = {
        codex: { hook_event_name: hook, tool_name: 'apply_patch', session_id: 'worker', cwd: root, tool_use_id: call,
          tool_input: { command: `*** Begin Patch\n*** Add File: ${path}\n+work\n*** End Patch` } },
        opencode: { kind, tool: 'write', sessionID: 'worker', directory: root, callID: call, args: { filePath: join(root, path) } },
        antigravity: { hookEventName: hook, conversationId: 'worker', cwd: root, workspacePaths: [root],
          toolCall: { id: call, name: 'write_file', args: { Path: join(root, path) } } },
      }[host];
      return handleEvent(root, adapter, adapter.normalize(input, root));
    };
    const scope = handleEvent(root, adapter, { kind: 'context', cwd: root, session: 'worker', model: 'test-model' });
    assert.match(scope.context, /Assignment W-1: contract work/);
    assert.match(scope.context, /Only the operator/);
    assert.throws(() => event('after', 'fake'), /Unmatched/);
    event('before', 'a1');
    write(root, { [path]: 'work\n' });
    assert.throws(() => commitSession(root, a.id, 'early'), /no matching/);
    event('after', 'a1');
    assert.throws(() => event('after', 'a1'), /Unmatched/);
    write(root, { [path]: 'work and an unobserved change\n' });
    assert.throws(() => commitSession(root, a.id, 'mixed'), /Unobserved/);
    assert.equal(gitIn(wt, 'diff', '--cached', '--name-only'), '');
    write(root, { [path]: 'work\n' });
    if (process.platform !== 'win32') {
      chmodSync(join(root, path), 0o755);
      assert.throws(() => commitSession(root, a.id, 'executable'), /file mode/);
      chmodSync(join(root, path), 0o644);
    }
    gitIn(wt, 'add', file);
    assert.throws(() => commitSession(root, a.id, 'staged'), /staged/);
    assert.equal(gitIn(wt, 'diff', '--cached', '--name-only').trim(), file);
    gitIn(wt, 'reset', '-q', '--', file);
    const result = commitSession(root, a.id, 'assigned work');
    assert.equal(result.commit, gitIn(wt, 'rev-parse', 'HEAD').trim());
    const change = provenanceReport(wt).commits.find((c) => c.sha === result.commit);
    assert.equal(change.agent_id, host + ':worker');
    assert.equal(change.execution.model, 'test-model');
    assert.equal(change.source, 'observed-edits');
    assert.equal(change.by, 'agent');
  });

  test('a worker commits only its own open assignment, without running the project\'s hooks', () => {
    const root = approved();
    const hooks = join(root, 'hooks');
    write(root, { 'hooks/pre-commit': '#!/bin/sh\ntouch "$(dirname "$0")/ran"\nexit 1\n' });
    chmodSync(join(hooks, 'pre-commit'), 0o755);
    gitIn(root, 'config', 'core.hooksPath', hooks);
    assert.match(op(root, 'commit', '--item', 'B-001', '--message', 'x').stderr, /no open assignment with a worktree/);
    const a = opJson(root, 'assign', '--item', 'B-001').assignment;
    const wt = join(root, a.worktree);
    assert.match(op(root, 'commit', '--item', 'B-001', '--message', 'x').stderr, /nothing to commit/);
    write(wt, { 'src/contracts/a.ts': 'a\n', 'src/contracts/b.ts': 'b\n' });
    const only = opJson(wt, 'commit', '--item', 'B-001', '--message', 'part; of it', '--paths', 'src/contracts/a.ts');
    assert.deepEqual([only.files, only.branch], [['src/contracts/a.ts'], 'solo/B-001']);
    assert.deepEqual(opJson(root, 'commit', '--item', 'B-001', '--message', 'rest').files, ['src/contracts/b.ts']);
    assert.equal(existsSync(join(hooks, 'ran')), false, 'it runs outside the sandbox, so repository code must not run');
    write(wt, { '.agent-dev/approvals.jsonl': 'forged\n' });
    assert.match(op(root, 'commit', '--item', 'B-001', '--message', 'x').stderr, /only the human writes the approval ledger/);
    rmSync(join(wt, '.git'));
    gitIn(wt, 'init', '-q', '-b', 'solo/B-001');
    assert.match(op(root, 'commit', '--item', 'B-001', '--message', 'x').stderr, /not a git worktree of this project/);
  });

  test('an outdated starting point is refused before it costs an attempt, and moves forward only before integration', () => {
    const root = approved();
    const start = gitIn(root, 'rev-parse', 'HEAD').trim();
    gitIn(root, 'branch', 'solo/integration', start);
    const contract = join(root, '.agent-dev/contracts/C-001.md');
    const planned = join(root, '.features/F-001/planned.md');
    assert.ok(existsSync(contract) && existsSync(planned));
    opJson(root, 'assign', '--item', 'B-001');
    op(root, 'release', '--assignment', 'W-1', '--outcome', 'cancelled', '--reason', 'outdated');
    gitIn(root, 'rm', '-q', '--cached', '.agent-dev/contracts/C-001.md');
    gitIn(root, 'commit', '-qm', 'contract not recorded');
    assert.equal(op(root, 'base', '--revision', 'HEAD').status, 0);
    const refused = op(root, 'assign', '--item', 'B-001');
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /lacks the approved .*C-001\.md.*No attempt was used/);
    const head = commitAll(root, 'record the contract');
    assert.equal(opJson(root, 'base', '--revision', 'HEAD').commit, head);
    const again = opJson(root, 'assign', '--item', 'B-001').assignment;
    assert.deepEqual([again.id, again.attempt, again.base], ['W-2', 1, head], 'the refused assignment was not recorded, and the cancelled one costs no attempt');
    assert.equal(gitIn(join(root, again.worktree), 'rev-parse', 'HEAD').trim(), head, 'an untouched worktree is brought up to date');
    assert.match(op(root, 'base', '--revision', 'HEAD').stderr, /release the open assignments first/);
  });

  test('the backlog derives status from approvals, contracts and typed dependencies', () => {
    const root = project();
    assert.deepEqual(statusOf(root), { 'B-001': 'unrefined', 'B-002': 'unrefined', 'B-003': 'unrefined', 'B-004': 'unrefined' });
    const st = opJson(root, 'status');
    assert.deepEqual(st.dispatchable, [], 'nothing is dispatched before the mission is approved');
    assert.deepEqual(st.human_decisions.map((d) => d.type), ['mission', 'contract', 'refinement']);
    assert.match(st.human_decisions[1].command, /solo approve --kind contract --target C-001$/);
    assert.equal(op(root, 'assign', '--item', 'B-001').status, 1);

    const root2 = approved();
    assert.deepEqual(statusOf(root2), { 'B-001': 'ready', 'B-002': 'blocked', 'B-003': 'blocked', 'B-004': 'blocked' });
    const waits = JSON.parse(solo(root2, 'backlog', '--json').stdout).items.find((i) => i.id === 'B-002').waiting_on;
    assert.match(waits.join('\n'), /contract C-001 is not implemented and integrated \(B-001\)/);
    assert.deepEqual(JSON.parse(solo(root2, 'backlog', '--json').stdout).overlaps.map((o) => o.items), [['B-002', 'B-004']], 'overlapping ownership is reported, so those items serialize');
  });

  test('one loop: contract first, features concurrently, evidence-gated release, integration, then the integration item', () => {
    const root = approved();
    let st = opJson(root, 'status');
    assert.deepEqual(st.dispatchable, ['B-001']);

    const w1 = opJson(root, 'assign', '--item', 'B-001');
    assert.equal(w1.assignment.id, 'W-1');
    assert.match(w1.brief, /Assignment W-1: contract work on backlog item B-001/);
    assert.match(w1.brief, /SOLO-REPORT: done \| blocked \| failed/);
    const wt1 = join(root, '.agent-dev/worktrees/B-001');
    assert.ok(existsSync(join(wt1, '.agent-dev/backlog.yaml')), 'the worktree carries the records of its branch');
    assert.equal(gitIn(root, 'status', '--porcelain', '--', '.agent-dev/worktrees').trim(), '', 'worktrees are excluded from the main checkout');
    assert.equal(op(root, 'assign', '--item', 'B-002').status, 1, 'a blocked item is refused');
    opJson(root, 'attach', '--assignment', 'W-1', '--agent', 'agent-1');

    const stop = (agent, message, active = false) => hook(root, 'subagent-stop', { agent_id: agent, last_assistant_message: message, stop_hook_active: active });
    let r = stop('agent-1', 'All finished, looks great.');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /SOLO-REPORT/);
    write(wt1, { 'src/contracts/pricing.ts': 'export type Money = number;\n' });
    r = stop('agent-1', 'Implemented.\nSOLO-REPORT: done — interface and contract tests');
    assert.equal(r.status, 2, 'done with uncommitted work is refused');
    assert.match(r.stderr, /uncommitted product changes/);
    commitAll(wt1, 'contract C-001');
    assert.equal(stop('agent-1', 'SOLO-REPORT: done — interface and contract tests').status, 0);
    assert.equal(stop('someone-else', 'no report').status, 0, 'agents outside the operation are not gated');
    st = opJson(root, 'status');
    assert.deepEqual(st.attention.stopped, ['W-1']);

    opJson(root, 'release', '--assignment', 'W-1', '--outcome', 'completed');
    assert.equal(statusOf(root)['B-001'], 'verified');
    const integrationTree = join(root, '.agent-dev/worktrees/_integration');
    write(integrationTree, { 'src/human-notes.md': 'uncommitted work\n' });
    r = op(root, 'integrate', '--item', 'B-001');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /uncommitted changes/);
    assert.equal(readFileSync(join(integrationTree, 'src/human-notes.md'), 'utf8'), 'uncommitted work\n', 'integration never discards uncommitted work');
    rmSync(join(integrationTree, 'src/human-notes.md'));
    const integrated = opJson(root, 'integrate', '--item', 'B-001');
    assert.equal(integrated.integrated, true);
    assert.deepEqual(statusOf(root), { 'B-001': 'integrated', 'B-002': 'ready', 'B-003': 'ready', 'B-004': 'blocked' });

    st = opJson(root, 'status');
    assert.deepEqual(st.dispatchable, ['B-002', 'B-003'], 'independent features run concurrently against the contract');
    const w2 = opJson(root, 'assign', '--item', 'B-002').assignment;
    const w3 = opJson(root, 'assign', '--item', 'B-003').assignment;
    assert.ok(existsSync(join(root, w2.worktree, 'src/contracts/pricing.ts')), 'features start from the integrated contract');
    assert.equal(op(root, 'assign', '--item', 'B-004').status, 1);

    r = op(root, 'release', '--assignment', w2.id, '--outcome', 'completed');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /not verified in .*F-001\.R1/, 'a release without evidence is refused');

    deliver(root, 'B-002', 'F-001', 'F-001.R1', 'src/cart/cart.ts');
    opJson(root, 'release', '--assignment', w2.id, '--outcome', 'completed', '--evidence', '.features/F-001/verified.md');
    const merged = opJson(root, 'integrate', '--item', 'B-002');
    assert.equal(merged.integrated, true, JSON.stringify(merged).slice(0, 2000));

    opJson(root, 'note', '--assignment', w3.id, '--action', 'challenge', '--detail', 'no commits or check records after 70 minutes');
    opJson(root, 'release', '--assignment', w3.id, '--outcome', 'replaced', '--reason', 'stalled after a challenge');
    const w3b = opJson(root, 'assign', '--item', 'B-003').assignment;
    assert.deepEqual([w3b.attempt, w3b.run_id, w3b.worktree], [2, w3.run_id, w3.worktree], 'a replacement keeps the work, run and budget');
    deliver(root, 'B-003', 'F-002', 'F-002.R1', 'src/pricing/price.ts');
    opJson(root, 'release', '--assignment', w3b.id, '--outcome', 'completed');
    assert.equal(opJson(root, 'integrate', '--item', 'B-003').integrated, true);

    assert.equal(statusOf(root)['B-004'], 'ready', 'the integration item becomes executable when what it connects is integrated');
    const w4 = opJson(root, 'assign', '--item', 'B-004');
    assert.match(w4.brief, /integration work on backlog item B-004/);
    assert.ok(existsSync(join(root, w4.assignment.worktree, 'src/cart/cart.ts')) && existsSync(join(root, w4.assignment.worktree, 'src/pricing/price.ts')));

    const m = JSON.parse(cli(root, 'metrics', '--json').stdout);
    assert.equal(m.operation.integrations, 3);
    assert.deepEqual(m.operation.outcomes, { completed: 3, replaced: 1 });
    assert.equal(m.rates.find((x) => x.label === 'replacement rate of build assignments').value, 1 / 5);
    assert.deepEqual(messages(root), []);
  });

  test('worktrees read approvals from the main ledger, and a branch that touches the ledger never integrates', () => {
    const root = approved();
    opJson(root, 'assign', '--item', 'B-001');
    const wt = join(root, '.agent-dev/worktrees/B-001');
    approveJson(root, '--kind', 'decision', '--target', 'D-9');
    assert.equal(solo(wt, 'approval-status', '--kind', 'decision', '--target', 'D-9').status, 0, 'an approval granted after dispatch is visible');
    appendFileSync(join(wt, '.agent-dev/approvals.jsonl'), '{"id":"A-20990101T000000Z-ffff","kind":"pfs","target":"F-001"}\n');
    write(wt, { 'src/contracts/pricing.ts': 'x\n' });
    commitAll(wt, 'forged approval');
    assert.equal(solo(wt, 'validate').status, 0, 'the branch copy of the ledger is ignored');
    const st = opJson(root, 'status');
    assert.deepEqual(st.assignments[0].ledger_touched, ['.agent-dev/approvals.jsonl']);
    const r = op(root, 'release', '--assignment', 'W-1', '--outcome', 'completed');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /changes the approval ledger/);
    const blocked = hook(root, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(wt, '.agent-dev/approvals.jsonl'), content: '' } });
    assert.equal(blocked.status, 2, 'built-in tools cannot write a worktree ledger copy either');
  });

  test('capacity, ownership, attempt budgets, pause and the envelope bound dispatch', () => {
    const root = approved({ concurrency: 1, mergeToIntegration: 'no' });
    opJson(root, 'assign', '--item', 'B-001');
    let r = op(root, 'assign', '--item', 'B-001', '--role', 'review');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no capacity/);
    for (let k = 0; k < 2; k++) {
      opJson(root, 'release', '--assignment', `W-${k + 1}`, '--outcome', 'failed', '--reason', 'tests red');
      opJson(root, 'assign', '--item', 'B-001');
    }
    opJson(root, 'release', '--assignment', 'W-3', '--outcome', 'failed', '--reason', 'tests red');
    r = op(root, 'assign', '--item', 'B-001');
    assert.match(r.stderr, /used all 3 attempts/);
    assert.ok(opJson(root, 'status').human_decisions.some((d) => d.type === 'budget'));
    opJson(root, 'pause', '--reason', 'human away');
    assert.match(op(root, 'assign', '--item', 'B-001').stderr, /paused/);
    opJson(root, 'resume');
    assert.match(op(root, 'integrate', '--item', 'B-001').stderr, /merge_to_integration: no/);
  });

  test('cancelled assignments cost no attempt, however many there are', () => {
    const root = approved();
    for (let k = 1; k <= 4; k++) {
      assert.equal(opJson(root, 'assign', '--item', 'B-001').assignment.attempt, 1);
      opJson(root, 'release', '--assignment', `W-${k}`, '--outcome', 'cancelled', '--reason', 'outdated copy');
    }
    assert.deepEqual(opJson(root, 'status').dispatchable, ['B-001']);
    assert.equal(JSON.parse(cli(root, 'metrics', '--json').stdout).operation.attempts_per_item['B-001'], 0);
  });

  test('an item whose only open requirement is the human\'s check waits for them without costing an attempt', () => {
    const root = approved();
    write(root, { '.agent-dev/issues/I-0001-frame-time.md': ISSUE('I-0001', { type: 'gap', requirements: 'F-001.R2' }) });
    commitAll(root, 'track the human check');
    opJson(root, 'assign', '--item', 'B-001');
    const contract = join(root, '.agent-dev/worktrees/B-001');
    write(contract, { 'src/contracts/pricing.ts': 'export type Money = number;\n' });
    commitAll(contract, 'contract');
    opJson(root, 'release', '--assignment', 'W-1', '--outcome', 'completed');
    opJson(root, 'integrate', '--item', 'B-001');
    write(root, { '.agent-dev/backlog.yaml': readFileSync(join(root, '.agent-dev/backlog.yaml'), 'utf8').replace('requirements: [F-001.R1]', 'requirements: [F-001.R1, F-001.R2]') });

    const { assignment } = opJson(root, 'assign', '--item', 'B-002');
    const wt = deliver(root, 'B-002', 'F-001', 'F-001.R1', 'src/cart/cart.ts');
    const verified = join(wt, '.features/F-001/verified.md');
    const withHumanCheck = (status, issue) => {
      const text = readFileSync(verified, 'utf8').split('\n').filter((l) => !l.includes('F-001.R2')).join('\n')
        .replace('| Evidence reference |\n|---|---|---|---|---|---|', '| Evidence reference | Issue |\n|---|---|---|---|---|---|---|');
      const lines = text.split('\n');
      const row = lines.findIndex((l) => l.startsWith('| F-001.R1'));
      if (lines[row].split('|').length === 8) lines[row] += ' |';
      lines.splice(row + 1, 0, `| F-001.R2 | browser | Needs the human | ${status} | | | ${issue} |`);
      writeFileSync(verified, lines.join('\n'));
    };
    const plan = join(wt, '.agent-dev/runs/R-B-002/plan.yaml');
    writeFileSync(plan, `${readFileSync(plan, 'utf8')}  - id: s2\n    status: blocked\n    requirement_refs: [F-001.R2]\n    evidence_refs: []\n`);
    const release = (...args) => op(root, 'release', '--assignment', assignment.id, '--outcome', 'awaiting-human', '--reason', 'measure the frame time in Chrome', ...args);

    withHumanCheck('failed', 'I-0001');
    commitAll(wt, 'failed check');
    assert.match(release('--awaiting', 'F-001.R2').stderr, /F-001\.R2 must be "unverified" with a linked issue/);
    withHumanCheck('unverified', 'I-0001');
    assert.match(release('--awaiting', 'F-001.R2').stderr, /uncommitted work or records/);
    commitAll(wt, 'waiting for the human');
    assert.equal(release().status, 2);
    assert.match(release('--awaiting', 'F-001.R1').stderr, /F-001\.R1 must be "unverified".*not verified in .*F-001\.R2/);
    assert.match(release('--awaiting', 'F-002.R1').stderr, /F-002\.R1 is not a requirement of B-002/);
    const done = release('--awaiting', 'F-001.R2');
    assert.equal(done.status, 0, done.stderr);

    assert.equal(statusOf(root)['B-002'], 'awaiting-human');
    const st = opJson(root, 'status');
    assert.deepEqual(st.dispatchable, ['B-003'], 'nothing is dispatched until the human answers');
    assert.match(st.human_decisions.find((d) => d.type === 'human-check').message, /F-001\.R2.*measure the frame time in Chrome/);
    assert.match(solo(root, 'lifecycle').stdout, /human-check: B-002/);
    const next = opJson(root, 'assign', '--item', 'B-002');
    assert.equal(next.assignment.attempt, 1);
    assert.match(next.brief, /The human has now checked F-001\.R2/);
  });

  test('a feature built before the operation continues its own run', () => {
    const plan = (id) => ({ [`.agent-dev/runs/${id}/plan.yaml`]: `run_id: ${id}\nmode: full\nstatus: blocked\nselected_scope: [F-001]\nslices:\n  - id: s1\n    status: blocked\n    requirement_refs: [F-001.R1]\n    evidence_refs: []\n` });
    const assignedRun = (runs) => {
      const root = approved();
      write(root, { '.agent-dev/backlog.yaml': readFileSync(join(root, '.agent-dev/backlog.yaml'), 'utf8').replaceAll('    contracts: [C-001]\n', ''), ...Object.assign({}, ...runs.map(plan)) });
      commitAll(root, 'earlier work');
      return opJson(root, 'assign', '--item', 'B-002').assignment.run_id;
    };
    assert.equal(assignedRun(['R-20261210-1']), 'R-20261210-1');
    assert.equal(assignedRun(['R-20261210-1', 'R-20261211-1']), 'R-B-002', 'an ambiguous history is not guessed');
  });

  test('worktree commands that would stay inside the sandbox are refused before they run', () => {
    const root = approved();
    const run = (command) => hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: 'sandbox', tool_input: { command } });
    for (const command of [
      'cd .agent-dev/worktrees/B-001 && solo operation commit --item B-001 --message "x"',
      'solo operation commit --item B-001 --message "x" | tail -5',
      'solo operation commit --item B-001 --message "x" && git status',
      'solo operation commit --item B-001 --message "$(cat <<\'EOF\'\nsubject "quoted"\n\nbody\nEOF\n)"',
      'git status; solo operation assign --item B-001',
      'cd x\nsolo operation integrate --item B-001',
    ]) {
      const r = run(command);
      assert.equal(r.status, 2, command);
      assert.match(r.stderr, /only as a command of its own/);
    }
    for (const command of [
      'solo operation commit --item B-001 --message "x"',
      'solo operation commit --item B-001 --message "a; b && c (d)\n\nCo-Authored-By: X <x@example.com>" 2>&1',
      'solo operation base --revision HEAD',
      'solo operation status | head -5',
      'cd x && solo operation commit --help',
      'grep -rn "solo operation commit" playbook | head',
      'cat > note.md <<\'EOF\'\nsolo operation commit --item X\nEOF',
    ]) assert.equal(run(command).status, 0, command);
  });

  test('records are validated: envelope, contracts, backlog shape and cycles, and the operation log', () => {
    const root = project();
    write(root, {
      '.agent-dev/mission.md': readFileSync(join(root, '.agent-dev/mission.md'), 'utf8').replace('| concurrency | 2 |', '| concurrency | many |\n| speed | max |'),
      '.agent-dev/contracts/C-001.md': CONTRACT('C-001', 'B-404', 'B-002').replace('Status: draft', 'Status: agreed'),
      '.agent-dev/backlog.yaml': BACKLOG.replace('    connects: [B-002, B-003]', '    connects: [B-002]').replace('    contracts: [C-001]\n    owns: [src/cart/**]', '    contracts: [C-001]\n    blocked_by: [B-004]\n    owns: [src/cart/**]')
        .replace('    feature: F-002', '    feature: F-404'),
      '.agent-dev/operation/events.jsonl': '{"timestamp":"2026-12-11T10:00:00Z","event":"released","assignment":"W-9","outcome":"completed"}\n',
    });
    const errs = messages(root).join('\n');
    for (const re of [/envelope setting concurrency has an invalid value "many"/, /unknown envelope setting "speed"/, /agreed contract C-001 must cite exactly one approval/,
      /C-001: B-404 is not an item/, /B-004: an integration item connects at least two items/, /dependency cycle: .*B-002 -> B-004 -> B-002/, /B-003: feature F-404 is not in/,
      /released names unknown assignment W-9/]) {
      assert.match(errs, re);
    }
  });

  test('an assignment built on intent that changes is invalidated, and impact lists what the change touches', () => {
    const root = approved();
    const a = opJson(root, 'assign', '--item', 'B-001');
    assert.ok(a.assignment.revisions['contract:C-001']);
    let st = opJson(root, 'status');
    assert.deepEqual(st.attention.invalidated, []);
    const contract = join(root, '.agent-dev/contracts/C-001.md');
    writeFileSync(contract, `${readFileSync(contract, 'utf8')}\nAmended: totals include tax.\n`);
    st = opJson(root, 'status');
    assert.deepEqual(st.attention.invalidated, [a.assignment.id]);
    const w = st.assignments.find((x) => x.id === a.assignment.id);
    assert.equal(w.state, 'invalidated');
    assert.deepEqual(w.invalidated_by, ['contract:C-001']);
    assert.match(solo(root, 'operation', 'status').stdout, /built on superseded contract:C-001: release it as cancelled/);
    const byContract = JSON.parse(solo(root, 'impact', '--contract', 'C-001', '--json').stdout);
    assert.deepEqual(byContract.items.map((i) => i.id).sort(), ['B-001', 'B-002', 'B-003', 'B-004']);
    assert.deepEqual(byContract.open_assignments.map((x) => x.item), ['B-001']);
    const byFeature = JSON.parse(solo(root, 'impact', '--feature', 'F-001', '--json').stdout);
    assert.deepEqual(byFeature.items.map((i) => i.id).sort(), ['B-002', 'B-004']);
    assert.ok(currentPfs(root, 'F-001').startsWith('sha256:'));
  });
});

describe('scripts/sync.mjs --check', () => {
  const sync = (root, ...args) => spawnSync(process.execPath, [join(root, 'scripts/sync.mjs'), ...args], { encoding: 'utf8' });
  const copy = () => {
    const root = join(tmp(), 'repo');
    cpSync(repo, root, { recursive: true, filter: (src) => !/[\\/](\.git|node_modules)([\\/]|$)/.test(src) });
    return root;
  };
  const edit = (root, file, fn) => writeFileSync(join(root, file), fn(readFileSync(join(root, file), 'utf8')));

  test('the repository is in sync', () => {
    const r = sync(repo, '--check');
    assert.equal(r.status, 0, r.stderr);
  });

  const cases = [
    ['broken link with a fragment', (r) => edit(r, 'skills/developer/SKILL.md', (t) => `${t}\nSee [x](references/missing.md#a).\n`), /broken link references\/missing.md/],
    ['name and description outside the frontmatter', (r) => edit(r, 'skills/reviewer/SKILL.md', (t) => t.replace(/^---\n[\s\S]*?\n---\n/, '') + '\nname: reviewer\ndescription: x\n'), /frontmatter/],
    ['missing disable-model-invocation', (r) => edit(r, 'skills/setup/SKILL.md', (t) => t.replace('disable-model-invocation: true\n', '')), /must set disable-model-invocation/],
    ['agent preloading a user-only skill', (r) => edit(r, 'agents/cto.md', (t) => t.replace('  - cto', '  - setup')), /preloads setup, which is user-invoked only/],
    ['missing role agent', (r) => rmSync(join(r, 'agents/researcher.md')), /agents\/researcher.md is missing/],
    ['invalid template', (r) => edit(r, 'templates/run-config.yaml', (t) => `${t}\nlimits: [unclosed\n`), /templates\/run-config.yaml/],
    ['role skill without its role assignment', (r) => edit(r, 'skills/tech-lead/SKILL.md', (t) => t.replace('You are a Tech Lead.', 'Coordinate the build.')), /must start, right after the frontmatter, with "You are a Tech Lead\."/],
    ['role skill without an authority section', (r) => edit(r, 'skills/qa-lead/SKILL.md', (t) => t.replace('## Outside your authority', '## Limits')), /qa-lead: role skill lacks a "## Outside your authority" section/],
    ['unknown skill name', (r) => edit(r, 'skills/developer/SKILL.md', (t) => `${t}\nInvoke \`nonexistent-skill\` now.\n`), /nonexistent-skill/],
    ['playbook names a missing template', (r) => edit(r, 'playbook/contract.md', (t) => `${t}\nUse \`templates/nothere.yaml\`.\n`), /names missing file templates\/nothere.yaml/],
    ['broken link in a reference file', (r) => edit(r, 'playbook/contract.md', (t) => `${t}\nSee [x](nothere.md).\n`), /references\/contract.md: broken link nothere.md/],
    ['version mismatch', (r) => edit(r, 'package.json', (t) => t.replace(/"version": "[^"]+"/, '"version": "9.9.9"')), /package.json: version 9.9.9 differs/],
    ['engines out of step', (r) => edit(r, 'package.json', (t) => t.replace(/"node": "[^"]+"/, '"node": ">=20"')), /engines.node must be/],
    ['package names a missing file', (r) => edit(r, 'package.json', (t) => t.replace('"bin/solo.mjs"', '"bin/missing.mjs"')), /package.json names missing file bin\/missing.mjs/],
    ['hand-edited copy', (r) => edit(r, 'skills/developer/scripts/solo-check.mjs', (t) => `${t}\n// tamper\n`), /stale skills\/developer\/scripts\/solo-check.mjs/],
  ];
  for (const [name, breakIt, expected] of cases) {
    test(`catches: ${name}`, () => {
      const root = copy();
      breakIt(root);
      const r = sync(root, '--check');
      assert.equal(r.status, 1, `expected failure; output: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, expected);
    });
  }
});

test('the plugin declares its hooks', () => {
  const hooks = JSON.parse(readFileSync(join(repo, 'hooks/hooks.json'), 'utf8'));
  assert.ok(hooks.hooks.PreToolUse && hooks.hooks.Stop);
  assert.ok(existsSync(HOOK));
});
