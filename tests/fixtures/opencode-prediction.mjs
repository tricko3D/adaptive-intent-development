import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { predictOpenCode, predictionPrompt } from '../../hosts/opencode-predict.mjs';
import { predictWith, requestEnvelope } from '../../runtime/solo-predict.mjs';

export async function opencodePrediction({ cwd, env, program, adapter }) {
  const calls = [];
  const answer = { selected: 'b', probabilities: { a: 0.1, b: 0.9 }, confidence: 0.8 };
  const server = createServer(async (req, res) => {
    if (req.url !== '/v1/chat/completions' || req.method !== 'POST') { res.writeHead(404).end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    calls.push(request);
    const chunk = (delta, finish_reason) => 'data: ' + JSON.stringify({
      id: 'probe', object: 'chat.completion.chunk', created: 1, model: request.model, choices: [{ index: 0, delta, finish_reason }],
      usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
    }) + '\n\n';
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(chunk({ role: 'assistant', content: JSON.stringify(answer) }, null) + chunk({}, 'stop') + 'data: [DONE]\n\n');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const file = join(env.HOME, 'predictor.json');
    writeFileSync(file, JSON.stringify({
      provider: { fixture: {
        npm: '@ai-sdk/openai-compatible', name: 'fixture',
        options: { apiKey: '{env:SOLO_PREDICT_AUTH}', baseURL: 'http://127.0.0.1:' + server.address().port + '/v1' },
        models: { local: { name: 'local', limit: { context: 64000, output: 512 } } },
      } },
    }));
    const variables = { ...env, OPENCODE_CONFIG: join(cwd, 'opencode.json'), SOLO_OPENCODE_PREDICT_CONFIG: file, SOLO_PREDICT_AUTH: 'unused-fixture' };
    const payload = { options: [{ id: 'a' }, { id: 'b' }], proposal: 'A literal @ordinary.txt must stay literal.' };
    const envelope = requestEnvelope('fixture', payload);
    const isolated = { ...adapter, predict: (...args) => predictOpenCode(...args, { program, variables }) };
    const predict = (model_id) => predictWith('ceo', { transport: 'host', provider: 'fixture', model: 'local', model_id, timeout_seconds: 30 },
      envelope, payload, 'fixture', isolated);
    const { record, input } = await predict('local');
    assert.equal(record.status, 'ok', JSON.stringify({ record, calls: calls.length }));
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].messages, [{ role: 'system', content: predictionPrompt }, { role: 'user', content: envelope }]);
    assert.deepEqual(calls[0].tools ?? [], []);
    assert.equal(calls[0].model, 'local');
    assert.equal(record.execution.provider, 'fixture');
    assert.equal(record.execution.model.id, 'local');
    assert.equal(record.selected, 'b');
    assert.equal(JSON.parse(input.serialized).message, envelope);
    assert.doesNotMatch(JSON.stringify({ record, input }), /unused-fixture/);
    const rejected = await predict('unexpected');
    assert.notEqual(rejected.record.status, 'ok');
    assert.equal(calls.length, 1);
    console.log('Verified isolated OpenCode predictor, exact envelope, no tools or operational context, rejected model drift');
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
