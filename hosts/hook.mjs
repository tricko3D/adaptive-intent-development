import { readFileSync, realpathSync } from 'node:fs';
import { handleEvent } from '../runtime/solo-policy.mjs';
import { adapterFor } from './index.mjs';

const [name, encodedRoot, event] = process.argv.slice(2);
const adapter = adapterFor(name);
let result, normalized;
try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  if ((input.hook_event_name ?? input.hookEventName) !== event) throw new Error('Hook event does not match the installed handler');
  const root = encodedRoot === 'workspace' ? adapter.plugin.root(input) : realpathSync(Buffer.from(encodedRoot, 'base64url').toString('utf8'));
  if (root === null) {
    process.stdout.write(JSON.stringify(adapter.plugin.passthrough(event)));
    process.exitCode = 0;
  } else {
    normalized = adapter.normalize(input, root);
    normalized.launch_id = process.env.SOLO_LAUNCH_ID;
    result = handleEvent(root, adapter, normalized);
  }
} catch (error) {
  result = { block: `SoloFactory: ${error.message}` };
}
if (result) process.stdout.write(JSON.stringify(adapter.respond(event, result, normalized)));
