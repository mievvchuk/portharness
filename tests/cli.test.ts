import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createProgram } from '../src/commands/program.js';

const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

function runCli(...args: string[]) {
  return spawnSync(process.execPath, ['--import', 'tsx', entry, ...args], {
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0' },
  });
}

describe('PortHarness CLI smoke tests', () => {
  it('configures a versioned command without environment-management commands', () => {
    const program = createProgram(manifest.version);
    expect(program.name()).toBe('portharness');
    expect(program.version()).toBe(manifest.version);
    expect(program.commands).toHaveLength(0);
    expect(program.helpInformation()).toContain('Your AI development environment. Anywhere.');
  });

  it('prints the package version', () => {
    const result = runCli('--version');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe(manifest.version);
  });

  it('prints the CLI help without executing any environment operations', () => {
    const result = runCli('--help');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('Usage: portharness');
    expect(result.stdout).toContain('Your AI development environment. Anywhere.');
  });
});
