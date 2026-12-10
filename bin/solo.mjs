#!/usr/bin/env node
// The `solo` command installed from package.json. All behaviour lives in runtime/solo-check.mjs,
// the same file the Claude Code plugin and the skills run.
import { main } from '../runtime/solo-check.mjs';

process.exitCode = main(process.argv.slice(2), 'solo');
