// Run with: node --test tests/
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { docRevision, parseYaml, validateProject } from '../runtime/solo-lib.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = join(repo, 'runtime', 'solo-check.mjs');
const HOOK = join(repo, 'runtime', 'solo-hook.mjs');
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
const hook = (root, mode, payload) => spawnSync(process.execPath, [HOOK, mode], {
  input: JSON.stringify({ cwd: root, ...payload }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root },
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

  test('an approved spec needs a matching developer approval and stays unchanged', () => {
    const root = baseline();
    const planned = join(root, '.features/F-001/planned.md');
    setHeader(planned, 'approved', docRevision(readFileSync(planned, 'utf8')), 'pending');
    assert.match(messages(root).join('\n'), /must cite an approval record/);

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
    write(root, { '.agent-dev/friction.csv': `${header}\n2026-12-10T10:00:00Z,E1,R1,F-001,s1,lead,build,revert,D1,1,"reason, with comma",ev\n2026-12-10T10:00:00Z,E1,R1\n` });
    const errs = messages(root).join('\n');
    assert.match(errs, /expected 12 columns/);
    assert.doesNotMatch(errs, /duplicate event_id/);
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
      '.agent-dev/runs/R1/metrics.json': JSON.stringify({ accepted_slices: 2, attempted_slices: 3, reverts: 1, human_interventions: 0, avoidable_interventions: 0, total_cost: 4, cost_currency: 'USD' }),
    });
    const m = JSON.parse(cli(root, 'metrics', '--json').stdout);
    const rate = (label) => m.rates.find((x) => x.label === label);
    assert.equal(rate('reverts per accepted slice').value, 0.5);
    assert.equal(rate('cost per accepted slice (USD)').value, 2);
    assert.equal(rate('avoidable share of interventions').value, null);
    assert.equal(m.friction_events_by_type.revert, 1);
  });
});

describe('Claude Code hook', () => {
  test('does nothing outside SoloFactory projects', () => {
    const r = hook(tmp(), 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: 'x/.agent-dev/approvals.jsonl', content: '' } });
    assert.equal(r.status, 0);
  });

  test('agents cannot write approvals or run approve', () => {
    const root = baseline();
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(root, '.agent-dev/approvals.jsonl'), content: '{}' } }).status, 2);
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command: 'echo {} >> .agent-dev/approvals.jsonl' } }).status, 2);
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command: 'node skills/x/scripts/solo-check.mjs approve --kind pfs --target F-001' } }).status, 2);
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command: 'node scripts/solo-check.mjs validate' } }).status, 0);
  });

  test('agents may read approval records but not change them through Bash', () => {
    const root = baseline();
    const bash = (command) => hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command } });
    const reads = [
      // issue #1: the read-only inspection that was rejected
      'cat docs/vision.md .features/index.md .features/F-001/planned.md .features/F-001/verified.md .agent-dev/approvals.jsonl; git log --oneline | head',
      'cat .agent-dev/approvals.jsonl',
      'head -n 5 .agent-dev/approval-uses.jsonl 2>/dev/null',
      'tail -1 ".agent-dev/approvals.jsonl"',
      "grep -c 'interop' .agent-dev/approvals.jsonl && wc -l .agent-dev/approval-uses.jsonl",
      'jq -r .id < .agent-dev/approvals.jsonl | sort | uniq -c',
      'git log --oneline -- .agent-dev/approvals.jsonl',
      'git diff HEAD -- .agent-dev/approvals.jsonl 2>&1',
      'ls -la .agent-dev/approvals.jsonl && node scripts/solo-check.mjs validate',
    ];
    for (const c of reads) assert.equal(bash(c).status, 0, c);
    const writes = [
      'echo {} >> .agent-dev/approvals.jsonl',
      'cat x > .agent-dev/approvals.jsonl',
      'cat .agent-dev/approvals.jsonl > /tmp/a; cp /tmp/a .agent-dev/approvals.jsonl',
      'cat .agent-dev/approvals.jsonl | tee .agent-dev/approval-uses.jsonl',
      'rm .agent-dev/approvals.jsonl',
      'mv x .agent-dev/approvals.jsonl',
      'cp x .agent-dev/approval-uses.jsonl',
      'touch .agent-dev/approvals.jsonl',
      'truncate -s 0 .agent-dev/approvals.jsonl',
      "sed -i '' 1d .agent-dev/approvals.jsonl",
      'cat .agent-dev/approvals.jsonl; rm -f other',
      'cat .agent-dev/approvals.jsonl && $(echo rm) .agent-dev/approvals.jsonl',
      'cat .agent-dev/approvals.jsonl `rm x`',
      'cat "$(rm .agent-dev/approvals.jsonl)"',
      'cat .agent-dev/approvals.jsonl; (rm x)',
      'F=.agent-dev/approvals.jsonl; : > $F',
      'cat <<EOF > .agent-dev/approvals.jsonl\n{}\nEOF',
      'sort -o .agent-dev/approvals.jsonl .agent-dev/approvals.jsonl',
      'uniq .agent-dev/approvals.jsonl .agent-dev/approval-uses.jsonl',
      'git checkout -- .agent-dev/approvals.jsonl',
      'git log --output=.agent-dev/approvals.jsonl',
      'rg --pre ./x approvals .agent-dev/approvals.jsonl',
      'find .agent-dev -name approvals.jsonl -delete',
      'node -e "1" .agent-dev/approvals.jsonl',
      'node scripts/solo-check.mjs approve --kind pfs --target F-001 # approvals.jsonl',
      'cat .agent-dev/approvals.jsonl &> .agent-dev/approval-uses.jsonl',
      'echo x >| .agent-dev/APPROVALS.JSONL',
      "cat '.agent-dev/approvals.jsonl",
    ];
    for (const c of writes) {
      const r = bash(c);
      assert.equal(r.status, 2, c);
      assert.match(r.stderr, /reserved for the developer|only the developer records approvals/, c);
    }
  });

  test('gated interop tools need one unused approval per invocation', () => {
    const root = baseline();
    const run = (command) => hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_input: { command } });
    const denied = run('./tools/seed --rows 3');
    assert.equal(denied.status, 2);
    assert.match(denied.stderr, /requires developer approval/);
    assert.equal(run('./tools/seeder --rows 3').status, 0, 'a different command is not the tool');

    assert.equal(cli(root, 'approve', '--kind', 'interop-invocation', '--target', 'seed-data', '--by', 'tester').status, 0);
    assert.equal(run('cd app && ./tools/seed --rows 3').status, 0);
    assert.equal(run('./tools/seed --rows 3').status, 2, 'the approval was used up');
    assert.deepEqual(messages(root), []);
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
    ['broken link with a fragment', (r) => edit(r, 'skills/build/SKILL.md', (t) => `${t}\nSee [x](references/missing.md#a).\n`), /broken link references\/missing.md/],
    ['name and description outside the frontmatter', (r) => edit(r, 'skills/code-review/SKILL.md', (t) => t.replace(/^---\n[\s\S]*?\n---\n/, '') + '\nname: code-review\ndescription: x\n'), /frontmatter/],
    ['missing disable-model-invocation', (r) => edit(r, 'skills/build/SKILL.md', (t) => t.replace('disable-model-invocation: true\n', '')), /must set disable-model-invocation/],
    ['invalid template', (r) => edit(r, 'templates/run-config.yaml', (t) => `${t}\nlimits: [unclosed\n`), /templates\/run-config.yaml/],
    ['unknown skill name', (r) => edit(r, 'skills/build/SKILL.md', (t) => `${t}\nInvoke \`nonexistent-skill\` now.\n`), /nonexistent-skill/],
    ['playbook names a missing template', (r) => edit(r, 'playbook/contract.md', (t) => `${t}\nUse \`templates/nothere.yaml\`.\n`), /names missing file templates\/nothere.yaml/],
    ['broken link in a reference file', (r) => edit(r, 'playbook/contract.md', (t) => `${t}\nSee [x](nothere.md).\n`), /references\/contract.md: broken link nothere.md/],
    ['hand-edited copy', (r) => edit(r, 'skills/build/scripts/solo-check.mjs', (t) => `${t}\n// tamper\n`), /stale skills\/build\/scripts\/solo-check.mjs/],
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
