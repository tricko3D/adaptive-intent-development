#!/usr/bin/env node
import { main } from '../runtime/solo-check.mjs';

process.exitCode = main(process.argv.slice(2), 'solo');
