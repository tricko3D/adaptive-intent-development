import { ContextError } from '../runtime/solo-lib.mjs';
import { antigravity } from './antigravity.mjs';
import { claude } from './claude.mjs';
import { codex } from './codex.mjs';
import { opencode } from './opencode.mjs';

export const adapters = [claude, codex, opencode, antigravity];
export function adapterFor(id) {
  const adapter = adapters.find((a) => a.id === id);
  if (!adapter) throw new ContextError(`Choose a host: ${adapters.map((a) => a.id).join(', ')}`);
  return adapter;
}
