import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { agents, type AgentAdapter } from '../src/core/agents.js';

const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));
let root: string;
let home: string;
let project: string;
let bin: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'portharness test Ω ')));
  home = join(root, 'Private User');
  project = join(root, 'project');
  bin = join(root, 'global packages');
  for (const path of [home, project, bin]) mkdirSync(path);
  writeFileSync(join(project, '.git'), '');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function installMock(adapter: AgentAdapter, response: string) {
  const entry = adapter.entries[0];
  if (!entry) throw new Error('Missing test entry point');
  const pkg = join(bin, 'node_modules', adapter.packageName);
  const file = join(pkg, entry);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    join(pkg, 'package.json'),
    JSON.stringify({
      name: adapter.packageName,
      bin: { [adapter.id]: entry },
    }),
  );
  writeFileSync(
    file,
    `
    if (process.argv.length !== 3 || process.argv[2] !== '--version' ||
        process.env.TEST_SECRET || process.env.DO_NOT_TRACK !== '1' ||
        process.cwd().includes('project') || process.env.HOME.includes('Private User') ||
        process.env.CODEX_HOME.includes('Private User') || process.env.CLAUDE_CONFIG_DIR.includes('Private User')) {
      process.exit(1);
    }
    ${response}
  `,
    { mode: 0o755 },
  );
  if (process.platform === 'win32') writeFileSync(join(bin, adapter.id + '.cmd'), 'exit /b 97');
  else symlinkSync(file, join(bin, adapter.id));
}

function launch(...args: string[]) {
  const result = spawnSync(
    process.execPath,
    ['--import', import.meta.resolve('tsx'), entry, ...args],
    {
      cwd: project,
      encoding: 'utf8',
      timeout: 12000,
      env: {
        PATH: bin,
        HOME: home,
        USERPROFILE: home,
        LOCALAPPDATA: home,
        APPDATA: home,
        SystemRoot: process.env.SystemRoot,
        TEMP: root,
        TMP: root,
        TEST_SECRET: 'private-value',
        NO_COLOR: '1',
      },
    },
  );
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
  expect(result.stderr).toBe('');
  expect(result.stdout).not.toMatch(/private-value|\\u001b/);
  expect(result.stdout).not.toContain('\x1b');
  return result.stdout;
}

describe('agent CLI with isolated installations', () => {
  it('returns a successful empty overview even with no user or project settings', () => {
    const json = JSON.parse(launch('agents', '--json'));
    expect(json.summary).toEqual({
      detected: 0,
      unverified: 0,
      configuration_only: 0,
      not_installed: 2,
      error: 0,
    });
    expect(json.agents.map((agent: AgentAdapter) => agent.id)).toEqual(['claude', 'codex']);
    expect(json.agents[0]).not.toHaveProperty('executable');
    expect(launch('agents')).toContain('2 not installed');
  });

  it('uses real bounded Node probes for both mock npm packages', () => {
    installMock(agents[0], "console.log('2.1.3 (Claude Code)')");
    installMock(agents[1], "console.log('codex-cli 0.172.0-alpha.2')");
    const report = JSON.parse(launch('agents', '--json'));
    expect(report.agents).toMatchObject([
      { id: 'claude', version: '2.1.3', status: 'detected', installationMethod: 'npm' },
      { id: 'codex', version: '0.172.0-alpha.2', status: 'detected', installationMethod: 'npm' },
    ]);
    expect(report.summary.detected).toBe(2);
  });

  it.each(agents)(
    'redacts paths until inspect $id --show-paths is requested',
    (adapter) => {
      installMock(adapter, "console.log('private-value')");
      const args = ['agents', 'inspect', adapter.id];
      const output = launch(...args, '--json');
      expect(output).not.toMatch(/Private User|global packages|portharness test/);
      expect(JSON.parse(output).agent).toMatchObject({
        status: 'unverified',
        version: null,
        configurationDirectory: { path: '<home>/.' + adapter.id },
      });
      const explicit = JSON.parse(launch(...args, '--show-paths', '--json')).agent;
      expect(explicit.configurationDirectory.path).toBe(join(home, '.' + adapter.id));
      expect(explicit.executable).toBe(
        join(bin, adapter.id + (process.platform === 'win32' ? '.cmd' : '')),
      );
      expect(launch(...args)).toContain('<project>/' + adapter.instructions[0]);
    },
    15000,
  );

  it('returns a safe warning after timing out a hanging version process', () => {
    installMock(agents[1], 'setTimeout(() => {},30000)');
    const { agent } = JSON.parse(launch('agents', 'inspect', 'codex', '--json'));
    expect(agent.status).toBe('unverified');
    expect(agent.warnings).toEqual(['The version check timed out.']);
  }, 15000);
});
