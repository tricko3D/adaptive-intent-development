import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { claudeArgs } from '../../hosts/claude.mjs';
import { requestEnvelope } from '../../runtime/solo-predict.mjs';

const answer = { selected: 'a', probabilities: { a: 0.6, b: 0.4 }, confidence: 0.6 };

function respond(request, response, block, index) {
  const end = block.type === 'tool_use' ? 'tool_use' : 'end_turn';
  const usage = { input_tokens: 10, output_tokens: 5 };
  const message = {
    id: 'msg_local' + index, type: 'message', role: 'assistant', model: request.model, content: [block],
    usage, stop_reason: end, stop_sequence: null,
  };
  if (!request.stream) { response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(message)); return; }
  const events = [
    { type: 'message_start', message: { ...message, content: [], stop_reason: null } },
    { type: 'content_block_start', index: 0, content_block: block.type === 'tool_use' ? { ...block, input: {} } : { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: block.type === 'tool_use'
      ? { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } : { type: 'text_delta', text: block.text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: end, stop_sequence: null }, usage },
    { type: 'message_stop' },
  ];
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  response.end(events.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join(''));
}

export async function claudeTools({ cwd, env, program, repo }) {
  const turns = [];
  const files = ['ordinary.txt', '.agent-dev/ceo/predictions-ceo.jsonl'];
  let index = 0, predicting = false;
  const server = createServer(async (req, res) => {
    if (req.url.startsWith('/v1/messages/count_tokens')) { res.writeHead(200).end('{"input_tokens":10}'); return; }
    if (!req.url.startsWith('/v1/messages') || req.method !== 'POST' || turns.length >= 12) { res.writeHead(404).end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const tools = request.tools?.map((t) => t.name) ?? [];
    const file = !predicting && tools.includes('Read') && files[index];
    const structured = predicting && tools.includes('StructuredOutput') && !turns.some((t) => t.predicting);
    turns.push({ predicting, tools, messages: JSON.stringify(request.messages), system: JSON.stringify(request.system) });
    const block = file ? { type: 'tool_use', name: 'Read', id: 'toolu_read_' + index++, input: { file_path: join(cwd, file) } }
      : structured ? { type: 'tool_use', name: 'StructuredOutput', id: 'toolu_answer', input: answer }
        : { type: 'text', text: predicting ? JSON.stringify(answer) : 'completed local probe' };
    respond(request, res, block, turns.length);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const run = async (args, dir, input) => {
    const cli = spawn(program, args, {
      cwd: dir, timeout: 45000, stdio: ['pipe', 'pipe', 'pipe'], env: {
        ...env, CLAUDE_CONFIG_DIR: join(env.HOME, '.claude'), ANTHROPIC_AUTH_TOKEN: 'fixture',
        ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + server.address().port, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      },
    });
    let stdout = '', stderr = '';
    cli.stdout.on('data', (data) => { stdout += data; });
    cli.stderr.on('data', (data) => { stderr += data; });
    cli.stdin.end(input);
    const [exit] = await once(cli, 'close');
    assert.equal(exit, 0, (stdout + stderr).slice(-1800));
    return JSON.parse(stdout);
  };
  try {
    writeFileSync(join(cwd, 'ordinary.txt'), 'ordinary fixture');
    writeFileSync(join(cwd, '.agent-dev/ceo/predictions-ceo.jsonl'), '{}\n');
    const model = 'claude-sonnet-4-6';
    await run(['-p', '--output-format', 'json', '--no-session-persistence', '--strict-mcp-config', '--plugin-dir', repo,
      '--model', model, '--tools', 'Read'], cwd, 'Inspect dummy files');
    assert.equal(index, 2, JSON.stringify(turns.map((t) => t.tools)));
    assert.ok(turns.some((t) => t.messages.includes('ordinary fixture')), 'Expected ordinary read');
    assert.ok(turns.some((t) => t.messages.includes('predictions are sealed')), 'Expected SoloFactory denial');
    console.log('Verified Claude Code plugin tool loop, ordinary read and protected denial');
    predicting = true;
    const payload = { options: [{ id: 'a' }, { id: 'b' }] };
    const envelope = requestEnvelope('fixture', payload);
    const result = await run(claudeArgs({ model }, payload), env.HOME, envelope);
    const predictions = turns.filter((t) => t.predicting);
    assert.ok(predictions.length);
    assert.ok(predictions.every((t) => t.tools.every((name) => name === 'StructuredOutput')), JSON.stringify(predictions.map((t) => t.tools)));
    assert.ok(predictions.every((t) => !t.messages.includes('ordinary fixture') && !t.messages.includes('Inspect dummy files') && !t.system.includes(cwd)));
    assert.ok(predictions.some((t) => t.messages.includes(JSON.stringify(envelope).slice(1, -1))));
    assert.deepEqual(result.structured_output, answer);
    assert.equal(Object.keys(result.modelUsage).length, 1);
    console.log('Verified Claude Code predictor request, isolated tool surface, structured result and model identity');
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
