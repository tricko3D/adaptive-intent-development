#!/usr/bin/env node
import { main, registerCommand } from '../runtime/solo-check.mjs';
import { adapters } from '../hosts/index.mjs';

for (const adapter of adapters) adapter.registerCommands?.(registerCommand);

if (process.argv[2] === 'host' || (process.argv[2] === 'help' && process.argv[3] === 'host')) {
  try {
    const { hostCommand } = await import('../hosts/cli.mjs');
    const result = await hostCommand(process.argv[2] === 'help' ? [] : process.argv.slice(3));
    console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(`solo host: ${error.message}`);
    process.exitCode = 3;
  }
} else {
  const { terminalPresentation } = process.argv[2] === 'decision' ? await import('../hosts/cli.mjs') : {};
  process.exitCode = main(process.argv.slice(2), 'solo', { terminalPresentation });
}
