import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { clopperPearsonLower, skillDecision, spawnDecision, trustReport } from '../runtime/solo-ceo.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = join(repo, 'runtime', 'solo-check.mjs');
const HOOK = join(repo, 'runtime', 'solo-hook.mjs');
const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

function tmp() { const d = mkdtempSync(join(tmpdir(), 'solo-ceo-')); temps.push(d); return d; }
function write(root, files) {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
}
const cli = (root, ...args) => spawnSync(process.execPath, [CHECK, ...args], { cwd: root, encoding: 'utf8' });
const json = (root, ...args) => { const r = cli(root, ...args, '--json'); return { status: r.status, data: r.stdout ? JSON.parse(r.stdout) : null, stderr: r.stderr }; };
const pluginData = tmp();
const hook = (root, mode, payload) => spawnSync(process.execPath, [HOOK, mode], {
  input: JSON.stringify({ cwd: root, ...payload }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root, CLAUDE_PLUGIN_DATA: pluginData },
});
const approve = (root, ...args) => {
  const r = cli(root, 'approve', ...args, '--by', 'human', '--json');
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const readLog = (root, rel) => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function project() {
  const root = tmp();
  write(root, { '.agent-dev/.keep': '' });
  return root;
}

const DECISION = ({ id = 'D-0001', kind = 'refinement', category = 'eraser', exposure = 'neutral', extra = '', options = ['Whole stroke vanishes', 'Split into two pieces'] } = {}) => `# Decision ${id}: eraser behaviour

Status: open
Kind: ${kind}
Category: ${category}
Exposure: ${exposure}
Exposure reason: ${exposure === 'assisted' ? 'the analyst proposed an option' : '-'}
Asked by: product-analyst
Feature: F-001
${extra}
## Exploration
Paper erasers remove only what they touch; most apps remove whole strokes.

## Packet
Question: When you erase across the middle of a stroke, what happens to the rest of it?

${options.map((o) => `### ${o}
${o} happens.
- Evidence: observed in comparable apps
- Risks: surprises some users
- Trade-offs: speed against precision
- Consequences: sets how selection works
`).join('\n')}
## Rationale
`;

const ask = (id, question, options) => ({
  questions: [{ header: id, question, multiSelect: false, options: [...options.map((o) => ({ label: o, description: `${o} happens.` })), { label: 'Need a recommendation', description: 'Show me a recommendation before I decide. This decision then counts as assisted.' }] }],
});
const QUESTION = 'When you erase across the middle of a stroke, what happens to the rest of it?';

function openDecision(root, id = 'D-0001', opts = {}) {
  write(root, { [`.agent-dev/decisions/${id}.md`]: DECISION({ id, ...opts }) });
  const r = cli(root, 'decision', 'open', id);
  assert.equal(r.status, 0, r.stderr);
}

function predict(root, id, probabilities) {
  const r = cli(root, 'decision', 'predict', id, '--probabilities', JSON.stringify(probabilities), '--model', 'test-model');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'recorded', 'the predictor\'s command never echoes the prediction');
  stamp(root);
}

function stamp(root) {
  const id = `stamp-${Math.random()}`;
  assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'true' } }).status, 0);
  assert.equal(hook(root, 'post-tool-use', { tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'true' } }).status, 0);
}

function answer(root, id, choice, options = ['Whole stroke vanishes', 'Split into two pieces']) {
  sleep(5);
  const input = ask(id, QUESTION, options);
  const pre = hook(root, 'pre-tool-use', { tool_name: 'AskUserQuestion', tool_input: input });
  assert.equal(pre.status, 0, pre.stderr);
  const post = hook(root, 'post-tool-use', { tool_name: 'AskUserQuestion', tool_input: input, tool_response: { questions: input.questions, answers: { [QUESTION]: choice } } });
  assert.equal(post.status, 0, post.stderr);
}

describe('swarm: managers spawn in a fixed tree', () => {
  test('only managers start agents, and only the children the table allows', () => {
    assert.equal(spawnDecision({ callerId: null, requestedType: 'cto' }).allowed, true);
    assert.equal(spawnDecision({ callerId: 'a1', callerType: 'solo:cto', requestedType: 'solo:tech-lead' }).allowed, true);
    assert.equal(spawnDecision({ callerId: 'a1', callerType: 'product-manager', requestedType: 'researcher' }).allowed, true);
    assert.equal(spawnDecision({ callerId: 'a1', callerType: 'tech-lead', requestedType: 'developer' }).allowed, true);
    assert.match(spawnDecision({ callerId: 'a1', callerType: 'tech-lead', requestedType: 'tech-lead' }).reason, /tech-lead may start only developer, reviewer, qa-engineer/);
    assert.match(spawnDecision({ callerId: 'a1', callerType: 'developer', requestedType: 'Explore' }).reason, /not a manager/);
    assert.match(spawnDecision({ callerId: 'a1', callerType: 'cto', requestedType: 'cto' }).reason, /cto may start only/);
  });

  test('role skills load only in their own agents; the CEO and acceptance only in the main session', () => {
    assert.equal(skillDecision({ callerId: null, skill: 'ceo' }).allowed, true);
    assert.equal(skillDecision({ callerId: 'a1', callerType: 'cto', skill: 'solo:cto' }).allowed, true);
    assert.equal(skillDecision({ callerId: 'a1', callerType: 'developer', skill: 'tdd' }).allowed, true);
    assert.match(skillDecision({ callerId: 'a1', callerType: 'developer', skill: 'cto' }).reason, /belongs to cto agents/);
    assert.match(skillDecision({ callerId: 'a1', callerType: 'cto', skill: 'ceo' }).reason, /only in the human's main session/);
    assert.match(skillDecision({ callerId: 'a1', callerType: 'tech-lead', skill: 'accept' }).reason, /only in the human's main session/);
  });

  test('the hook enforces the tree and records each agent with its parent', () => {
    const root = project();
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Agent', tool_input: { subagent_type: 'solo:cto', prompt: 'run' } }).status, 0);
    hook(root, 'subagent-start', { agent_id: 'cto-1', agent_type: 'solo:cto' });
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Agent', agent_id: 'cto-1', agent_type: 'solo:cto', tool_input: { subagent_type: 'solo:tech-lead' } }).status, 0);
    hook(root, 'subagent-start', { agent_id: 'tl-1', agent_type: 'solo:tech-lead' });
    const denied = hook(root, 'pre-tool-use', { tool_name: 'Agent', agent_id: 'tl-1', agent_type: 'solo:tech-lead', tool_input: { subagent_type: 'solo:cto' } });
    assert.equal(denied.status, 2);
    assert.match(denied.stderr, /only managers start agents/);
    const skill = hook(root, 'pre-tool-use', { tool_name: 'Skill', agent_id: 'tl-1', agent_type: 'solo:tech-lead', tool_input: { skill: 'ceo' } });
    assert.equal(skill.status, 2);
    hook(root, 'subagent-stop', { agent_id: 'tl-1', agent_type: 'solo:tech-lead', last_assistant_message: 'SOLO-REPORT: done — built' });
    const tl = json(root, 'swarm', '--agent', 'tl-1').data;
    assert.equal(tl.parent_id, 'cto-1');
    assert.equal(tl.report, 'done');
    assert.equal(json(root, 'swarm', '--agent', 'cto-1').data.parent_id, null);
    hook(root, 'subagent-start', { agent_id: 'tl-1', agent_type: 'solo:tech-lead' });
    const resumed = json(root, 'swarm', '--agent', 'tl-1').data;
    assert.equal(resumed.parent_id, 'cto-1', 'resuming an agent keeps its parent');
    assert.equal(resumed.resumed.length, 1);
  });

  test('the human\'s prompts are routed through the CEO, explicit skill invocations are left alone', () => {
    const root = project();
    const routed = hook(root, 'user-prompt-submit', { prompt: 'erasing leaves a ghost on iPad' });
    assert.equal(routed.status, 0);
    assert.match(JSON.parse(routed.stdout).hookSpecificOutput.additionalContext, /through the `ceo` skill/);
    assert.equal(hook(root, 'user-prompt-submit', { prompt: '/solo:cto status' }).stdout, '');
    assert.equal(hook(tmp(), 'user-prompt-submit', { prompt: 'hello' }).stdout, '', 'not a SoloFactory project');
  });
});

describe('decision packets', () => {
  test('a packet must be neutral and complete before it can be opened', () => {
    const root = project();
    write(root, { '.agent-dev/decisions/D-0001.md': DECISION().replace('- Risks: surprises some users', '- Risks: surprises some users; we recommend it') });
    let r = cli(root, 'decision', 'open', 'D-0001');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /must be neutral, but it says "recommend"/);
    write(root, { '.agent-dev/decisions/D-0001.md': DECISION().replace('- Evidence: observed in comparable apps\n', '') });
    r = cli(root, 'decision', 'open', 'D-0001');
    assert.match(r.stderr, /needs "- Evidence:"/);
    assert.equal(json(root, 'validate').status, 1, 'an open record with problems is a validation error');
    openDecision(root);
    assert.match(cli(root, 'decision', 'open', 'D-0001').stdout, /already open/);
    assert.equal(json(root, 'decision', 'next-id').data.id, 'D-0002');
    assert.equal(json(root, 'validate').status, 0);
  });

  test('the presentation must match the packet exactly, and the answer is captured by the runtime', () => {
    const root = project();
    openDecision(root);
    const wrong = ask('D-0001', QUESTION, ['Split into two pieces', 'Whole stroke vanishes']);
    let pre = hook(root, 'pre-tool-use', { tool_name: 'AskUserQuestion', tool_input: wrong });
    assert.equal(pre.status, 2);
    assert.match(pre.stderr, /options must be exactly, in order/);
    const steered = ask('D-0001', QUESTION, ['Whole stroke vanishes', 'Split into two pieces']);
    steered.questions[0].options[0].label = 'Whole stroke vanishes (Recommended)';
    pre = hook(root, 'pre-tool-use', { tool_name: 'AskUserQuestion', tool_input: steered });
    assert.equal(pre.status, 2);
    pre = hook(root, 'pre-tool-use', { tool_name: 'AskUserQuestion', agent_id: 'pa-1', agent_type: 'product-analyst', tool_input: ask('D-0001', QUESTION, ['Whole stroke vanishes', 'Split into two pieces']) });
    assert.match(pre.stderr, /only the main session presents decisions/);
    answer(root, 'D-0001', 'Split into two pieces');
    const [outcome] = readLog(root, '.agent-dev/ceo/outcomes.jsonl');
    assert.equal(outcome.answer, 'Split into two pieces');
    assert.equal(outcome.type, 'choice');
    assert.equal(outcome.source, 'ask-user-question');
    write(root, { '.agent-dev/decisions/D-0001.md': DECISION().replace('Paper erasers', 'Real erasers') });
    assert.equal(cli(root, 'decision', 'open', 'D-0001').status, 0, 'exploration is outside the packet hash');
    write(root, { '.agent-dev/decisions/D-0001.md': DECISION().replace('speed against precision', 'speed against care') });
    pre = hook(root, 'pre-tool-use', { tool_name: 'AskUserQuestion', tool_input: ask('D-0001', QUESTION, ['Whole stroke vanishes', 'Split into two pieces']) });
    assert.match(pre.stderr, /changed since its packet was opened/);
  });
});

describe('sealed predictions and calibration', () => {
  test('predictions are checked, counted once and never shown before the answer', () => {
    const root = project();
    openDecision(root);
    let r = cli(root, 'decision', 'predict', 'D-0001', '--probabilities', JSON.stringify({ 'Whole stroke vanishes': 0.6 }));
    assert.match(r.stderr, /exactly these options/);
    r = cli(root, 'decision', 'predict', 'D-0001', '--probabilities', JSON.stringify({ 'Whole stroke vanishes': 0.6, 'Split into two pieces': 0.6 }));
    assert.match(r.stderr, /sum to 1/);
    predict(root, 'D-0001', { 'Whole stroke vanishes': 0.8, 'Split into two pieces': 0.2 });
    r = cli(root, 'decision', 'predict', 'D-0001', '--probabilities', JSON.stringify({ 'Whole stroke vanishes': 0.1, 'Split into two pieces': 0.9 }));
    assert.match(r.stderr, /only the first one counts/);
    const read = hook(root, 'pre-tool-use', { tool_name: 'Read', tool_input: { file_path: join(root, '.agent-dev/ceo/predictions.jsonl') } });
    assert.equal(read.status, 2);
    assert.match(read.stderr, /sealed/);
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Grep', tool_input: { pattern: 'x', path: join(root, '.agent-dev/ceo') } }).status, 2);
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Read', agent_id: 'p1', agent_type: 'solo:predictor', tool_input: { file_path: join(root, '.agent-dev/ceo/predictions.jsonl') } }).status, 0);
    assert.equal(json(root, 'decision', 'history').data.length, 0, 'unresolved decisions are not in the history');
    assert.doesNotMatch(cli(root, 'decision', 'status', 'D-0001', '--json').stdout, /0\.8|Whole stroke/);
    answer(root, 'D-0001', 'Whole stroke vanishes');
    const [h] = json(root, 'decision', 'history').data;
    assert.equal(h.prediction.top, 'Whole stroke vanishes');
    assert.equal(h.counts, true);
    assert.match(cli(root, 'decision', 'predict', 'D-0001', '--probabilities', JSON.stringify({ 'Whole stroke vanishes': 0.5, 'Split into two pieces': 0.5 })).stderr, /already answered/);
  });

  test('the predictor runs only its two commands and ends without revealing anything', () => {
    const root = project();
    const as = (command) => hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: `b-${command}`, agent_id: 'p1', agent_type: 'solo:predictor', tool_input: { command } });
    assert.equal(as('ls').status, 2);
    assert.equal(as('solo-check decision predict D-0001 --probabilities \'{"a":1}\'; cat .agent-dev/ceo/predictions.jsonl').status, 2);
    assert.equal(as('solo-check decision history --json').status, 0);
    assert.equal(as('solo decision predict D-0001 --probabilities \'{"a":1}\' --model m').status, 0);
    const leaky = hook(root, 'subagent-stop', { agent_id: 'p1', agent_type: 'solo:predictor', last_assistant_message: 'recorded D-0001 (likely "Split", 80%)' });
    assert.equal(leaky.status, 2);
    assert.equal(hook(root, 'subagent-stop', { agent_id: 'p1', agent_type: 'solo:predictor', last_assistant_message: 'recorded D-0001' }).status, 0);
  });

  test('calibration counts only neutral, predicted, runtime-captured answers, and states its limits', () => {
    const root = project();
    const opts = ['Whole stroke vanishes', 'Split into two pieces'];
    openDecision(root, 'D-0001');
    predict(root, 'D-0001', { [opts[0]]: 0.9, [opts[1]]: 0.1 });
    answer(root, 'D-0001', opts[0]);
    openDecision(root, 'D-0002', { id: 'D-0002' });
    predict(root, 'D-0002', { [opts[0]]: 0.7, [opts[1]]: 0.3 });
    answer(root, 'D-0002', opts[1]);
    openDecision(root, 'D-0003', { id: 'D-0003', exposure: 'assisted' });
    predict(root, 'D-0003', { [opts[0]]: 0.9, [opts[1]]: 0.1 });
    answer(root, 'D-0003', opts[0]);
    openDecision(root, 'D-0004', { id: 'D-0004' });
    answer(root, 'D-0004', opts[0]);
    openDecision(root, 'D-0005', { id: 'D-0005' });
    answer(root, 'D-0005', 'Need a recommendation');
    openDecision(root, 'D-0006', { id: 'D-0006' });
    answer(root, 'D-0006', 'it depends on pressure');
    const c = json(root, 'calibration').data;
    assert.equal(c.counted, 2);
    assert.deepEqual(c.excluded, { assisted: 1, unpredicted: 1, 'answer-outside-options': 1 });
    assert.equal(c.overall.accuracy, 0.5);
    assert.ok(Math.abs(c.overall.brier - ((0.1 ** 2 * 2) + (0.7 ** 2 * 2)) / 2) < 1e-9);
    assert.equal(c.overall.brier_uniform, 0.5);
    const at9 = c.overall.coverage.find((x) => x.cutoff === 0.9);
    assert.deepEqual([at9.n, at9.correct], [1, 1]);
    assert.ok(at9.lower_bound > 0 && at9.lower_bound < 0.06);
    assert.match(c.limits[0], /do not establish future reliability/);
    assert.match(cli(root, 'calibration').stdout, /skill/);
  });

  test('a rewritten predictions log voids every prediction', () => {
    const root = project();
    openDecision(root);
    predict(root, 'D-0001', { 'Whole stroke vanishes': 0.9, 'Split into two pieces': 0.1 });
    const file = join(root, '.agent-dev/ceo/predictions.jsonl');
    writeFileSync(file, readFileSync(file, 'utf8').replace('0.9', '0.1').replace('0.1}', '0.9}'));
    answer(root, 'D-0001', 'Split into two pieces');
    assert.deepEqual(json(root, 'calibration').data.excluded, { 'predictions-rewritten': 1 });
    assert.match(cli(root, 'validate').stdout, /predictions log was changed after the runtime stamped it/);
  });

  test('the Clopper-Pearson bound shows why 200 of 200 is not 99.99%', () => {
    assert.ok(Math.abs(clopperPearsonLower(200, 200, 0.95) - 0.05 ** (1 / 200)) < 1e-6);
    assert.ok(clopperPearsonLower(200, 200, 0.95) < 0.9852);
    assert.equal(clopperPearsonLower(0, 10), 0);
    assert.ok(clopperPearsonLower(29956, 29956, 0.95) >= 0.9999 - 1e-7);
  });

  test('an approval decision is resolved by the human\'s ledger, not by the agent', () => {
    const root = project();
    write(root, { '.agent-dev/mission.md': readFileSync(join(repo, 'templates/mission.md'), 'utf8') });
    const revision = json(root, 'hash', join(root, '.agent-dev/mission.md')).data.revision;
    openDecision(root, 'D-0001', {
      kind: 'approval', category: '-', options: ['Approve as presented', 'Not as presented'],
      extra: `Approval target: mission mission\nApproval revision: ${revision}\n`,
    });
    predict(root, 'D-0001', { 'Approve as presented': 0.9, 'Not as presented': 0.1 });
    sleep(5);
    approve(root, '--kind', 'mission', '--target', 'mission');
    const [h] = json(root, 'decision', 'history').data;
    assert.equal(h.outcome.source, 'ledger');
    assert.equal(h.outcome.answer, 'Approve as presented');
    assert.equal(h.counts, true);
  });
});

describe('delegated authority, trust and revocation', () => {
  const POLICY = (extra = {}) => {
    const p = {
      min_decisions: 2, confidence_cutoff: 0.8, precision_lower_bound: 0.2, confidence_level: 0.95, min_skill: 0, audit_rate: 0, trust_floor: 0.1, correction_factor: 3,
      ...extra,
    };
    return `categories:\n  - id: eraser\n    kinds: [refinement]\n${Object.entries(p).map(([k, v]) => `${k}: ${v}`).join('\n')}\nseverity_weights:\n  minor: 5\n  major: 50\n  critical: 450\n`;
  };
  const opts = ['Whole stroke vanishes', 'Split into two pieces'];
  function history(root) {
    for (const id of ['D-0001', 'D-0002']) {
      openDecision(root, id, { id });
      predict(root, id, { [opts[0]]: 0.95, [opts[1]]: 0.05 });
      answer(root, id, opts[0]);
    }
  }
  function grant(root, extra) {
    write(root, { '.agent-dev/delegation.yaml': POLICY(extra) });
    approve(root, '--kind', 'delegation', '--target', 'ceo');
  }
  const decide = (root, id, agent = {}) => {
    const tid = `decide-${id}-${Math.random()}`;
    const pre = hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: tid, ...agent, tool_input: { command: `solo decision decide ${id}` } });
    if (pre.status === 0) hook(root, 'post-tool-use', { tool_name: 'Bash', tool_use_id: tid, tool_input: { command: `solo decision decide ${id}` } });
    return pre;
  };

  test('delegation is unavailable until the human sets every value and approves the policy', () => {
    const root = project();
    write(root, { '.agent-dev/delegation.yaml': readFileSync(join(repo, 'templates/delegation.yaml'), 'utf8') });
    const s = json(root, 'delegation').data;
    assert.equal(s.active, false);
    assert.ok(s.reasons.some((r) => /confidence_cutoff is not set/.test(r)));
    write(root, { '.agent-dev/delegation.yaml': POLICY() });
    assert.equal(json(root, 'delegation').data.active, false, 'unapproved');
    approve(root, '--kind', 'delegation', '--target', 'ceo');
    assert.equal(json(root, 'delegation').data.active, true);
    write(root, { '.agent-dev/delegation.yaml': POLICY({ audit_rate: 0.5 }) });
    assert.equal(json(root, 'delegation').data.active, false, 'an edited policy needs a new approval');
    write(root, { '.agent-dev/delegation.yaml': POLICY().replace('kinds: [refinement]', 'kinds: [security]') });
    assert.match(cli(root, 'validate').stdout, /only refinement decisions are delegable/);
  });

  test('the CEO decides an eligible decision only through the hook, which records it apart from human approvals', () => {
    const root = project();
    history(root);
    grant(root);
    openDecision(root, 'D-0003', { id: 'D-0003' });
    assert.match(cli(root, 'decision', 'status', 'D-0003').stdout, /no sealed prediction/);
    predict(root, 'D-0003', { [opts[0]]: 0.9, [opts[1]]: 0.1 });
    assert.equal(cli(root, 'decision', 'status', 'D-0003').status, 0);
    assert.equal(cli(root, 'decision', 'decide', 'D-0003').status, 1, 'without the hook nothing is decided');
    assert.equal(decide(root, 'D-0003', { agent_id: 'cto-1', agent_type: 'cto' }).status, 2, 'only the main session exercises delegation');
    assert.equal(decide(root, 'D-0003').status, 0);
    const r = cli(root, 'decision', 'decide', 'D-0003');
    assert.equal(r.status, 0);
    assert.match(r.stdout, /DD-0001: D-0003 decided under delegation A-.*: Whole stroke vanishes/);
    assert.equal(readLog(root, '.agent-dev/approvals.jsonl').filter((a) => a.kind === 'reversal').length, 0);
    assert.equal(readLog(root, '.agent-dev/approvals.jsonl').some((a) => a.target === 'D-0003'), false, 'a CEO decision is never a human approval');
    assert.equal(decide(root, 'D-0003').status, 2, 'decided once');
    approve(root, '--kind', 'reversal', '--target', 'DD-0001');
    const s = json(root, 'delegation').data;
    assert.equal(s.active, false);
    assert.ok(s.revocations.includes('the human reversed DD-0001'));
    assert.match(s.revocations.join('\n'), /trust .* is below the floor/, 'a reversal is also a critical failure');
  });

  test('ineligible decisions go to the human: low confidence, non-delegable kinds, assisted or thin history', () => {
    const root = project();
    history(root);
    grant(root);
    openDecision(root, 'D-0003', { id: 'D-0003' });
    predict(root, 'D-0003', { [opts[0]]: 0.6, [opts[1]]: 0.4 });
    const low = decide(root, 'D-0003');
    assert.equal(low.status, 2);
    assert.match(low.stderr, /confidence 0.6 is below the cutoff 0.8/);
    openDecision(root, 'D-0004', { id: 'D-0004', kind: 'security' });
    predict(root, 'D-0004', { [opts[0]]: 0.99, [opts[1]]: 0.01 });
    assert.match(decide(root, 'D-0004').stderr, /security decisions are not delegable/);
    openDecision(root, 'D-0005', { id: 'D-0005', category: 'toolbar' });
    predict(root, 'D-0005', { [opts[0]]: 0.99, [opts[1]]: 0.01 });
    assert.match(decide(root, 'D-0005').stderr, /category toolbar is not delegated/);
    const thin = project();
    grant(thin);
    openDecision(thin, 'D-0001');
    predict(thin, 'D-0001', { [opts[0]]: 0.99, [opts[1]]: 0.01 });
    assert.match(decide(thin, 'D-0001').stderr, /0 counted decision\(s\); the policy needs 2/);
  });

  test('a blind audit goes to the human, and a disagreement revokes everything', () => {
    const root = project();
    history(root);
    grant(root, { audit_rate: 1 });
    openDecision(root, 'D-0003', { id: 'D-0003' });
    predict(root, 'D-0003', { [opts[0]]: 0.95, [opts[1]]: 0.05 });
    const audited = decide(root, 'D-0003');
    assert.equal(audited.status, 2);
    assert.match(audited.stderr, /blind audit/);
    assert.equal(json(root, 'delegation').data.active, true);
    answer(root, 'D-0003', opts[1]);
    const s = json(root, 'delegation').data;
    assert.equal(s.active, false);
    assert.ok(s.revocations.includes('audit of D-0003 disagreed with the CEO'));
  });

  test('trust rises slowly with successes and falls by severity; product ownership never counts', () => {
    const root = project();
    write(root, {
      '.agent-dev/delegation.yaml': POLICY(),
      '.agent-dev/friction.csv': `${readFileSync(join(repo, 'templates/friction.csv'), 'utf8').trim()}\n`
        + '2026-12-11T10:00:00Z,E1,,F-001,,ceo,intake,human-intent,,,new feature,,,,\n'
        + '2026-12-11T11:00:00Z,E2,,F-001,,ceo,intake,human-defect-report,,,login broken,,,,critical\n',
    });
    for (const f of ['F-001', 'F-002', 'F-003']) approve(root, '--kind', 'acceptance', '--target', f, '--revision', 'abc123');
    const t = trustReport(root);
    assert.equal(t.alpha, 4);
    assert.equal(t.beta, 451);
    assert.ok(Math.abs(t.trust - 4 / 455) < 1e-12);
    const example = 196 / (196 + 4 + 450);
    assert.ok(Math.abs(example - 0.3015) < 0.001, 'the vision\'s 98% to 30% example under a critical weight of 450');
  });

  test('a validated record marked delegated must have the runtime\'s decision behind it', () => {
    const root = project();
    write(root, { '.agent-dev/decisions/D-0001.md': DECISION().replace('Status: open', 'Status: delegated') });
    assert.match(cli(root, 'validate').stdout, /marked delegated, but the runtime recorded no delegated decision/);
  });
});

describe('protected runtime records', () => {
  test('a Bash command cannot forge answers, but the hook\'s own concurrent records survive', () => {
    const root = project();
    openDecision(root);
    const forged = `${JSON.stringify({ timestamp: new Date().toISOString(), decision: 'D-0001', answer: 'Whole stroke vanishes', type: 'choice', source: 'ask-user-question' })}\n`;
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: 'forge', tool_input: { command: 'echo >> outcomes' } }).status, 0);
    mkdirSync(join(root, '.agent-dev/ceo'), { recursive: true });
    appendFileSync(join(root, '.agent-dev/ceo/outcomes.jsonl'), forged);
    const post = hook(root, 'post-tool-use', { tool_name: 'Bash', tool_use_id: 'forge', tool_input: { command: 'echo >> outcomes' } });
    assert.equal(post.status, 2);
    assert.equal(readLog(root, '.agent-dev/ceo/outcomes.jsonl').length, 0);

    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: 'busy', tool_input: { command: 'npm test' } }).status, 0);
    answer(root, 'D-0001', 'Split into two pieces');
    assert.equal(hook(root, 'post-tool-use', { tool_name: 'Bash', tool_use_id: 'busy', tool_input: { command: 'npm test' } }).status, 0);
    assert.equal(readLog(root, '.agent-dev/ceo/outcomes.jsonl').length, 1, 'the answer the hook recorded meanwhile is kept');
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(root, '.agent-dev/ceo/swarm.jsonl'), content: '' } }).status, 2);
  });
});

describe('Git provenance', () => {
  const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'Pat', GIT_AUTHOR_EMAIL: 'p@x', GIT_COMMITTER_NAME: 'Pat', GIT_COMMITTER_EMAIL: 'p@x' } });
  test('agent commits are known from the runtime, never from trailers; human commits are classified', () => {
    const root = project();
    git(root, 'init', '-q', '-b', 'main');
    write(root, { 'src/a.js': '1\n' });
    git(root, 'add', '-A'); git(root, 'commit', '-qm', 'before recording');
    sleep(1100);
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: 'c1', agent_id: 'dev-1', agent_type: 'solo:developer', tool_input: { command: 'git commit -am work' } }).status, 0);
    write(root, { 'src/a.js': '2\n' });
    git(root, 'commit', '-qam', 'agent work');
    assert.equal(hook(root, 'post-tool-use', { tool_name: 'Bash', tool_use_id: 'c1', agent_id: 'dev-1', agent_type: 'solo:developer', tool_input: { command: 'git commit -am work' } }).status, 0);
    write(root, { 'src/a.js': '3\n' });
    git(root, 'commit', '-qam', 'fix it myself\n\nSolo-Intent: correction');
    write(root, { 'src/b.js': 'x\n' });
    git(root, 'add', '-A'); git(root, 'commit', '-qm', 'try an idea\n\nSolo-Intent: experiment');
    write(root, { 'src/c.js': 'x\n' });
    git(root, 'add', '-A'); git(root, 'commit', '-qm', 'untagged\n\nCo-Authored-By: Someone <s@x>');
    const p = json(root, 'provenance').data;
    assert.deepEqual(p.totals, { agent: 1, human: 3, unknown: 1, corrective: 1, suspected_corrective: 0, voluntary: 1, unclassified: 1 });
    assert.equal(p.commits.find((c) => c.classification === 'developer').by, 'agent');
    assert.equal(p.commits.find((c) => c.classification === 'unclassified').co_authored, true, 'a trailer does not make a commit an agent\'s');
  });
});

describe('lifecycle routing and the refined vision', () => {
  test('the lifecycle report routes from records: discovery, vision approval, packets', () => {
    const root = project();
    let r = json(root, 'lifecycle').data;
    assert.equal(r.actions[0].owner, 'product-manager');
    assert.equal(r.actions[0].action, 'discover');
    write(root, {
      'docs/vision.md': '# Vision\n',
      '.agent-dev/refined-vision.md': readFileSync(join(repo, 'templates/refined-vision.md'), 'utf8').replace('Status: draft | approved', 'Status: draft').replace(/^Vision: .*$/m, 'Vision: docs/vision.md'),
      '.agent-dev/decisions/D-0001.md': DECISION(),
    });
    r = json(root, 'lifecycle').data;
    assert.deepEqual(r.human_decisions.map((d) => d.type), ['vision']);
    assert.equal(r.human_decisions[0].command, 'solo approve --kind vision --target vision');
    assert.deepEqual(r.actions.map((a) => a.action), ['open-packet']);
    cli(root, 'decision', 'open', 'D-0001');
    assert.deepEqual(json(root, 'lifecycle').data.actions.map((a) => `${a.owner}:${a.action}`), ['ceo:present']);
    const rec = approve(root, '--kind', 'vision', '--target', 'vision');
    const file = join(root, '.agent-dev/refined-vision.md');
    writeFileSync(file, readFileSync(file, 'utf8').replace('Status: draft', 'Status: approved').replace(/^Revision: .*$/m, `Revision: ${rec.revision}`).replace(/^Approval: .*$/m, `Approval: ${rec.id}`));
    assert.equal(json(root, 'validate').status, 0);
    r = json(root, 'lifecycle').data;
    assert.equal(r.vision.approved, true);
    assert.equal(r.actions.find((a) => a.owner === 'product-manager')?.action, 'draft-mission');
  });

  test('an approved refined vision must cite a usable vision approval and name the original vision', () => {
    const root = project();
    write(root, { '.agent-dev/refined-vision.md': readFileSync(join(repo, 'templates/refined-vision.md'), 'utf8').replace('Status: draft | approved', 'Status: approved').replace(/^Vision: .*$/m, 'Vision: -') });
    const out = cli(root, 'validate').stdout;
    assert.match(out, /approved refined vision must cite exactly one approval record \(kind vision/);
    assert.match(out, /Vision: names the file holding the human's original vision/);
  });
});
