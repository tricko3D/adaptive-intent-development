import { randomUUID } from 'node:crypto';
import { userInfo } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { ContextError, DECISIONS_DIR } from '../runtime/solo-lib.mjs';
import {
  captureAnswer, latestPacket, outcomes, packetSettled, predictorConfig, readPayload, readyPresentation, resolvedDecisions,
} from '../runtime/solo-ceo.mjs';
import { dispatchPredictions } from '../runtime/solo-predict.mjs';
import { withHostLock } from '../runtime/solo-handover.mjs';

export function render(view, proposal) {
  const text = [
    view.decision, proposal, view.question, ...view.options.map(({ label, summary }, index) => `${index + 1}. ${label} — ${summary}`),
    `${DECISIONS_DIR}/${view.decision}.md`,
  ].join('\n\n');
  if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(text)) throw new ContextError('Unsafe terminal control character in decision');
  return text;
}

export async function present(root, adapter, id, ask) {
  if (!/^D-\d{4,}$/.test(id)) throw new ContextError('Expected D-0001 style decision ID');
  return withHostLock(root, async (state) => {
    if (state.host !== (adapter?.id ?? null)) throw new ContextError('Host changed before presentation');
    const packet = latestPacket(root, id);
    if (!packet) throw new ContextError(`Run solo decision open ${id} first`);
    const match = (r) => r.decision === id && r.packet_hash === packet.packet_hash;
    const assisted = outcomes(root).some((r) => match(r) && r.type === 'recommendation-requested');
    if (resolvedDecisions(root).some(match)) throw new ContextError('Already answered or decided');
    if (!adapter) {
      const config = predictorConfig(root);
      if (config.problems.length || Object.values(config.slots).some(Boolean)) {
        throw new ContextError('Configured predictors require a selected host. Check the predictor configuration and host integration.');
      }
    } else if (!assisted && !packetSettled(root, packet)) await dispatchPredictions(root, id, { adapter });
    const view = readyPresentation(root, id);
    if (packet.payload_hash !== view.payload_hash) throw new ContextError('Decision changed during dispatch');
    const { payload } = readPayload(root, view.payload_hash);
    const reply = await ask(render(view, payload.proposal));
    const answer = /^[1-9]$/.test(reply) ? view.options[Number(reply) - 1]?.label : reply?.match(/^other: (.+)$/)?.[1];
    if (!answer?.trim()) throw new ContextError('No valid answer. Nothing recorded.');
    return captureAnswer(root, view, answer, {
      source: 'human-terminal', by: userInfo().username, session_id: randomUUID(), host: adapter?.id ?? null,
    });
  });
}

export async function terminalDecision(root, adapter, id) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new ContextError('Formal answers require the human’s interactive terminal. Piped input is refused.');
  return present(root, adapter, id, async (text) => {
    const ui = createInterface({ input: process.stdin, output: process.stdout });
    const controller = new AbortController();
    const cancel = () => controller.abort();
    ui.once('SIGINT', cancel);
    ui.once('close', cancel);
    try { return await ui.question(`${text}\n\nChoose a number or type "other: ..." (Enter cancels) > `, { signal: controller.signal }); }
    catch (error) {
      if (error.name === 'AbortError') throw new ContextError('Decision cancelled. Nothing recorded.');
      throw error;
    }
    finally { ui.close(); }
  });
}
