import { devNull } from 'node:os';
import { dirname } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { candidates, probeTool } from '../src/adapters/tools.js';
import { searchDirectories } from '../src/adapters/paths.js';
import { probeVersion } from '../src/adapters/version.js';
import { agents } from '../src/core/agents.js';

const { execute, stat, access } = vi.hoisted(() => ({
  execute: vi.fn(),
  stat: vi.fn(),
  access: vi.fn(),
}));

vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  statSync: stat,
  lstatSync: (file: string) =>
    file.endsWith('.git') ? undefined : file === '/tools' ? { mode: 0o755 } : stat(file),
  readFileSync: () => JSON.stringify({ name: 'npm', bin: { npm: 'bin/npm-cli.js' } }),
  realpathSync: (path: string) => path,
  accessSync: access,
}));

vi.mock('node:child_process', async () => {
  const { promisify } = await import('node:util');
  return { execFile: Object.assign(vi.fn(), { [promisify.custom]: execute }) };
});

describe('executable resolution', () => {
  it('ignores relative paths, the working directory and local package shims', () => {
    const paths = ':/usr/bin:.:bin:/app/:/app/node_modules/.bin:/opt/bin';
    expect(searchDirectories(paths, 'linux', '/app')).toEqual(['/usr/bin', '/opt/bin']);
    expect([...candidates('python', 'darwin', ['/usr/bin'])]).toEqual([
      '/usr/bin/python3',
      '/usr/bin/python',
    ]);
  });

  it('excludes Windows Store aliases and never invokes batch or PowerShell scripts', () => {
    const dirs = searchDirectories(
      'C:\\APP;C:\\Local\\WindowsApps;"C:\\Program Files\\nodejs";.',
      'win32',
      'C:\\app',
    );
    expect(dirs).toEqual(['C:\\Program Files\\nodejs']);
    expect([...candidates('npm', 'win32', dirs)]).toEqual([
      'C:\\Program Files\\nodejs\\npm.exe',
      'C:\\Program Files\\nodejs\\npm.cmd',
    ]);
    expect([...candidates('python', 'win32', ['C:\\bin'])]).toEqual([
      'C:\\bin\\python.exe',
      'C:\\bin\\python3.exe',
      'C:\\bin\\py.exe',
    ]);
  });
});

describe('read-only version probes', () => {
  beforeEach(() => {
    vi.stubEnv('PATH', process.platform === 'win32' ? 'C:\\bin' : '/tools');
    stat.mockReturnValue({ isFile: () => true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it('runs the Windows npm entry point via Node with bounded, shell-free execution', async () => {
    vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' } }));
    vi.stubEnv('PATH', 'C:\\Node & tools');
    vi.stubEnv('TEST_SECRET', 'private-value');
    stat.mockReturnValueOnce(undefined);
    execute.mockResolvedValue({ stdout: '11.0.2\r\n', stderr: '' });
    expect(await probeTool('npm')).toEqual({ version: '11.0.2' });
    expect(execute).toHaveBeenCalledWith(
      process.execPath,
      ['C:\\Node & tools\\node_modules\\npm\\bin\\npm-cli.js', '--version'],
      expect.objectContaining({
        shell: false,
        windowsHide: true,
        timeout: 3000,
        killSignal: 'SIGKILL',
        maxBuffer: 4096,
        env: expect.objectContaining({ npm_config_offline: 'true' }),
      }),
    );
    expect(execute.mock.calls[0]?.[2].env).not.toHaveProperty('TEST_SECRET');
  });

  it('skips Windows npm batch files without a matching CLI entry point', async () => {
    vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' } }));
    vi.stubEnv('PATH', 'C:\\tools');
    stat.mockImplementation((file: string) =>
      file.endsWith('npm.cmd') ? { isFile: () => true } : undefined,
    );
    expect(await probeTool('npm')).toEqual({ error: 'missing' });
    expect(execute).not.toHaveBeenCalled();
  });

  it.each([
    'git version 2.45.1',
    'git version 2.45.1.windows.1',
    'git version 2.45.1 (Apple Git-150)',
  ])('extracts the numeric version from %s', async (stdout) => {
    execute.mockResolvedValue({ stdout, stderr: '' });
    expect(await probeTool('git')).toEqual({ version: '2.45.1' });
    expect(execute).toHaveBeenCalledWith(
      expect.stringMatching(/git(\.exe)?$/),
      ['--version'],
      expect.any(Object),
    );
  });

  it('tries another Python name and accepts a version on stderr', async () => {
    stat.mockReturnValueOnce(undefined);
    execute.mockResolvedValue({ stdout: '', stderr: 'Python 3.11.8\n' });
    expect(await probeTool('python')).toEqual({ version: '3.11.8' });
    expect(stat).toHaveBeenCalledTimes(2);
  });

  it('does not relay arbitrary output, ANSI codes, or credentials', async () => {
    execute.mockResolvedValue({
      stdout: 'git version 2.0.0\n\x1b[31mprivate-value',
      stderr: 'secret',
    });
    expect(await probeTool('git')).toEqual({ error: 'invalid' });
  });

  it.each([
    [agents[0], '2.0.1 (Claude Code)', '2.0.1'],
    [agents[1], 'codex-cli 0.172.0-alpha.2', '0.172.0-alpha.2'],
    [agents[1], 'codex-cli 0.95.0', '0.95.0'],
  ] as const)('isolates the agent version process for %s', async (agent, stdout, version) => {
    vi.stubEnv('TEST_SECRET', 'private-value');
    vi.stubEnv('CLAUDE_CONFIG_DIR', 'private-path');
    vi.stubEnv('CODEX_HOME', 'private-path');
    execute.mockResolvedValue({ stdout, stderr: 'private-value' });
    const result = await probeVersion({
      file: '/external/agent',
      pattern: agent.versionPattern,
      directories: [dirname(process.execPath)],
      nodeScript: false,
      agent: true,
    });
    expect(result).toEqual({ version });
    const options = execute.mock.calls[0]?.[2];
    expect(options).toMatchObject({
      timeout: 3000,
      maxBuffer: 4096,
      shell: false,
      windowsHide: true,
      env: {
        HOME: devNull,
        USERPROFILE: devNull,
        CODEX_HOME: devNull,
        CLAUDE_CONFIG_DIR: devNull,
        DISABLE_UPDATES: '1',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
        DO_NOT_TRACK: '1',
      },
    });
    expect(JSON.stringify(options.env)).not.toContain('private-');
  });

  it('does not mistake a diagnostic on stderr for a Git version', async () => {
    execute.mockResolvedValue({ stdout: '', stderr: 'git version 2.0.0' });
    expect(await probeTool('git')).toEqual({ error: 'invalid' });
  });

  it('never starts an inaccessible executable', async () => {
    access.mockImplementation(() => {
      throw Object.assign(new Error(), { code: 'EACCES' });
    });
    expect(await probeTool('git')).toEqual({ error: 'denied' });
    expect(execute).not.toHaveBeenCalled();
  });

  it('does not search the current directory when PATH is absent', async () => {
    vi.stubEnv('PATH', undefined);
    expect(await probeTool('git')).toEqual({ error: 'missing' });
    expect(stat).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'ENOENT' }, 'missing'],
    [{ code: 'EPERM' }, 'denied'],
    [{ killed: true, signal: 'SIGKILL' }, 'timeout'],
    [{ code: 'ETIMEDOUT' }, 'timeout'],
    [{ code: 1, stderr: 'private-value' }, 'failed'],
    [{ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }, 'failed'],
  ])('normalizes a subprocess error %j', async (failure, error) => {
    execute.mockRejectedValue(failure);
    expect(await probeTool('git')).toEqual({ error });
  });
});
