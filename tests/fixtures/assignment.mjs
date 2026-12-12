import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function reserveFixture({ cwd, env, repo }) {
  const git = (...args) => execFileSync('git', args, { cwd, env });
  const solo = (...args) => JSON.parse(execFileSync(process.execPath, [join(repo, 'bin/solo.mjs'), ...args, '--json'], { cwd, env, encoding: 'utf8' }));
  git('config', 'user.name', 'SoloFactory Probe');
  git('config', 'user.email', 'probe@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('symbolic-ref', 'HEAD', 'refs/heads/main');
  const contract = `# Contract C-001

Status: draft
Revision: pending
Approval: pending
Owner: B-001
Consumers: none
Interface: src/contracts/value.txt

## Purpose
Local fixture only.

## Interface
A single line.
`;
  const backlog = `items:
  - id: B-001
    kind: contract
    contract: C-001
    priority: 1
    owns: [src/contracts/**]
`;
  const mission = readFileSync(join(repo, 'templates/mission.md'), 'utf8').replace('| dispatch | nested |', '| dispatch | central |');
  mkdirSync(join(cwd, '.agent-dev/contracts'), { recursive: true });
  mkdirSync(join(cwd, 'src/contracts'), { recursive: true });
  writeFileSync(join(cwd, 'src/contracts/README.md'), 'Fixture');
  writeFileSync(join(cwd, '.agent-dev/backlog.yaml'), backlog);
  for (const [file, text, kind, target, status] of [
    ['.agent-dev/contracts/C-001.md', contract, 'contract', 'C-001', 'agreed'],
    ['.agent-dev/mission.md', mission, 'mission', 'mission', 'approved'],
  ]) {
    writeFileSync(join(cwd, file), text);
    const record = solo('approve', '--kind', kind, '--target', target, '--by', 'fixture');
    writeFileSync(join(cwd, file), text.replace(/^Status: .*$/m, 'Status: ' + status)
      .replace(/^Revision: .*$/m, 'Revision: ' + record.revision).replace(/^Approval: .*$/m, 'Approval: ' + record.id));
  }
  git('add', '.agent-dev/approvals.jsonl', '.agent-dev/mission.md', '.agent-dev/backlog.yaml', '.agent-dev/contracts', 'src');
  git('commit', '-qm', 'Initialize fixture');
  const { assignment } = solo('operation', 'assign', '--item', 'B-001');
  assert.equal(assignment.id, 'W-1');
  return assignment;
}
