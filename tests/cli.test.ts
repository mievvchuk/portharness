import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as discovery from '../src/adapters/agents.js';
import * as tools from '../src/adapters/tools.js';
import { createProgram, runCli } from '../src/commands/program.js';
import * as runtime from '../src/core/runtime.js';

const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const manifest = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as runtime.Manifest;

function launch(...args: string[]) {
  // Use an absolute Node executable and hide all optional tools, including Windows PATH variants.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !['PATH', 'FORCE_COLOR'].includes(key.toUpperCase()),
    ),
  );
  const home = fileURLToPath(new URL('../node_modules/.fixture-home', import.meta.url));
  const result = spawnSync(process.execPath, ['--import', 'tsx', entry, ...args], {
    encoding: 'utf8',
    timeout: 10000,
    env: {
      ...env,
      HOME: home,
      USERPROFILE: home,
      APPDATA: home,
      LOCALAPPDATA: home,
      CODEX_HOME: home,
      CODEX_INSTALL_DIR: home,
      CLAUDE_CONFIG_DIR: home,
      PATH: '',
      NO_COLOR: '1',
      TEST_SECRET: 'private-value',
    },
  });
  if (result.error) throw result.error;
  return result;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('CLI commands', () => {
  it('registers doctor, info and agents with a per-command JSON option', () => {
    const program = createProgram(manifest, vi.fn());
    expect(program.name()).toBe('portharness');
    expect(program.version()).toBe(manifest.version);
    expect(program.commands.map((command) => command.name())).toEqual([
      'doctor',
      'info',
      'agents',
      'list',
      'skills',
      'mcp',
      'instructions',
      'export',
      'profile',
      'backup',
      'diff',
      'restore',
      'rollback',
      'audit',
    ]);
    for (const command of program.commands) {
      if (command.commands.length && command.name() !== 'agents') continue;
      expect(command.helpInformation()).toContain('--json');
    }
  });

  it('prints only the package version', () => {
    expect(launch('--version')).toMatchObject({
      status: 0,
      stdout: manifest.version + '\n',
      stderr: '',
    });
  });

  it('shows help with both commands and no ANSI formatting', () => {
    const { status, stdout, stderr } = launch('--help');
    expect(status, stderr).toBe(0);
    expect(stdout).toContain('PortHarness');
    expect(stdout).toContain('Usage: portharness');
    expect(stdout).toContain('doctor [options]');
    expect(stdout).toContain('info [options]');
    expect(stdout).not.toContain('\x1b');
  });

  it('prints runtime data without invoking tools or including environment variables', () => {
    const { status, stdout, stderr } = launch('info', '--json');
    expect(status).toBe(0);
    expect(stderr).toBe('');
    expect(JSON.parse(stdout)).toEqual(runtime.runtimeInfo(manifest));
    expect(stdout).not.toContain('private-value');
  });

  it('returns a complete JSON report and exits successfully without optional tools', () => {
    const { status, stdout, stderr } = launch('doctor', '--json');
    expect(status).toBe(0);
    expect(stderr).toBe('');
    expect(stdout).not.toMatch(/private-value|PortHarness|\\u001b/);
    const result = JSON.parse(stdout) as { checks: { id: string }[] };
    expect(result).toMatchObject({
      version: manifest.version,
      summary: { passed: 3, warning: 5, failed: 0 },
    });
    expect(result.checks.map(({ id }) => id)).toEqual([
      'os',
      'architecture',
      'node',
      'npm',
      'git',
      'python',
      'claude',
      'codex',
    ]);
    for (const check of result.checks.slice(3, 6)) {
      expect(check).toMatchObject({
        category: 'recommended',
        status: 'warning',
        message: 'Not found on PATH',
        resolution: expect.stringContaining('PATH'),
      });
    }
  });

  it('prints an actionable ASCII report when redirected', () => {
    const { status, stdout, stderr } = launch('doctor');
    expect(status, stderr).toBe(0);
    expect(stdout).toContain('[PASS]  Node.js');
    expect(stdout).toContain('[WARN]  Git');
    expect(stdout).toContain('Install Git or add it to PATH.');
    expect(stdout).toContain('3 passed  /  5 warnings  /  0 failed');
    expect(stdout).not.toContain('\x1b');
  });

  it.each([
    [['doctro'], 'Unknown command'],
    [['agents', 'inspect'], 'Specify'],
    [['agents', 'inspect', 'private-value', '--json'], 'Unknown agent'],
    [['agents', '--show-paths'], 'Unknown option'],
    [['agents', 'inspect', 'codex', 'extra'], 'Too many arguments'],
    [['info', '--token=private-value'], 'Unknown option'],
    [['doctor', '--json', 'private-value'], 'Too many arguments'],
  ] as const)('rejects %j with usage help on stderr', (args, reason) => {
    const { status, stdout, stderr } = launch(...args);
    expect(status).toBe(2);
    expect(stdout).toBe('');
    expect(stderr).toContain(reason);
    expect(stderr).toContain('portharness --help');
    expect(stderr).not.toMatch(/private-value|\n\s+at /);
  });
});

describe('CLI exit handling', () => {
  it('handles broken output streams without exposing exception details', async () => {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    vi.stubGlobal(
      'process',
      Object.create(process, {
        argv: { value: [process.execPath, entry, 'info', '--json'] },
        stdout: { value: stdout },
        stderr: { value: stderr },
        exitCode: { value: undefined, writable: true },
      }),
    );
    await import('../src/index.js');
    expect(process.exitCode).toBe(0);
    expect(JSON.parse(String(stdout.read()))).toEqual(runtime.runtimeInfo(manifest));

    stdout.emit('error', new Error('private-value'));
    expect(process.exitCode).toBe(1);
    const message = String(stderr.read());
    expect(message).toContain('Could not write');
    expect(message).not.toContain('private-value');
    expect(() => stderr.emit('error', new Error('closed'))).not.toThrow();
  });

  it('displays help by default and handles version requests without terminating the host', async () => {
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    expect(await runCli([])).toBe(0);
    expect(output).toHaveBeenCalledWith(expect.stringContaining('Usage: portharness'));
    expect(await runCli(['--version'])).toBe(0);
    expect(output).toHaveBeenCalledWith(manifest.version + '\n');
  });

  it('shows command help without executing a diagnostic', async () => {
    const probe = vi.spyOn(tools, 'probeTool');
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    expect(await runCli(['doctor', '--help'])).toBe(0);
    expect(output).toHaveBeenCalledWith(expect.stringContaining('portharness doctor'));
    expect(probe).not.toHaveBeenCalled();
  });

  it.each([['--version', 'extra'], ['-Vextra'], ['info', '--json', '--help'], ['unknown', '-h']])(
    'rejects mixed display options starting with %s',
    async (...args) => {
      const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
      const errors = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
      expect(await runCli(args)).toBe(2);
      expect(output).not.toHaveBeenCalled();
      expect(errors).toHaveBeenCalledWith(expect.stringContaining('Run "portharness --help"'));
    },
  );

  it('keeps info independent of optional programs in both formats', async () => {
    const probe = vi.spyOn(tools, 'probeTool');
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    expect(await runCli(['info'])).toBe(0);
    expect(output).toHaveBeenCalledWith(expect.stringContaining('Architecture'));
    expect(await runCli(['info', '--json'])).toBe(0);
    expect(JSON.parse(String(output.mock.calls[1]?.[0]))).toEqual(runtime.runtimeInfo(manifest));
    expect(probe).not.toHaveBeenCalled();
  });

  it('renders all successful checks as text', async () => {
    vi.spyOn(discovery, 'discoverAgents').mockResolvedValue([]);
    vi.spyOn(tools, 'probeTool').mockResolvedValue({ version: '1.2.3' });
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    expect(await runCli(['doctor'])).toBe(0);
    expect(output).toHaveBeenCalledWith(
      expect.stringContaining('6 passed  /  0 warnings  /  0 failed'),
    );
  });

  it('reports incompatible Node.js without losing the doctor JSON report', async () => {
    vi.spyOn(runtime, 'readManifest').mockReturnValue({
      ...manifest,
      engines: { node: '^99.0.0' },
    });
    vi.spyOn(discovery, 'discoverAgents').mockResolvedValue([]);
    vi.spyOn(tools, 'probeTool').mockResolvedValue({ version: '1.2.3' });
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    expect(await runCli(['doctor', '--json'])).toBe(1);
    const json = JSON.parse(String(output.mock.calls[0]?.[0]));
    expect(json).toMatchObject({ summary: { passed: 5, warning: 0, failed: 1 } });
    expect(json.checks[2]).toMatchObject({
      id: 'node',
      category: 'required',
      status: 'failed',
      resolution: expect.stringContaining('^99.0.0'),
    });
  });

  it('keeps unexpected failures off stdout and hides private error details', async () => {
    vi.spyOn(discovery, 'discoverAgents').mockResolvedValue([]);
    vi.spyOn(tools, 'probeTool').mockRejectedValue(new Error('private-value'));
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const errors = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    expect(await runCli(['doctor', '--json'])).toBe(1);
    expect(output).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Error: PortHarness'));
    expect(errors.mock.calls.join('')).not.toContain('private-value');
  });

  it.each([
    [['doctor', '--wrong'], 'Unknown option'],
    [['--'], 'Invalid usage'],
  ] as const)('returns usage code 2 for %j without executing probes', async (args, message) => {
    const probe = vi.spyOn(tools, 'probeTool');
    const errors = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    expect(await runCli([...args])).toBe(2);
    expect(errors).toHaveBeenCalledWith(expect.stringContaining(message));
    expect(probe).not.toHaveBeenCalled();
  });
});
