import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { clopperPearsonLower, skillDecision, spawnDecision, trustReport } from '../runtime/solo-ceo.mjs';
import { adapters } from '../hosts/index.mjs';
import { present } from '../hosts/terminal.mjs';
import { switchHost } from '../runtime/solo-handover.mjs';
import { validateResponse } from '../runtime/solo-predict.mjs';

process.env.GIT_CONFIG_GLOBAL = devNull;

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
const hookEnv = {};
const hook = (root, mode, payload) => spawnSync(process.execPath, [HOOK, mode], {
  input: JSON.stringify({ cwd: root, ...payload }), encoding: 'utf8', env: { ...process.env, ...hookEnv, CLAUDE_PROJECT_DIR: root, CLAUDE_PLUGIN_DATA: pluginData },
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

const OPTS = ['Whole stroke vanishes', 'Split into two pieces'];
const PROPOSAL = 'Erasing across the middle of a stroke can either remove the whole stroke or cut it where the eraser passed, leaving two pieces. '
  + 'Whole-stroke erasing is fast and forgiving for quick corrections, but it removes ink the learner did not touch. '
  + 'Splitting behaves like a paper eraser and keeps the rest of the working, but it leaves small fragments to tidy. '
  + 'Either way every erase can be undone. Which behaviour should the eraser have?';
const [WHOLE, SPLIT] = ['whole-stroke-vanishes', 'split-into-two-pieces'];
const DECISION = ({
  id = 'D-0001', kind = 'refinement', category = 'eraser', exposure = 'neutral', evaluation = 'judgment-generalization', extra = '', options = OPTS,
  evidence = 'Paper erasers remove only what they touch.', excerpts = 'none', rationale = '', feature = 'F-001', proposal = PROPOSAL,
} = {}) => `# Decision ${id}: eraser behaviour

Status: open
Kind: ${kind}
Category: ${category}
Exposure: ${exposure}
Exposure reason: ${exposure === 'assisted' ? 'the analyst proposed an option' : '-'}
Evaluation: ${evaluation}
Asked by: product-analyst
Feature: ${feature}
${extra}
## Exploration
Most apps remove whole strokes.

## Proposal
${proposal}

## Context
### Product
DeltaPad is a handwriting notebook for iPad.

### Constraints
Every erase can be undone.

### Evidence
${evidence}

### Uncertainties
Whether pen pressure should matter.

### Excerpts
${excerpts}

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
${rationale}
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

const FAKE_PREDICTOR = `import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const [, , responsesFile, captureDir, slot] = process.argv;
const body = readFileSync(0, 'utf8');
const envelope = JSON.parse(body);
const d = envelope.payload.decision;
mkdirSync(captureDir, { recursive: true });
writeFileSync(captureDir + '/' + slot + '-' + d.id + '-r' + d.revision + '.json', body);
writeFileSync(captureDir + '/' + slot + '-cwd.txt', process.cwd());
const all = JSON.parse(readFileSync(responsesFile, 'utf8'));
const r = all[slot + ' ' + d.id] ?? all[slot];
if (r === 'crash') { process.stderr.write('model server down'); process.exit(3); }
else if (r === 'hang') setTimeout(() => {}, 60000);
else process.stdout.write(typeof r === 'string' ? r : JSON.stringify(r));
`;
const fakeDir = tmp();
writeFileSync(join(fakeDir, 'fake-predictor.mjs'), FAKE_PREDICTOR);

/** Configure both shadow predictors as local commands answering from `responses` ("<slot>" or "<slot> <ID>" keys). */
function experiment(root, responses, { timeout = 10, slots = ['ceo', 'external'] } = {}) {
  const dir = join(root, '.test-predictors');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'responses.json'), JSON.stringify(responses));
  write(root, {
    '.agent-dev/predictors.yaml': slots.map((slot) => `${slot}:\n  transport: command\n  command: ['${process.execPath}', '${join(fakeDir, 'fake-predictor.mjs')}', '${join(dir, 'responses.json')}', '${join(dir, 'capture')}', '${slot}']\n  timeout_seconds: ${timeout}\n`).join(''),
  });
  return { capture: join(dir, 'capture'), respond: (more) => writeFileSync(join(dir, 'responses.json'), JSON.stringify({ ...responses, ...more })) };
}

const R = (selected, { p, confidence, model = 'clef', version = 'w1', kind = 'native', config, telemetry = { input_tokens: 900, output_tokens: 0, latency_ms: 40 } } = {}) => ({
  status: 'ok', selected, model: { id: model, version },
  ...(p ? { probabilities: p, probability_kind: kind } : {}), ...(confidence === undefined ? {} : { confidence, confidence_kind: kind }),
  ...(config ? { config } : {}), telemetry,
});
const llm = (selected, pSel, confidence, model = 'claude-test') => R(selected, {
  p: { [selected]: pSel, [selected === WHOLE ? SPLIT : WHOLE]: Math.round((1 - pSel) * 1000) / 1000 }, confidence, model, version: model, kind: 'self-reported',
  telemetry: { input_tokens: 2000, output_tokens: 60, latency_ms: 3000, cost_usd: 0.01 },
});

function predict(root, id, agent = {}, command = `solo decision predict ${id}`) {
  const tid = `p-${id}-${Math.random()}`;
  const pre = hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: tid, ...agent, tool_input: { command } });
  if (pre.status === 0) assert.equal(hook(root, 'post-tool-use', { tool_name: 'Bash', tool_use_id: tid, tool_input: { command } }).status, 0);
  return pre;
}

function answer(root, id, choice, options = OPTS) {
  sleep(5);
  const input = ask(id, QUESTION, options);
  const pre = hook(root, 'pre-tool-use', { tool_name: 'AskUserQuestion', tool_input: input });
  assert.equal(pre.status, 0, pre.stderr);
  const post = hook(root, 'post-tool-use', { tool_name: 'AskUserQuestion', tool_input: input, tool_response: { questions: input.questions, answers: { [QUESTION]: choice } } });
  assert.equal(post.status, 0, post.stderr);
}

/** Open, predict and answer one decision end to end. */
function decide(root, id, choice, opts = {}) {
  openDecision(root, id, { id, ...opts });
  assert.equal(predict(root, id).status, 0);
  answer(root, id, choice);
}

const payloadOf = (root, id, ...more) => JSON.parse(cli(root, 'decision', 'payload', id, '--json', ...more).stdout);
const ceoLog = (root) => readLog(root, '.agent-dev/ceo/predictions-ceo.jsonl');
const externalLog = (root) => readLog(root, '.agent-dev/ceo/predictions-external.jsonl');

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
    const explicit = hook(root, 'user-prompt-submit', { prompt: '/solo:cto status' }).stdout;
    assert.match(explicit, /claude-guide.md/);
    assert.doesNotMatch(explicit, /through the `ceo` skill/);
    assert.match(hook(tmp(), 'user-prompt-submit', { prompt: '/solo:setup' }).stdout, /claude-guide.md/);
    assert.equal(hook(root, 'user-prompt-submit', { prompt: '/other' }).stdout, '');
    assert.equal(hook(tmp(), 'user-prompt-submit', { prompt: 'hello' }).stdout, '', 'not a SoloFactory project');
  });
});

describe('decision packets', () => {
  test('a packet must be neutral, complete and carry its full context before it can be opened', () => {
    const root = project();
    const fails = (text, pattern) => {
      write(root, { '.agent-dev/decisions/D-0001.md': text });
      const r = cli(root, 'decision', 'open', 'D-0001');
      assert.equal(r.status, 1);
      assert.match(r.stderr, pattern);
    };
    fails(DECISION().replace('- Risks: surprises some users', '- Risks: surprises some users; we recommend it'), /must be neutral, but it says "recommend"/);
    fails(DECISION().replace(`${OPTS[0]} happens.\n`, ''), /option "Whole stroke vanishes" needs a one-line description/);
    fails(DECISION({ proposal: '' }), /needs a "## Proposal" section/);
    fails(DECISION({ proposal: 'Please read the drafts before you answer: `.agent-dev/refined-vision.md` and [C-1](.agent-dev/contracts/C-1.md).' }), /the Proposal has \d+ words besides file names and links/);
    fails(DECISION({ proposal: `${PROPOSAL} The best option is splitting.` }), /the Proposal must not favour an option \("best option"\)/);
    fails(DECISION().replace('Evaluation: judgment-generalization\n', ''), /Evaluation must be one of preference-recall, preference-application, judgment-generalization, insufficient-evidence/);
    fails(DECISION({ excerpts: '#### docs/eraser.md\nErasers split strokes in two.' }), /docs\/eraser.md does not exist/);
    write(root, { 'docs/eraser.md': '# Notes\nErasers   split\nstrokes in two.\n' });
    fails(DECISION({ excerpts: '#### docs/eraser.md\nErasers delete strokes.' }), /the quoted text is not in docs\/eraser.md; quote it exactly/);
    fails(DECISION({ excerpts: '#### docs/eraser.md' }), /has no text; quote what the decision depends on/);
    assert.equal(json(root, 'validate').status, 1, 'an open record with problems is a validation error');
    openDecision(root, 'D-0001', { excerpts: '#### docs/eraser.md\n```\nErasers split strokes in two.\n```' });
    assert.match(cli(root, 'decision', 'open', 'D-0001').stdout, /already open/);
    const bare = DECISION({ id: 'D-0002' }).replace(/## Context[\s\S]*?## Packet/, '## Packet').replace(/- (Evidence|Risks|Trade-offs|Consequences): .*\n/g, '');
    write(root, { '.agent-dev/decisions/D-0002.md': bare });
    assert.equal(cli(root, 'decision', 'open', 'D-0002').status, 0, 'no fixed option fields and no Context are required: the Proposal carries the substance');
    assert.equal(json(root, 'decision', 'next-id').data.id, 'D-0003');
    assert.equal(json(root, 'validate').status, 0);
  });

  test('the presentation must match the packet exactly, and the answer is captured by the runtime', () => {
    const root = project();
    openDecision(root);
    const wrong = ask('D-0001', QUESTION, [OPTS[1], OPTS[0]]);
    let pre = hook(root, 'pre-tool-use', { tool_name: 'AskUserQuestion', tool_input: wrong });
    assert.equal(pre.status, 2);
    assert.match(pre.stderr, /options must be exactly, in order/);
    const steered = ask('D-0001', QUESTION, OPTS);
    steered.questions[0].options[0].label = 'Whole stroke vanishes (Recommended)';
    pre = hook(root, 'pre-tool-use', { tool_name: 'AskUserQuestion', tool_input: steered });
    assert.equal(pre.status, 2);
    pre = hook(root, 'pre-tool-use', { tool_name: 'AskUserQuestion', agent_id: 'pa-1', agent_type: 'product-analyst', tool_input: ask('D-0001', QUESTION, OPTS) });
    assert.match(pre.stderr, /only the main session presents decisions/);
    answer(root, 'D-0001', OPTS[1]);
    const [outcome] = readLog(root, '.agent-dev/ceo/outcomes.jsonl');
    assert.equal(outcome.answer, OPTS[1]);
    assert.equal(outcome.type, 'choice');
    assert.equal(outcome.source, 'ask-user-question');
    write(root, { '.agent-dev/decisions/D-0001.md': DECISION().replace('Most apps', 'Many apps') });
    assert.equal(cli(root, 'decision', 'open', 'D-0001').status, 0, 'exploration is outside the packet hash');
    write(root, { '.agent-dev/decisions/D-0001.md': DECISION().replace('Whether pen pressure', 'Whether pen tilt') });
    pre = hook(root, 'pre-tool-use', { tool_name: 'AskUserQuestion', tool_input: ask('D-0001', QUESTION, OPTS) });
    assert.match(pre.stderr, /changed since its packet was opened/, 'the context is part of what was frozen');
  });
});

describe('human-facing proposals (regression: DeltaPad discovery approvals)', () => {
  const examples = [...readFileSync(join(repo, 'docs/ceo/examples/discovery-approvals.md'), 'utf8').matchAll(/```markdown\n([\s\S]*?)```/g)].map((m) => m[1]);
  const idOf = (text) => text.match(/^# Decision (D-\d{4})/)[1];

  test('every example proposal from the revised system opens through the real runtime, one document per decision', () => {
    const root = project();
    assert.equal(examples.length, 6, 'the vision, the mission and four separate contracts');
    for (const text of examples) {
      write(root, { [`.agent-dev/decisions/${idOf(text)}.md`]: text });
      const r = cli(root, 'decision', 'open', idOf(text));
      assert.equal(r.status, 0, `${idOf(text)}: ${r.stderr}`);
    }
    const targets = readLog(root, '.agent-dev/ceo/packets.jsonl').map((p) => `${p.approval.kind} ${p.approval.target}`);
    assert.deepEqual(targets, ['vision vision', 'mission mission', 'contract C-1', 'contract C-2', 'contract C-3', 'contract C-4']);
    const payload = payloadOf(root, 'D-0011');
    assert.match(payload.proposal, /"not verified" is what you see whenever the engine cannot decide/, 'predictors read the same substance as the human');
    assert.equal(json(root, 'validate').status, 0);
  });

  test('the old procedural requests are refused: no substance, hashes in what the human reads, four contracts fused into one', () => {
    const root = project();
    const [vision, , c1] = examples;
    const procedural = vision.replace(/## Proposal[\s\S]*?## Packet/, '## Proposal\nDiscovery is ready for your approval. Please read `.agent-dev/refined-vision.md` before you answer.\n\n## Packet')
      .replace('The six features and constraints above become the basis for the mission and backlog.', 'Approve the refined vision at revision sha256:cda36985fbcdf294 as written.');
    write(root, { '.agent-dev/decisions/D-0007.md': procedural });
    const r = cli(root, 'decision', 'open', 'D-0007');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /the Proposal has \d+ words besides file names and links/);
    assert.match(r.stderr, /"sha256:cda36985fbcdf294" belongs in the header/);
    const fused = c1.replace(/D-0010/g, 'D-0009').replace('Approval target: contract C-1', 'Approval target: contract C-1,C-2,C-3,C-4');
    write(root, { '.agent-dev/decisions/D-0009.md': fused });
    assert.match(cli(root, 'decision', 'open', 'D-0009').stderr, /one approval decision approves one target, so the human can approve, change or hold each on its own/);
    const pushy = c1.replace('It depends on nothing else.', 'Please approve it today. It depends on nothing else.');
    write(root, { '.agent-dev/decisions/D-0010.md': pushy });
    assert.match(cli(root, 'decision', 'open', 'D-0010').stderr, /may explain and argue for what it proposes, but not tell the human to approve it \("please approve"\)/i);
    assert.match(cli(root, 'validate').stdout, /D-0007\.md: .*Proposal has/, 'an unopened open record with these problems fails validation');
  });

  test('"Request changes" is the human\'s answer when the ledger approves a different revision', () => {
    const root = project();
    write(root, { '.agent-dev/contracts/C-1.md': '# Contract C-1\n' });
    const revision = json(root, 'hash', join(root, '.agent-dev/contracts/C-1.md')).data.revision;
    write(root, { '.agent-dev/decisions/D-0010.md': examples[2].replace(/^Approval revision: .*$/m, `Approval revision: ${revision}`) });
    assert.equal(cli(root, 'decision', 'open', 'D-0010').status, 0);
    sleep(5);
    write(root, { '.agent-dev/contracts/C-1.md': '# Contract C-1\nStrokes keep their samples.\n' });
    approve(root, '--kind', 'contract', '--target', 'C-1');
    assert.equal(json(root, 'decision', 'history').data[0].outcome.answer, 'Request changes');
  });
});

const keysDeep = (v, out = new Set()) => {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysDeep(x, out); }
  return out;
};

describe('the canonical decision payload', () => {
  test('the harness builds one self-contained, immutable payload: options with ids, context, verified excerpts, the refined vision and relevant history', () => {
    const root = project();
    write(root, { 'docs/eraser.md': 'Erasers split strokes in two.\n', '.agent-dev/refined-vision.md': '# Refined vision\nNotes feel like paper.\n' });
    experiment(root, { ceo: llm(WHOLE, 0.9, 0.8), external: R(WHOLE, { model: 'clef-secret-model' }) });
    decide(root, 'D-0001', OPTS[1], { rationale: 'Like paper: only what I touch disappears.' });
    decide(root, 'D-0002', OPTS[0], { category: 'toolbar', feature: 'F-002' });
    openDecision(root, 'D-0003', { id: 'D-0003', excerpts: '#### docs/eraser.md\nErasers split strokes in two.' });
    const text = cli(root, 'decision', 'payload', 'D-0003', '--json').stdout.trim();
    const p = JSON.parse(text);
    assert.equal(p.schema, 'solo-decision-payload/2');
    assert.equal(p.proposal, PROPOSAL, 'predictors read what the human reads');
    assert.deepEqual(p.decision, { id: 'D-0003', revision: 1, kind: 'refinement', category: 'eraser', feature: 'F-001' });
    assert.deepEqual(p.options.map((o) => o.id), [WHOLE, SPLIT]);
    assert.match(p.options[0].detail, /Trade-offs: speed against precision/);
    assert.match(p.context.text, /Every erase can be undone\./);
    assert.match(p.context.text, /Whether pen pressure should matter\./);
    assert.doesNotMatch(p.context.text, /Erasers split strokes in two/, 'an excerpt is carried once, with its provenance');
    assert.deepEqual(p.context.excerpts.map((e) => [e.source, e.verified, e.text]), [['docs/eraser.md', true, 'Erasers split strokes in two.']]);
    assert.match(p.context.refined_vision.text, /feel like paper/);
    assert.match(p.task.instruction, /Predict the human's choice, not the option you consider best/);
    assert.deepEqual(p.history.map((h) => [h.decision, h.answer.option_id, h.rationale]), [['D-0001', SPLIT, 'Like paper: only what I touch disappears.']],
      'only the same category or feature; never the unrelated toolbar decision');
    const keys = keysDeep(p);
    for (const k of ['predictions', 'probabilities', 'confidence', 'selected', 'model', 'cohort', 'evaluation', 'exposure', 'correct', 'telemetry']) {
      assert.ok(!keys.has(k), `the payload carries no ${k}: predictions and their evaluation stay out of the shared context`);
    }
    assert.doesNotMatch(text, /clef-secret-model|claude-test/);
    const packet = readLog(root, '.agent-dev/ceo/packets.jsonl').at(-1);
    const file = join(root, '.agent-dev/ceo/payloads', `${packet.payload_hash.replace('sha256:', '')}.json`);
    assert.equal(readFileSync(file, 'utf8'), text, 'content-addressed');
    assert.equal(packet.evaluation, 'judgment-generalization', 'the evaluation class is recorded beside the payload, not in it');

    decide(root, 'D-0004', OPTS[0]);
    assert.equal(cli(root, 'decision', 'payload', 'D-0003', '--json').stdout.trim(), text, 'a later answer never changes a frozen payload');
    write(root, { '.agent-dev/decisions/D-0003.md': DECISION({ id: 'D-0003', evidence: 'A user study found people expect paper behaviour.', excerpts: '#### docs/eraser.md\nErasers split strokes in two.' }) });
    assert.equal(cli(root, 'decision', 'open', 'D-0003').status, 0);
    const second = payloadOf(root, 'D-0003');
    assert.equal(second.decision.revision, 2);
    assert.deepEqual(second.history.map((h) => h.decision), ['D-0001', 'D-0004'], 'a new revision is a new shared payload');
    assert.equal(cli(root, 'decision', 'payload', 'D-0003', '--revision', '1', '--json').stdout.trim(), text);
    writeFileSync(file, text.replace('paper', 'Paper'));
    assert.match(cli(root, 'validate').stdout, /does not match its hash; payloads are immutable/);
  });

  test('the human\'s answer to this decision, or to any revision of it, never reaches its payload', () => {
    const root = project();
    experiment(root, { ceo: R(WHOLE), external: R(WHOLE) });
    openDecision(root, 'D-0001');
    assert.equal(predict(root, 'D-0001').status, 0);
    answer(root, 'D-0001', 'Only the touched part, and pressure sets the width');
    openDecision(root, 'D-0002', { id: 'D-0002', extra: 'Revises: D-0001\n' });
    assert.deepEqual(payloadOf(root, 'D-0002').history, [], 'the revised decision cannot see the free-text answer that prompted it');
    openDecision(root, 'D-0003', { id: 'D-0003' });
    const [h] = payloadOf(root, 'D-0003').history;
    assert.deepEqual(h.answer, { type: 'free-text', text: 'Only the touched part, and pressure sets the width' }, 'an unrelated decision may learn from it');
    const late = predict(root, 'D-0001');
    assert.equal(late.status, 2);
    assert.match(late.stderr, /already answered or decided; a prediction now would not be prospective/);
    const c = json(root, 'calibration').data;
    assert.deepEqual(c.excluded, { revised: 1 }, 'a new option from the human revises the decision instead of scoring either predictor');
  });
});

describe('independent shadow predictions', () => {
  test('both predictors receive byte-identical requests from an empty working directory, and the CLI reveals nothing', () => {
    const root = project();
    const { capture } = experiment(root, { ceo: llm(WHOLE, 0.9, 0.8), external: R(SPLIT, { p: { [WHOLE]: 0.3, [SPLIT]: 0.7 }, confidence: 0.6 }) });
    openDecision(root);
    const r = predict(root, 'D-0001');
    assert.equal(r.status, 0, r.stderr);
    const ceo = readFileSync(join(capture, 'ceo-D-0001-r1.json'), 'utf8');
    assert.equal(ceo, readFileSync(join(capture, 'external-D-0001-r1.json'), 'utf8'));
    const envelope = JSON.parse(ceo);
    assert.equal(envelope.protocol, 'solo-predict/1');
    assert.deepEqual(envelope.payload, payloadOf(root, 'D-0001'));
    const [c] = ceoLog(root); const [e] = externalLog(root);
    assert.equal(c.payload_hash, e.payload_hash);
    assert.equal(c.harness.request_sha256, e.harness.request_sha256);
    for (const slot of ['ceo', 'external']) {
      const cwd = readFileSync(join(capture, `${slot}-cwd.txt`), 'utf8');
      assert.ok(!cwd.includes(root) && !existsSync(cwd), 'each predictor runs in a fresh empty directory, never the project');
    }
    const shown = cli(root, 'decision', 'predict', 'D-0001');
    assert.equal(shown.status, 0);
    assert.equal(shown.stdout.trim(), 'ceo: recorded\nexternal: recorded');
    assert.doesNotMatch(cli(root, 'decision', 'predict', 'D-0001', '--json').stdout, /whole|split|0\.9|0\.7/i);
    assert.equal(predict(root, 'D-0001').status, 0);
    assert.equal(ceoLog(root).length, 1, 'a predictor that answered is not asked again');
  });

  test('the CEO model runs in a fresh, isolated invocation with no tools, settings, plugins, memory or history', { skip: process.platform === 'win32' && 'the stand-in claude is a script with a shebang line, which Windows cannot execute' }, () => {
    const root = project();
    const bin = tmp();
    const captureFile = join(bin, 'capture.json');
    writeFileSync(join(bin, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
if (process.argv[2] === '--version') { process.stdout.write('9.9.9 (Claude Code)\\n'); process.exit(0); }
const stdin = fs.readFileSync(0, 'utf8');
fs.writeFileSync(process.env.FAKE_CLAUDE_CAPTURE, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), stdin, files: fs.readdirSync(process.cwd()), env: Object.keys(process.env) }));
const schema = JSON.parse(process.argv[process.argv.indexOf('--json-schema') + 1]);
const ids = schema.properties.selected.enum;
process.stdout.write(JSON.stringify({ type: 'result', is_error: false, duration_ms: 1234, total_cost_usd: 0.02,
  usage: { input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 5, output_tokens: 70 },
  modelUsage: { 'claude-test-5': { canonicalModel: 'claude-test-5' } },
  structured_output: { selected: ids[1], probabilities: { [ids[0]]: 0.095, [ids[1]]: 0.905 }, confidence: 0.873 } }));
`);
    chmodSync(join(bin, 'claude'), 0o755);
    const { capture } = experiment(root, { external: R(SPLIT) }, { slots: ['external'] });
    write(root, { '.agent-dev/predictors.yaml': `ceo:\n  transport: claude\n  model: opus\n  timeout_seconds: 30\n${readFileSync(join(root, '.agent-dev/predictors.yaml'), 'utf8')}` });
    openDecision(root);
    Object.assign(hookEnv, { PATH: `${bin}${delimiter}${process.env.PATH}`, FAKE_CLAUDE_CAPTURE: captureFile });
    let r;
    try { r = predict(root, 'D-0001'); } finally { for (const k of Object.keys(hookEnv)) delete hookEnv[k]; }
    assert.equal(r.status, 0, r.stderr);
    const seen = JSON.parse(readFileSync(captureFile, 'utf8'));
    const after = (flag) => seen.argv[seen.argv.indexOf(flag) + 1];
    assert.equal(after('--tools'), '', 'no tools: no file reads, no repository inspection, no memory retrieval');
    assert.equal(after('--setting-sources'), '');
    for (const flag of ['-p', '--safe-mode', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence']) assert.ok(seen.argv.includes(flag), flag);
    assert.equal(after('--model'), 'opus');
    assert.deepEqual(seen.files, [], 'it starts in an empty directory');
    assert.ok(!seen.env.includes('CLAUDE_PROJECT_DIR') && !seen.env.includes('CLAUDE_PLUGIN_DATA'), 'it is not pointed at the project');
    assert.equal(seen.stdin, readFileSync(join(capture, 'external-D-0001-r1.json'), 'utf8'), 'the same bytes the external model receives');
    const [c] = ceoLog(root);
    assert.equal(c.status, 'ok');
    assert.equal(c.selected, SPLIT);
    assert.equal(c.probabilities[SPLIT], 0.905);
    assert.equal(c.confidence, 0.873, 'confidence and the selected option\'s probability are kept apart');
    assert.equal(c.probability_kind, 'self-reported');
    assert.equal(c.confidence_kind, 'self-reported');
    assert.deepEqual(c.model, { id: 'claude-test-5', version: 'claude-test-5' });
    assert.deepEqual(c.telemetry, { input_tokens: 1015, output_tokens: 70, latency_ms: 1234, cost_usd: 0.02 });
    assert.equal(c.metadata.claude_code_version, '9.9.9 (Claude Code)');
    const stored = readFileSync(join(root, c.harness.input.stored), 'utf8');
    assert.equal(JSON.parse(stored).stdin, seen.stdin, 'the actual serialized model input is kept, addressed by its hash');
    assert.equal(json(root, 'validate').status, 0);
  });

  test('responses are checked against the payload, and nothing a predictor did not report is filled in', () => {
    const payload = { options: [{ id: WHOLE }, { id: SPLIT }] };
    const ok = (resp) => validateResponse(resp, payload, 'sha256:x');
    const bare = ok({ selected: SPLIT, model: { id: 'clef', version: 'w1' }, telemetry: { input_tokens: 812, output_tokens: 0 } });
    assert.equal(bare.status, 'ok', 'zero output tokens is a legitimate result for a non-autoregressive model');
    assert.deepEqual(Object.keys(bare.prediction).sort(), ['model', 'selected', 'telemetry'], 'no probabilities or confidence are invented');
    const both = ok(R(SPLIT, { p: { [WHOLE]: 0.095, [SPLIT]: 0.905 }, confidence: 0.873 }));
    assert.deepEqual([both.prediction.probabilities[SPLIT], both.prediction.confidence], [0.905, 0.873]);
    assert.equal(both.prediction.probability_kind, 'native');
    const invalid = [
      [{ ...R('erase-everything') }, /selected must be one of the option ids/],
      [R(SPLIT, { p: { [SPLIT]: 1 } }), /exactly one number per option id/],
      [R(SPLIT, { p: { [WHOLE]: 0.5, [SPLIT]: 0.7 } }), /sum to 1/],
      [{ ...R(SPLIT, { p: { [WHOLE]: 0.5, [SPLIT]: 0.5 } }), probability_kind: undefined }, /probability_kind/],
      [{ ...R(SPLIT), confidence: 0.9 }, /confidence_kind/],
      [{ ...R(SPLIT), payload_hash: 'sha256:other' }, /payload_hash does not match/],
      [{ selected: SPLIT }, /model names the model's id and version/],
      [R(SPLIT, { telemetry: { output_tokens: -1 } }), /output_tokens is a whole number/],
    ];
    for (const [resp, pattern] of invalid) {
      const r = ok(resp);
      assert.equal(r.status, 'invalid');
      assert.match(r.problems.join('; '), pattern);
    }
    assert.equal(ok({ status: 'incompatible', error: { message: 'payload exceeds 4096 tokens' } }).status, 'incompatible');
    assert.equal(ok({ status: 'error', error: { message: 'out of memory' } }).status, 'error');
  });

  test('a failing predictor is recorded and never blocks the human; it may be retried until the human answers', () => {
    const root = project();
    const { respond } = experiment(root, { ceo: llm(WHOLE, 0.8, 0.7), external: 'crash' });
    openDecision(root);
    assert.equal(predict(root, 'D-0001').status, 0);
    const [crashed] = externalLog(root);
    assert.equal(crashed.status, 'unavailable');
    assert.match(crashed.errors[0], /model server down/);
    assert.equal(ceoLog(root)[0].status, 'ok');
    assert.equal(cli(root, 'decision', 'predict', 'D-0001').stdout.trim(), 'ceo: recorded\nexternal: unavailable');
    respond({ external: R(SPLIT, { p: { [WHOLE]: 0.2, [SPLIT]: 0.8 } }) });
    assert.equal(predict(root, 'D-0001').status, 0);
    assert.deepEqual(externalLog(root).map((x) => x.status), ['unavailable', 'ok']);
    assert.equal(ceoLog(root).length, 1);
    answer(root, 'D-0001', OPTS[1]);
    const ext = json(root, 'calibration').data.predictors.external;
    assert.equal(ext.counted, 1, 'the first successful prediction before the answer counts');
    assert.deepEqual(ext.availability.attempts, { unavailable: 1, ok: 1 }, 'the failure stays on record');

    const slow = project();
    experiment(slow, { ceo: R(WHOLE), external: 'hang' }, { timeout: 1 });
    openDecision(slow);
    assert.equal(predict(slow, 'D-0001').status, 0);
    assert.equal(externalLog(slow)[0].status, 'timeout');
    answer(slow, 'D-0001', OPTS[0]);
    assert.deepEqual(json(slow, 'calibration').data.predictors.external.missing, { 'prediction-timeout': 1 });

    const broken = project();
    write(broken, { '.agent-dev/predictors.yaml': 'external:\n  transport: http\n  timeout_seconds: 5\n  headers:\n    Authorization: secret-token-value\n' });
    openDecision(broken);
    assert.equal(predict(broken, 'D-0001').status, 0);
    assert.match(externalLog(broken)[0].errors.join('; '), /configuration: an http predictor names its url/);
    const v = cli(broken, 'validate').stdout;
    assert.match(v, /predictors.yaml.*an http predictor names its url/);
    assert.match(v, /never to the value itself/);
  });

  test('predictions are recorded before the human sees the decision, only by the CEO, and are sealed until the answer', () => {
    const root = project();
    experiment(root, { ceo: llm(WHOLE, 0.9, 0.9), external: R(WHOLE) });
    openDecision(root);
    const early = hook(root, 'pre-tool-use', { tool_name: 'AskUserQuestion', tool_input: ask('D-0001', QUESTION, OPTS) });
    assert.equal(early.status, 2);
    assert.match(early.stderr, /ceo and external predictor\(s\) must record a prediction, or their failure, before the human sees the decision/);
    assert.match(cli(root, 'decision', 'predict', 'D-0001').stderr, /dispatched by the SoloFactory hook/);
    assert.match(predict(root, 'D-0001', { agent_id: 'pm-1', agent_type: 'solo:product-manager' }).stderr, /only the CEO, in the main session, dispatches predictions/);
    assert.match(predict(root, 'D-0001', {}, 'solo decision predict D-0001 && cat .agent-dev/ceo/predictions-ceo.jsonl').stderr, /as a command of its own/);
    assert.equal(ceoLog(root).length, 0);
    assert.equal(predict(root, 'D-0001').status, 0);
    for (const f of ['predictions-ceo.jsonl', 'predictions-external.jsonl']) {
      const read = hook(root, 'pre-tool-use', { tool_name: 'Read', tool_input: { file_path: join(root, '.agent-dev/ceo', f) } });
      assert.equal(read.status, 2);
      assert.match(read.stderr, /sealed/);
    }
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Grep', tool_input: { pattern: 'x', path: join(root, '.agent-dev/ceo') } }).status, 2);
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Read', tool_input: { file_path: join(root, '.agent-dev/ceo/payloads', readdirSync(join(root, '.agent-dev/ceo/payloads'))[0]) } }).status, 0,
      'the shared payload is not secret');
    assert.equal(json(root, 'decision', 'history').data.length, 0, 'unresolved decisions are not in the history');
    assert.doesNotMatch(cli(root, 'decision', 'status', 'D-0001', '--json').stdout, /0\.9|whole/i);
    answer(root, 'D-0001', OPTS[0]);
    const [h] = json(root, 'decision', 'history').data;
    assert.equal(h.predictions.ceo.selected, WHOLE);
    assert.equal(h.predictions.ceo.counts, true);
    assert.match(predict(root, 'D-0001').stderr, /already answered/);
  });

  test('an approval the human records in the terminal first leaves nothing to predict, and counts false approvals when predicted', () => {
    const root = project();
    write(root, { '.agent-dev/mission.md': readFileSync(join(repo, 'templates/mission.md'), 'utf8') });
    experiment(root, { ceo: R('approve-as-presented', { p: { 'approve-as-presented': 0.9, 'not-as-presented': 0.1 } }), external: R('not-as-presented') });
    const revision = json(root, 'hash', join(root, '.agent-dev/mission.md')).data.revision;
    const approval = { kind: 'approval', category: '-', options: ['Approve as presented', 'Not as presented'], extra: `Approval target: mission mission\nApproval revision: ${revision}\n` };
    openDecision(root, 'D-0001', approval);
    assert.equal(predict(root, 'D-0001').status, 0);
    sleep(5);
    appendFileSync(join(root, '.agent-dev/mission.md'), '\nOne more constraint.\n');
    approve(root, '--kind', 'mission', '--target', 'mission');
    const [h] = json(root, 'decision', 'history').data;
    assert.equal(h.outcome.source, 'ledger');
    assert.equal(h.outcome.answer, 'Not as presented');
    const c = json(root, 'calibration').data;
    assert.deepEqual(c.predictors.ceo.cohorts[0].approvals, { n: 1, false_approvals: 1, false_rejections: 0, false_approval_rate: 1, false_rejection_rate: null });
    assert.equal(c.predictors.external.cohorts[0].approvals.false_approvals, 0);

    openDecision(root, 'D-0002', { ...approval, id: 'D-0002', extra: `Approval target: mission mission\nApproval revision: ${json(root, 'hash', join(root, '.agent-dev/mission.md')).data.revision}\n` });
    sleep(5);
    approve(root, '--kind', 'mission', '--target', 'mission');
    assert.match(predict(root, 'D-0002').stderr, /already answered or decided/);
  });
});

describe('comparative evaluation', () => {
  test('each predictor is scored per cohort, both signals separately, and side by side on matched decisions', () => {
    const root = project();
    const ext = (selected, opts) => R(selected, opts);
    experiment(root, {
      'ceo D-0001': llm(WHOLE, 0.9, 0.8), 'external D-0001': ext(WHOLE, { p: { [WHOLE]: 0.7, [SPLIT]: 0.3 }, confidence: 0.6 }),
      'ceo D-0002': llm(WHOLE, 0.8, 0.7), 'external D-0002': ext(SPLIT, { p: { [WHOLE]: 0.4, [SPLIT]: 0.6 } }),
      'ceo D-0003': llm(SPLIT, 0.6, 0.9), 'external D-0003': ext(SPLIT),
      'ceo D-0004': llm(WHOLE, 0.9, 0.9), 'external D-0004': ext(WHOLE),
      'ceo D-0005': llm(WHOLE, 0.9, 0.9), 'external D-0005': ext(WHOLE),
      'ceo D-0006': llm(WHOLE, 0.9, 0.9), 'external D-0006': ext(WHOLE),
      'ceo D-0007': llm(WHOLE, 0.9, 0.9), 'external D-0007': 'crash',
      'ceo D-0008': llm(WHOLE, 0.7, 0.5, 'claude-test-2'), 'external D-0008': ext(WHOLE),
    });
    decide(root, 'D-0001', OPTS[0]);
    decide(root, 'D-0002', OPTS[1]);
    decide(root, 'D-0003', OPTS[1], { evaluation: 'preference-recall' });
    decide(root, 'D-0004', OPTS[0], { exposure: 'assisted' });
    decide(root, 'D-0005', 'Need a recommendation');
    decide(root, 'D-0006', 'Depends on pressure');
    decide(root, 'D-0007', OPTS[0]);
    decide(root, 'D-0008', OPTS[1]);
    const c = json(root, 'calibration').data;
    assert.equal(c.answered, 7, 'a request for a recommendation is not an answer');
    assert.equal(c.eligible, 5);
    assert.deepEqual(c.excluded, { assisted: 1, revised: 1 });

    const ceo = c.predictors.ceo;
    assert.equal(ceo.counted, 5);
    assert.equal(ceo.cohorts.length, 2, 'a new model version is a new cohort, never pooled');
    const [first, second] = ceo.cohorts;
    assert.deepEqual([first.model.id, first.n, first.accuracy], ['claude-test', 4, 0.75]);
    assert.deepEqual([second.model.id, second.n, second.accuracy], ['claude-test-2', 1, 0]);
    assert.equal(first.calibration.p_selected.n, 4);
    assert.equal(first.calibration.confidence.n, 4);
    assert.notDeepEqual(first.calibration.p_selected.reliability, first.calibration.confidence.reliability, 'probability and confidence are calibrated separately');
    assert.deepEqual(Object.keys(first.by_evaluation), ['judgment-generalization', 'preference-recall']);
    assert.equal(first.by_evaluation['preference-recall'].n, 1);
    assert.equal(first.cost_latency.cost_usd.n, 4);

    const external = c.predictors.external;
    assert.equal(external.counted, 4);
    assert.deepEqual(external.missing, { 'prediction-unavailable': 1 }, 'a failed prediction is counted as missing, not dropped');
    assert.deepEqual([external.availability.payloads, external.availability.succeeded], [8, 7]);
    const [x] = external.cohorts;
    assert.deepEqual([x.n, x.accuracy, x.probabilistic, x.calibration.confidence.n], [4, 0.75, 2, 1]);
    assert.ok(Math.abs(x.brier - 0.25) < 1e-9, 'Brier score only over decisions with a full distribution');
    assert.equal(x.cost_latency.output_tokens.mean, 0);

    assert.equal(c.matched.length, 2);
    const [m] = c.matched;
    assert.deepEqual([m.n, m.agreement_rate], [3, 2 / 3]);
    assert.deepEqual(m.accuracy, { ceo: 2 / 3, external: 1 });
    assert.deepEqual(m.when_disagree, { n: 1, correct: { ceo: 0, external: 1 }, neither: 0 });
    assert.deepEqual(m.when_agree, { n: 2, accuracy: 1 });
    assert.match(c.limits.join('\n'), /cohorts are never pooled/);
    assert.match(c.limits.join('\n'), /grants no authority/);
    const text = cli(root, 'calibration').stdout;
    assert.match(text, /matched .* disagreements 1 \(ceo right 0, external right 1, neither 0\)/);
    assert.match(text, /reported confidence: n 4/);
  });

  test('a rewritten predictions log voids its predictions', () => {
    const root = project();
    experiment(root, { ceo: llm(WHOLE, 0.9, 0.9), external: R(WHOLE) });
    openDecision(root);
    assert.equal(predict(root, 'D-0001').status, 0);
    const file = join(root, '.agent-dev/ceo/predictions-ceo.jsonl');
    writeFileSync(file, readFileSync(file, 'utf8').replace(`"selected":"${WHOLE}"`, `"selected":"${SPLIT}"`));
    answer(root, 'D-0001', OPTS[1]);
    const c = json(root, 'calibration').data;
    assert.deepEqual(c.predictors.ceo.missing, { 'predictions-rewritten': 1 });
    assert.equal(c.predictors.external.counted, 1, 'the other predictor\'s log is separate');
    assert.match(cli(root, 'validate').stdout, /predictions-ceo.jsonl.*changed after the runtime stamped it/);
  });

  test('the Clopper-Pearson bound shows why 200 of 200 is not 99.99%', () => {
    assert.ok(Math.abs(clopperPearsonLower(200, 200, 0.95) - 0.05 ** (1 / 200)) < 1e-6);
    assert.ok(clopperPearsonLower(200, 200, 0.95) < 0.9852);
    assert.equal(clopperPearsonLower(0, 10), 0);
    assert.ok(clopperPearsonLower(29956, 29956, 0.95) >= 0.9999 - 1e-7);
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
  function history(root) {
    const ex = experiment(root, { ceo: llm(WHOLE, 0.95, 0.9), external: R(SPLIT) });
    for (const id of ['D-0001', 'D-0002']) decide(root, id, OPTS[0]);
    return ex;
  }
  function grant(root, extra) {
    write(root, { '.agent-dev/delegation.yaml': POLICY(extra) });
    approve(root, '--kind', 'delegation', '--target', 'ceo');
  }
  const exercise = (root, id, agent = {}) => {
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
    assert.match(cli(root, 'decision', 'status', 'D-0003').stdout, /no successful CEO prediction/);
    assert.equal(predict(root, 'D-0003').status, 0);
    assert.equal(cli(root, 'decision', 'status', 'D-0003').status, 0);
    assert.equal(cli(root, 'decision', 'decide', 'D-0003').status, 1, 'without the hook nothing is decided');
    assert.equal(exercise(root, 'D-0003', { agent_id: 'cto-1', agent_type: 'cto' }).status, 2, 'only the main session exercises delegation');
    assert.equal(exercise(root, 'D-0003').status, 0);
    const r = cli(root, 'decision', 'decide', 'D-0003');
    assert.equal(r.status, 0);
    assert.match(r.stdout, /DD-0001: D-0003 decided under delegation A-.*: Whole stroke vanishes/, 'the CEO predictor\'s choice, never the external model\'s');
    assert.equal(readLog(root, '.agent-dev/approvals.jsonl').some((a) => a.target === 'D-0003'), false, 'a CEO decision is never a human approval');
    assert.equal(exercise(root, 'D-0003').status, 2, 'decided once');
    approve(root, '--kind', 'reversal', '--target', 'DD-0001');
    const s = json(root, 'delegation').data;
    assert.equal(s.active, false);
    assert.ok(s.revocations.includes('the human reversed DD-0001'));
    assert.match(s.revocations.join('\n'), /trust .* is below the floor/, 'a reversal is also a critical failure');
  });

  test('ineligible decisions go to the human: low confidence, no distribution, a new cohort, non-delegable kinds or thin history', () => {
    const root = project();
    const { respond } = history(root);
    grant(root);
    respond({
      'ceo D-0003': llm(WHOLE, 0.6, 0.99), 'ceo D-0004': llm(WHOLE, 0.99, 0.99), 'ceo D-0005': llm(WHOLE, 0.99, 0.99),
      'ceo D-0006': R(WHOLE, { confidence: 0.99, kind: 'self-reported' }), 'ceo D-0007': llm(WHOLE, 0.99, 0.99, 'claude-next'),
    });
    const refused = (id, opts, pattern) => {
      openDecision(root, id, { id, ...opts });
      assert.equal(predict(root, id).status, 0);
      const r = exercise(root, id);
      assert.equal(r.status, 2);
      assert.match(r.stderr, pattern);
    };
    refused('D-0003', {}, /confidence 0.6 is below the cutoff 0.8/);
    refused('D-0004', { kind: 'security' }, /security decisions are not delegable/);
    refused('D-0005', { category: 'toolbar' }, /category toolbar is not delegated/);
    refused('D-0006', {}, /no probability distribution/);
    refused('D-0007', {}, /0 counted decision\(s\) in the CEO predictor's current cohort/);
    const thin = project();
    experiment(thin, { ceo: llm(WHOLE, 0.99, 0.99) }, { slots: ['ceo'] });
    grant(thin);
    openDecision(thin, 'D-0001');
    assert.equal(predict(thin, 'D-0001').status, 0);
    assert.match(exercise(thin, 'D-0001').stderr, /0 counted decision\(s\)/);
  });

  test('a blind audit goes to the human, and a disagreement revokes everything', () => {
    const root = project();
    history(root);
    grant(root, { audit_rate: 1 });
    openDecision(root, 'D-0003', { id: 'D-0003' });
    assert.equal(predict(root, 'D-0003').status, 0);
    const audited = exercise(root, 'D-0003');
    assert.equal(audited.status, 2);
    assert.match(audited.stderr, /blind audit/);
    assert.equal(json(root, 'delegation').data.active, true);
    answer(root, 'D-0003', OPTS[1]);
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
  test('a Bash command cannot forge answers or predictions, but the hook\'s own concurrent records survive', () => {
    const root = project();
    experiment(root, { ceo: llm(WHOLE, 0.9, 0.9), external: R(WHOLE) });
    openDecision(root);
    const forged = `${JSON.stringify({ timestamp: new Date().toISOString(), decision: 'D-0001', answer: OPTS[0], type: 'choice', source: 'ask-user-question' })}\n`;
    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: 'forge', tool_input: { command: 'echo >> outcomes' } }).status, 0);
    mkdirSync(join(root, '.agent-dev/ceo'), { recursive: true });
    appendFileSync(join(root, '.agent-dev/ceo/outcomes.jsonl'), forged);
    appendFileSync(join(root, '.agent-dev/ceo/predictions-external.jsonl'), `${JSON.stringify({ decision: 'D-0001', status: 'ok', selected: SPLIT })}\n`);
    const post = hook(root, 'post-tool-use', { tool_name: 'Bash', tool_use_id: 'forge', tool_input: { command: 'echo >> outcomes' } });
    assert.equal(post.status, 2);
    assert.equal(readLog(root, '.agent-dev/ceo/outcomes.jsonl').length, 0);
    assert.equal(externalLog(root).length, 0, 'only the hook writes predictions');

    assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Bash', tool_use_id: 'busy', tool_input: { command: 'npm test' } }).status, 0);
    assert.equal(predict(root, 'D-0001').status, 0);
    answer(root, 'D-0001', OPTS[1]);
    assert.equal(hook(root, 'post-tool-use', { tool_name: 'Bash', tool_use_id: 'busy', tool_input: { command: 'npm test' } }).status, 0);
    assert.equal(readLog(root, '.agent-dev/ceo/outcomes.jsonl').length, 1, 'the answer the hook recorded meanwhile is kept');
    assert.equal(ceoLog(root).length, 1, 'the predictions the hook recorded meanwhile are kept');
    for (const f of ['swarm.jsonl', 'predictions-ceo.jsonl']) {
      assert.equal(hook(root, 'pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(root, '.agent-dev/ceo', f), content: '' } }).status, 2);
    }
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

  test('a request for a recommendation keeps the decision in the lifecycle until the human answers, then the asker records the outcome', () => {
    const root = project();
    experiment(root, { ceo: R(WHOLE), external: R(WHOLE) });
    decide(root, 'D-0001', 'Need a recommendation');
    const pending = json(root, 'lifecycle').data.actions.find((a) => a.decision === 'D-0001');
    assert.equal(pending.action, 'present');
    assert.match(pending.message, /asked for a recommendation on D-0001: have product-analyst add it to Exploration, then present D-0001 again/);
    answer(root, 'D-0001', OPTS[1]);
    const answered = json(root, 'lifecycle').data.actions.find((a) => a.decision === 'D-0001');
    assert.deepEqual([answered.owner, answered.action], ['product-analyst', 'record-outcome']);
    assert.match(cli(root, 'validate').stdout, /D-0001 is answered, but its Status is still open; set Status: decided/);
    write(root, { '.agent-dev/decisions/D-0001.md': DECISION().replace('Status: open', 'Status: decided') });
    assert.equal(json(root, 'lifecycle').data.actions.some((a) => a.decision === 'D-0001'), false);
    assert.doesNotMatch(cli(root, 'validate').stdout, /still open/);
    assert.doesNotMatch(JSON.stringify(json(root, 'lifecycle').data), /\/product-manager/, 'the CEO routes; the human never types a role command');
  });

  test('an approved refined vision must cite a usable vision approval and name the original vision', () => {
    const root = project();
    write(root, { '.agent-dev/refined-vision.md': readFileSync(join(repo, 'templates/refined-vision.md'), 'utf8').replace('Status: draft | approved', 'Status: approved').replace(/^Vision: .*$/m, 'Vision: -') });
    const out = cli(root, 'validate').stdout;
    assert.match(out, /approved refined vision must cite exactly one approval record \(kind vision/);
    assert.match(out, /Vision: names the file holding the human's original vision/);
  });
});

describe('portable decision terminal', () => {
  test('skills-only sessions can confirm an open packet without host selection or delegated authority', async () => {
    const root = project();
    assert.equal(cli(root, 'swarm', 'start', 'codex:main', 'ceo').status, 0);
    openDecision(root);
    assert.match(cli(root, 'decision', 'open', 'D-0001').stdout, /solo host present D-0001/);
    const piped = spawnSync(process.execPath, [join(repo, 'bin/solo.mjs'), 'host', 'present', 'D-0001'], { cwd: root, input: '1\n', encoding: 'utf8' });
    assert.match(piped.stderr, /interactive terminal/);
    const answer = await present(root, null, 'D-0001', () => '1');
    assert.equal(answer.source, 'human-terminal');
    assert.equal(answer.host, null);
    assert.equal(answer.answer, OPTS[0]);
    assert.equal(existsSync(join(root, '.agent-dev/host.local.json')), false);
    assert.equal(existsSync(join(root, '.agent-dev/approvals.jsonl')), false);
    await assert.rejects(present(root, null, 'D-0001', () => '1'), /Already answered/);
    assert.equal(json(root, 'validate').status, 0);
  });

  test('an unselected presenter never runs predictors or overrides a selected host', async () => {
    const root = project();
    experiment(root, { ceo: R(WHOLE) });
    openDecision(root);
    await assert.rejects(present(root, null, 'D-0001', () => '1'), /require a selected host/);
    assert.equal(ceoLog(root).length, 0);
    switchHost(root, adapters[1]);
    await assert.rejects(present(root, null, 'D-0001', () => '1'), /Host changed/);
  });

  for (const adapter of adapters) test(`${adapter.id}: identical bytes, attributable answers and independent cohorts`, async () => {
    const root = project();
    switchHost(root, adapter);
    const { capture } = experiment(root, { ceo: { ...R(WHOLE), provider: 'local' }, external: { ...R(SPLIT), provider: 'other' } });
    openDecision(root);
    const answer = await present(root, adapter, 'D-0001', async (text) => {
      assert.ok(text.includes(PROPOSAL));
      assert.ok(text.includes(QUESTION));
      assert.ok(text.includes('3. Need a recommendation'));
      assert.doesNotMatch(text, /prediction|confidence|selected/);
      assert.equal(readLog(root, '.agent-dev/ceo/outcomes.jsonl').length, 0);
      assert.equal(readLog(root, '.agent-dev/ceo/prediction-stamps.jsonl').length, 2);
      assert.deepEqual(readFileSync(join(capture, 'ceo-D-0001-r1.json')), readFileSync(join(capture, 'external-D-0001-r1.json')));
      sleep(5);
      return '2';
    });
    assert.equal(answer.host, adapter.id);
    assert.equal(answer.answer, OPTS[1]);
    assert.ok(answer.by);
    assert.equal(answer.source, 'human-terminal');
    const prediction = ceoLog(root)[0];
    assert.equal(prediction.execution.host, adapter.id);
    assert.equal(prediction.execution.provider, 'local');
    assert.equal(prediction.execution.adapter, adapter.version);
    assert.equal(prediction.payload_hash, answer.payload_hash);
    assert.equal(json(root, 'calibration').data.predictors.ceo.counted, 1);
    await assert.rejects(present(root, adapter, 'D-0001', () => '1'), /Already answered/);
    assert.equal(existsSync(join(root, '.agent-dev/approvals.jsonl')), false);
    const next = adapters.find((x) => x !== adapter);
    switchHost(root, next);
    openDecision(root, 'D-0002');
    await present(root, next, 'D-0002', () => { sleep(5); return '1'; });
    assert.equal(json(root, 'calibration').data.predictors.ceo.cohorts.length, 2);
  });

  test('stale, invalid, piped and assisted answers cannot become unassisted votes', async () => {
    const root = project();
    const host = adapters[1];
    switchHost(root, host);
    openDecision(root);
    const piped = spawnSync(process.execPath, [join(repo, 'bin/solo.mjs'), 'host', 'present', 'D-0001'], { cwd: root, input: '1\n', encoding: 'utf8' });
    assert.match(piped.stderr, /interactive terminal/);
    await assert.rejects(present(root, host, 'D-0001', () => '9'), /No valid answer/);
    await assert.rejects(present(root, host, 'D-0001', () => {
      openDecision(root, 'D-0001', { evidence: 'changed evidence' });
      return '1';
    }), /stale presentation/);
    assert.equal(readLog(root, '.agent-dev/ceo/outcomes.jsonl').length, 0);
    assert.equal((await present(root, host, 'D-0001', () => '3')).type, 'recommendation-requested');
    await present(root, host, 'D-0001', () => '1');
    assert.equal(json(root, 'calibration').data.predictors.ceo.counted, 0);
    assert.equal(json(root, 'validate').status, 0);
  });

  test('a Claude post event cannot answer a packet replaced during presentation', () => {
    const root = project();
    openDecision(root);
    const input = { tool_name: 'AskUserQuestion', tool_use_id: 'q-123', tool_input: ask('D-0001', QUESTION, OPTS) };
    assert.equal(hook(root, 'pre-tool-use', input).status, 0);
    openDecision(root, 'D-0001', { evidence: 'New evidence.' });
    assert.equal(hook(root, 'post-tool-use', { ...input, tool_response: { answers: { [QUESTION]: OPTS[1] } } }).status, 2);
    assert.equal(readLog(root, '.agent-dev/ceo/outcomes.jsonl').length, 0);
  });

  test('a human cannot accidentally endorse a different revision or a changed exposure', async () => {
    const root = project();
    const adapter = adapters.find((a) => a.id === 'codex');
    switchHost(root, adapter);
    const mission = join(root, '.agent-dev/mission.md');
    writeFileSync(mission, readFileSync(join(repo, 'templates/mission.md')));
    const revision = json(root, 'hash', mission).data.revision;
    openDecision(root, 'D-0001', {
      kind: 'approval', category: '-', options: ['Approve as presented', 'Not as presented'],
      extra: `Approval target: mission mission\nApproval revision: ${revision}\n`,
    });
    const opened = spawnSync(process.execPath, [join(repo, 'bin/solo.mjs'), 'decision', 'open', 'D-0001'], { cwd: root, encoding: 'utf8' });
    assert.match(opened.stdout, /solo host present D-0001/);
    await assert.rejects(present(root, adapter, 'D-0001', () => {
      appendFileSync(mission, '\nChanged constraint.\n');
      return '1';
    }), /approval target changed/);
    openDecision(root, 'D-0002');
    await assert.rejects(present(root, adapter, 'D-0002', () => {
      write(root, { '.agent-dev/decisions/D-0002.md': DECISION({ id: 'D-0002', exposure: 'assisted' }) });
      return '1';
    }), /changed since/);
    assert.equal(readLog(root, '.agent-dev/ceo/outcomes.jsonl').length, 0);
    assert.equal(existsSync(join(root, '.agent-dev/approvals.jsonl')), false);
  });

  test('Claude rejects prefilled answers and mismatched or replayed native tool IDs', () => {
    const root = project();
    openDecision(root);
    const tool_input = ask('D-0001', QUESTION, OPTS);
    const answers = { [QUESTION]: OPTS[0] };
    const input = { tool_name: 'AskUserQuestion', session_id: 'formal', tool_use_id: 'q-101', tool_input };
    const filled = hook(root, 'pre-tool-use', { ...input, tool_input: { ...tool_input, answers } });
    assert.equal(filled.status, 2);
    assert.match(filled.stderr, /prefilled/);
    assert.equal(hook(root, 'pre-tool-use', input).status, 0);
    const post = (override = {}) => hook(root, 'post-tool-use', { ...input, ...override, tool_response: { answers } });
    assert.equal(post({ session_id: 'unrelated' }).status, 2);
    assert.equal(post({ tool_use_id: 'unrelated' }).status, 2);
    assert.equal(post().status, 0);
    assert.equal(post().status, 2);
    assert.equal(readLog(root, '.agent-dev/ceo/outcomes.jsonl').length, 1);
  });
});
