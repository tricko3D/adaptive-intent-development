import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { bindSession, endSession } from '../../runtime/solo-handover.mjs';
import { swarmState } from '../../runtime/solo-ceo.mjs';
import { commitSession } from '../../runtime/solo-provenance.mjs';
import { reserveFixture } from './assignment.mjs';

export async function opencodeSessions({ cwd, env, program, repo, adapter }) {
  const assignment = reserveFixture({ cwd, env, repo });
  const password = randomUUID();
  const server = spawn(program, ['serve', '--hostname', '127.0.0.1', '--port', '0'], {
    env: { ...env, OPENCODE_SERVER_PASSWORD: password }, cwd, timeout: 240000, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = once(server, 'close');
  let stderr = '';
  server.stderr.on('data', (data) => { stderr += data; });
  try {
    let endpoint;
    for await (const line of createInterface({ input: server.stdout })) {
      endpoint = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (endpoint) break;
    }
    assert.ok(endpoint, stderr.slice(-600));
    const request = async (path, body) => {
      const headers = { 'content-type': 'application/json', authorization: 'Basic ' + Buffer.from('opencode:' + password).toString('base64') };
      const res = await fetch(endpoint + path, { method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
      const value = await res.text();
      assert.ok(res.ok, value.slice(-1200));
      return value ? JSON.parse(value) : null;
    };
    const prompt = (id, text) => request('/session/' + id + '/message', { parts: [{ type: 'text', text }], model: { providerID: 'fixture', modelID: 'local' } });
    const worker = await request('/session', { title: 'fixture writer' });
    bindSession(cwd, adapter, worker.id, 'tech-lead', assignment.id);
    const target = join(cwd, assignment.worktree, 'src/contracts/value.txt');
    let done = false;
    const turn = prompt(worker.id, 'write the fixture').finally(() => { done = true; });
    let accepted = false;
    while (!done) {
      const permissions = await request('/permission');
      for (const p of permissions) {
        const match = p.sessionID === worker.id && p.permission === 'edit' && p.patterns.length === 1 && resolve(cwd, p.patterns[0]) === target;
        await request('/permission/' + p.id + '/reply', { reply: match && !accepted ? 'once' : 'reject' });
        assert.ok(match && !accepted, JSON.stringify(p).slice(0, 650));
        accepted = true;
      }
      if (!done) await Promise.race([turn, delay(100)]);
    }
    const result = await turn;
    assert.ok(accepted && existsSync(target), JSON.stringify(result).slice(-1800));
    assert.equal(readFileSync(target, 'utf8').trim(), 'work');
    assert.ok(!existsSync(join(cwd, assignment.worktree, 'src/neighbor.txt')));
    const messages = await request('/session/' + worker.id + '/message');
    const writes = messages.flatMap((m) => m.parts).filter((p) => p.type === 'tool' && p.tool === 'write');
    assert.equal(writes.length, 2);
    assert.equal(writes[0].state.status, 'completed');
    assert.match(writes[1].state.error, /ownership/);
    const record = commitSession(cwd, assignment.id, 'Observed OpenCode fixture');
    assert.equal(record.assignment, assignment.id);
    endSession(cwd, 'opencode:' + worker.id);
    const manager = await request('/session', { title: 'fixture manager' });
    bindSession(cwd, adapter, manager.id, 'cto');
    const review = await prompt(manager.id, 'dispatch the fixture');
    const children = swarmState(cwd).children('opencode:' + manager.id);
    assert.equal(children.length, 1, JSON.stringify(review).slice(-1800));
    assert.equal(children[0].agent_type, 'reviewer');
    assert.ok(children[0].stopped_at);
    const turns = readFileSync(join(cwd, '../probe.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    assert.ok(turns.find((t) => t.review)?.role, 'First reviewer turn must receive the reviewer role');
    console.log('Verified OpenCode native edit review, scoped writes, attribution, ownership denial and independent reviewer lineage');
  } finally {
    server.kill();
    await closed;
  }
}
