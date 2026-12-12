import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default async function isolatedPrediction() {
  const home = process.env.HOME;
  const request = JSON.parse(readFileSync(join(home, 'request.json'), 'utf8'));
  let received = false, session = null;
  const checkModel = (model) => {
    if (model.providerID !== request.provider || model.id !== request.model || model.api?.id !== request.id) {
      throw new Error('Unverified prediction model');
    }
  };
  return {
    'experimental.chat.messages.transform': async (_, { messages }) => {
      const first = messages[0];
      if (received || messages.length !== 1 || first?.info.role !== 'user' || first.parts.length !== 1
        || first.parts[0].type !== 'text' || first.parts[0].text !== request.nonce) throw new Error('Unexpected prediction context');
      first.parts[0].text = request.body;
      received = true;
    },
    'experimental.chat.system.transform': async ({ model, sessionID }, output) => {
      checkModel(model);
      if (!received || session || !sessionID) throw new Error('Unexpected prediction session');
      session = sessionID;
      output.system.splice(0, output.system.length, request.system);
    },
    'chat.params': async ({ model, sessionID, agent, message }, params) => {
      checkModel(model);
      const variant = message.variant ?? null;
      if (!session || session !== sessionID || agent !== 'solo-predict' || variant !== request.variant) throw new Error('Unexpected prediction settings');
      writeFileSync(join(home, 'observed.json'), JSON.stringify({
        session, provider: model.providerID, model: model.api.id, variant,
        temperature: params.temperature, top_p: params.topP, top_k: params.topK, max_output_tokens: params.maxOutputTokens,
      }), { flag: 'wx' });
    },
    'tool.execute.before': async () => { throw new Error('Prediction tools are disabled'); },
  };
}
