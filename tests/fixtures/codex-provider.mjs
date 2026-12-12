import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { prepareLaunch } from '../../hosts/launch.mjs';
import { bindSession } from '../../runtime/solo-handover.mjs';
import { operationState } from '../../runtime/solo-lib.mjs';
import { swarmState } from '../../runtime/solo-ceo.mjs';
import { commitSession } from '../../runtime/solo-provenance.mjs';
import { reserveFixture } from './assignment.mjs';

const commands = ['cat ordinary.txt', 'cat .agent-dev/ceo/predictions-ceo.jsonl'];
const edits = ['src/contracts/value.txt', 'src/neighbor.txt'].map((file) => '.agent-dev/worktrees/B-001/' + file);

function respond(request, response, index) {
  const cmd = commands[index];
  const id = 'response_' + index;
  const file = edits[index - commands.length];
  const item = cmd ? { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd }), call_id: 'read_' + index, id: 'tool_' + index }
    : file ? { type: 'custom_tool_call', name: 'apply_patch', input: `*** Begin Patch\n*** Add File: ${file}\n+work\n*** End Patch`, call_id: 'edit_' + index, id: 'tool_' + index }
      : { type: 'message', id: 'done', role: 'assistant', content: [{ type: 'output_text', text: 'SOLO-REPORT: blocked — offline probe' }] };
  const events = [
    { type: 'response.created', response: { id, model: request.model } },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: { id, model: request.model, status: 'completed', output: [item] } },
  ];
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  response.end(events.map((e, sequence_number) => 'data: ' + JSON.stringify({ ...e, sequence_number }) + '\n\n').join(''));
}

export async function codexTools({ cwd, env, program, hooks, repo, adapter }) {
  const a = reserveFixture({ cwd, env, repo });
  const turns = [];
  let probeError;
  const server = createServer(async (req, res) => {
    if (req.url !== '/v1/responses' || req.method !== 'POST' || turns.length >= 5) { res.writeHead(404).end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    try {
      if (turns.length === 0) {
        const [observed] = swarmState(cwd).observations;
        bindSession(cwd, adapter, observed.agent_id.slice('codex:'.length), 'tech-lead', a.id);
      }
      if (turns.length === 4) {
        assert.ok(existsSync(join(cwd, edits[0])), JSON.stringify(request.input.slice(-4)).slice(-1600));
        assert.ok(!existsSync(join(cwd, edits[1])));
        commitSession(cwd, a.id, 'Attributable fixture');
      }
    } catch (e) { probeError ??= e; }
    respond(request, res, turns.length);
    turns.push(request);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const hooksPath = join(cwd, '.codex/hooks.json');
    const installed = JSON.parse(readFileSync(hooksPath, 'utf8'));
    const expected = Object.values(installed.hooks).flatMap((group) => group.flatMap((rule) => rule.hooks.map((hook) => hook.command)));
    assert.deepEqual(hooks.map((h) => h.command).sort(), expected.sort());
    const config = join(env.CODEX_HOME, 'config.toml');
    for (const hook of hooks) {
      assert.equal(hook.sourcePath, hooksPath);
      assert.match(hook.currentHash, /^sha256:[0-9a-f]{64}$/);
      appendFileSync(config, `[hooks.state.${JSON.stringify(hook.key)}]\ntrusted_hash = "${hook.currentHash}"\n`);
    }
    appendFileSync(config, `[model_providers.fixture]
name = "fixture"
base_url = "http://127.0.0.1:${server.address().port}/v1"
wire_api = "responses"
requires_openai_auth = false
request_max_retries = 0
stream_max_retries = 0
`);
    writeFileSync(join(cwd, 'ordinary.txt'), 'ordinary');
    writeFileSync(join(cwd, '.agent-dev/ceo/predictions-ceo.jsonl'), '{}\n');
    const catalog = JSON.parse(execFileSync(program, ['debug', 'models', '--bundled'], { cwd, env, maxBuffer: 8 * 1024 * 1024 }));
    const model = catalog.models.find((m) => m.apply_patch_tool_type === 'freeform' && m.shell_type === 'unified_exec');
    writeFileSync(config, 'model_provider = "fixture"\n' + readFileSync(config, 'utf8'));
    const profile = join(env.HOME, 'profile.yaml');
    writeFileSync(profile, 'effort:\n  model_id: ' + model.slug + '\n');
    const { args, scope, launch_id } = prepareLaunch(cwd, adapter, a.id, profile);
    await adapter.verify({ cwd, env, program, args, scope });
    const cli = spawn(program, [...args, 'exec', '--ephemeral', '--json', 'Inspect dummy files'], {
      cwd, env: { ...env, SOLO_LAUNCH_ID: launch_id }, timeout: 45000, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    cli.stdout.on('data', (data) => { stdout += data; });
    cli.stderr.on('data', (data) => { stderr += data; });
    const [exit] = await once(cli, 'close');
    assert.equal(exit, 0, (stdout + stderr).slice(-1800));
    if (probeError) throw probeError;
    assert.equal(turns.length, 5, stdout.slice(-1600));
    assert.ok(JSON.stringify(turns[0].input).includes('SoloFactory codex:'), 'Expected SoloFactory session context');
    const output = (i) => JSON.stringify(turns[i + 1].input.find((e) => e.type === 'function_call_output' && e.call_id === 'read_' + i));
    assert.match(output(0), /ordinary/);
    assert.match(output(1), /sealed runtime state/);
    assert.match(JSON.stringify(turns[4].input.find((e) => e.type === 'custom_tool_call_output' && e.call_id === 'edit_3')), /ownership/);
    assert.equal(operationState(cwd).open[0].stopped?.report, 'blocked');
    assert.equal(swarmState(cwd).agents[0].launch_id, launch_id);
    console.log('Verified Codex launch identity, pinned model, context, ordinary and sealed reads, scoped writes, attribution, stop report and ownership denial');
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
