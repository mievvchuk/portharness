#!/usr/bin/env node
import { runCli } from './commands/program.js';

process.stderr.on('error', () => {
  process.exitCode = 1;
});
process.stdout.on('error', () => {
  process.exitCode = 1;
  process.stderr.write('Error: Could not write command output. Check the destination.\n');
});

const status = await runCli(process.argv.slice(2));
process.exitCode ??= status;
