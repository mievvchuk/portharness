import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { discoverAgent, discoverAgents } from '../src/adapters/agents.js';
import {
  installDirectories,
  installationMethod,
  resolveLauncher,
} from '../src/adapters/agent-executable.js';
import { projectRoot, searchDirectories } from '../src/adapters/paths.js';
import * as version from '../src/adapters/version.js';
import { agents, overview } from '../src/core/agents.js';
import { runCli } from '../src/commands/program.js';
import { createTerminal } from '../src/ui/terminal.js';

const [claude, codex] = agents;
const windows = process.platform === 'win32';
const extension = windows ? '.exe' : '';
let root: string;
let project: string;
let home: string;
let bin: string;

vi.mock('node:os', async (original) => ({
  ...(await original<typeof import('node:os')>()),
  homedir: () => home,
}));
vi.mock('node:fs', async (original) => ({ ...(await original<typeof import('node:fs')>()) }));

function write(file: string, content = '') {
  fs.mkdirSync(dirname(file), { recursive: true });
  fs.writeFileSync(file, content, { mode: 0o755 });
  return file;
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'portharness agents ')));
  home = join(root, 'Private User');
  project = join(root, 'Проєкт');
  bin = join(root, 'tool box Ω');
  fs.mkdirSync(project);
  write(join(project, '.git/HEAD'));
  fs.mkdirSync(home);
  fs.mkdirSync(bin);
  vi.spyOn(process, 'cwd').mockReturnValue(project);
  vi.stubEnv('PATH', bin);
  vi.stubEnv('APPDATA', home);
  vi.stubEnv('LOCALAPPDATA', home);
  for (const key of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'CODEX_INSTALL_DIR'])
    vi.stubEnv(key, undefined);
  vi.spyOn(version, 'probeVersion').mockResolvedValue({ version: '1.2.3' });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('agent discovery', () => {
  it('returns both registered agents without assuming that they are installed', async () => {
    const reports = await discoverAgents();
    expect(reports.map(({ id }) => id)).toEqual(['claude', 'codex']);
    for (const report of reports) {
      expect(report).toMatchObject({
        status: 'not_installed',
        version: null,
        installationMethod: 'unknown',
        executable: null,
        configurationFound: false,
      });
    }
    expect(version.probeVersion).not.toHaveBeenCalled();
  });

  it('checks only known metadata, without reading settings, instructions or credentials', async () => {
    const files = [
      join(home, '.claude/settings.json'),
      join(home, '.claude.json'),
      join(home, '.claude/CLAUDE.md'),
      join(home, '.codex/config.toml'),
      join(home, '.codex/AGENTS.md'),
      join(home, '.codex/AGENTS.override.md'),
      join(project, '.claude/settings.json'),
      join(project, '.claude/settings.local.json'),
      join(project, 'CLAUDE.md'),
      join(project, '.codex/config.toml'),
      join(project, 'AGENTS.md'),
      join(project, 'AGENTS.override.md'),
    ];
    for (const path of [
      ...files,
      join(home, '.codex/auth.json'),
      join(home, '.claude/.credentials.json'),
      join(home, '.codex/sessions/history.json'),
    ])
      write(path, 'private-value');
    const reads = vi.spyOn(fs, 'readFileSync');
    const stats = vi.spyOn(fs, 'statSync');
    const reports = await discoverAgents();
    expect(reads).not.toHaveBeenCalled();
    const paths = stats.mock.calls.map(([file]) => String(file));
    expect(paths).toEqual(expect.arrayContaining(files));
    expect(paths.join(' ')).not.toMatch(/auth\.json|credentials|sessions/);
    expect(JSON.stringify(reports)).not.toMatch(/Private User|Проєкт|private-value/);
    for (const report of reports) {
      expect(report.status).toBe('configuration_only');
      expect(
        [...report.configurationFiles, ...report.instructionFiles].every((file) => file.exists),
      ).toBe(true);
      expect(report.configurationDirectory.exists).toBe(true);
    }
  });

  it.each(agents)(
    'respects $homeVariable without disclosing the custom directory',
    async (adapter) => {
      const override = join(root, 'Custom profile 名');
      vi.stubEnv(adapter.homeVariable, override);
      for (const name of adapter.userSettings) write(join(override, name));
      const result = await discoverAgent(adapter);
      expect(result.configurationDirectory).toMatchObject({
        path: `<${adapter.homeVariable}>`,
        exists: true,
      });
      expect(
        result.configurationFiles
          .filter(({ scope }) => scope === 'user')
          .every((file) => file.exists),
      ).toBe(true);
      expect(JSON.stringify(result)).not.toContain(override);
      const details = await discoverAgent(adapter, true);
      expect(details.configurationDirectory.path).toBe(override);
      expect(details.instructionFiles.map((file) => file.path)).toContain(
        join(project, adapter.instructions[0]),
      );
    },
  );

  it('treats unreadable settings as unknown and keeps discovery usable', async () => {
    vi.spyOn(fs, 'statSync').mockImplementationOnce(() => {
      throw new Error('private-value');
    });
    const report = await discoverAgent(claude);
    expect(report.configurationDirectory.exists).toBeNull();
    expect(report.warnings).toEqual(['Some configuration locations could not be checked.']);
    expect(createTerminal(false).inspect('1', report)).toContain('Unknown  <home>/.claude');
  });

  it.each(agents)('discovers a native $id executable without settings or PATH', async (adapter) => {
    const dir =
      windows && adapter.id === 'codex'
        ? join(home, 'Programs/OpenAI/Codex/bin')
        : join(home, '.local/bin');
    const file = write(join(dir, adapter.id + extension));
    vi.stubEnv('PATH', '');
    const result = await discoverAgent(adapter, true);
    expect(result).toMatchObject({
      status: 'detected',
      version: '1.2.3',
      configurationFound: false,
      installationMethod: 'native',
      executable: file,
    });
    expect(version.probeVersion).toHaveBeenCalledWith(
      expect.objectContaining({ file, nodeScript: false, agent: true }),
    );
  });

  it('reports an unknown method for a custom executable and redacts its directory', async () => {
    write(join(bin, 'claude' + extension));
    expect(await discoverAgent(claude)).toMatchObject({
      status: 'detected',
      installationMethod: 'unknown',
      executable: '<path>/claude' + extension,
    });
  });

  it('inspects only the selected agent and keeps nested help free of probes', async () => {
    write(join(bin, 'codex' + extension));
    write(join(bin, 'claude' + extension));
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    expect(await runCli(['agents', 'inspect', '--help'])).toBe(0);
    expect(output).toHaveBeenCalledWith(expect.stringContaining('--show-paths'));
    expect(version.probeVersion).not.toHaveBeenCalled();
    expect(await runCli(['agents', 'inspect', 'codex'])).toBe(0);
    expect(output).toHaveBeenCalledWith(expect.stringContaining('Detected'));
    expect(version.probeVersion).toHaveBeenCalledTimes(1);
    expect(await runCli(['agents', '--json', 'inspect', 'claude'])).toBe(0);
    const detail = JSON.parse(String(output.mock.calls.at(-1)?.[0]));
    expect(detail.agent.id).toBe('claude');
    expect(version.probeVersion).toHaveBeenCalledTimes(2);
  });

  it('keeps absolute paths out of the overview and aligns long versions', async () => {
    write(join(home, '.local/bin', 'claude' + extension));
    write(join(bin, 'codex' + extension));
    vi.mocked(version.probeVersion).mockResolvedValueOnce({ version: '2.10.5-beta.42' });
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    expect(await runCli(['agents', '--json'])).toBe(0);
    const json = JSON.parse(String(output.mock.calls[0]?.[0]));
    expect(json.summary.detected).toBe(2);
    expect(json.agents[0]).not.toHaveProperty('executable');
    const ui = createTerminal(true, { LANG: 'en_US.UTF-8' }, 'linux', 0);
    const lines = ui
      .agents(json)
      .split('\n')
      .filter((line) => line.includes('None found'));
    expect(lines).toHaveLength(2);
    expect(lines[0]?.indexOf('None found')).toBe(lines[1]?.indexOf('None found'));
    expect((await discoverAgent(claude)).executable).toBe('<home>/.local/bin/claude' + extension);
  });

  it.each(['denied', 'timeout', 'invalid', 'failed', 'missing'] as const)(
    'distinguishes an unverified launcher from absence after %s',
    async (error) => {
      write(join(bin, 'codex' + extension));
      vi.mocked(version.probeVersion).mockResolvedValue({ error });
      const report = await discoverAgent(codex);
      expect(report).toMatchObject({
        status: 'unverified',
        version: null,
        warnings: [expect.any(String)],
      });
      const terminal = createTerminal(false);
      expect(terminal.agents(overview('1', [report]))).toContain('[WARN]');
      expect(terminal.inspect('1', report)).toContain(report.warnings[0]);
    },
  );

  it('skips files without execution permission', async () => {
    write(join(bin, 'codex' + extension));
    vi.spyOn(fs, 'accessSync').mockImplementationOnce(() => {
      throw Object.assign(new Error(), { code: 'EACCES' });
    });
    expect((await discoverAgent(codex)).status).toBe('unverified');
    expect(version.probeVersion).not.toHaveBeenCalled();
  });

  it('reports unexpected failures without exposing internal details', async () => {
    write(join(bin, 'claude' + extension));
    vi.mocked(version.probeVersion).mockRejectedValue(new Error('private-value'));
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    expect(await runCli(['agents', 'inspect', 'claude', '--json'])).toBe(1);
    expect(await runCli(['agents'])).toBe(1);
    const json = String(output.mock.calls[0]?.[0]);
    expect(JSON.parse(json).agent.status).toBe('error');
    expect(json).not.toContain('private-value');
    expect(output).toHaveBeenCalledWith(expect.stringContaining('Discovery error'));
  });

  it('probes each agent once in doctor and preserves a successful exit on optional warnings', async () => {
    write(join(bin, 'claude' + extension));
    write(join(bin, 'codex' + extension));
    vi.mocked(version.probeVersion).mockResolvedValueOnce({ error: 'timeout' });
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    expect(await runCli(['doctor', '--json'])).toBe(0);
    expect(version.probeVersion).toHaveBeenCalledTimes(2);
    const json = JSON.parse(String(output.mock.calls[0]?.[0]));
    expect(json.checks.slice(-2)).toMatchObject([
      { id: 'claude', status: 'warning', message: 'Unverified' },
      { id: 'codex', status: 'passed', version: '1.2.3' },
    ]);
    expect(json.summary).toEqual({ passed: 4, warning: 4, failed: 0 });
  });
});

describe('safe launcher resolution', () => {
  it('uses the working directory without a repository and recognizes worktree markers', () => {
    const cwd = join(root, 'subdir');
    fs.mkdirSync(cwd);
    vi.spyOn(fs, 'existsSync').mockReturnValue(false);
    expect(projectRoot(cwd)).toBe(cwd);
    vi.mocked(fs.existsSync).mockRestore();
    write(join(root, '.git'));
    expect(projectRoot(cwd)).toBe(root);
  });

  it('excludes repository descendants, local shims and directory aliases', async () => {
    const nested = join(project, 'src');
    fs.mkdirSync(nested);
    write(join(project, 'AGENTS.md'));
    const local = join(project, 'tools');
    write(join(local, 'codex' + extension));
    const shim = join(root, 'node_modules/.bin');
    write(join(shim, 'claude' + extension));
    const alias = join(root, 'alias');
    fs.symlinkSync(local, alias, windows ? 'junction' : 'dir');
    vi.spyOn(process, 'cwd').mockReturnValue(nested);
    vi.stubEnv('PATH', [local, shim, alias].join(delimiter));
    expect((await discoverAgent(codex)).status).toBe('configuration_only');
    expect((await discoverAgent(claude)).status).toBe('not_installed');
    expect(version.probeVersion).not.toHaveBeenCalled();
  });

  it.skipIf(windows)('rejects a PATH symlink to a project executable', async () => {
    fs.symlinkSync(write(join(project, 'codex')), join(bin, 'codex'));
    expect((await discoverAgent(codex)).status).toBe('unverified');
    expect(version.probeVersion).not.toHaveBeenCalled();
  });

  it.skipIf(windows)('identifies Homebrew from a resolved cask target', async () => {
    const file = write(join(root, 'Caskroom/claude-code@latest/2.0/claude'));
    fs.symlinkSync(file, join(bin, 'claude'));
    expect((await discoverAgent(claude)).installationMethod).toBe('homebrew');
    expect(version.probeVersion).toHaveBeenCalledWith(expect.objectContaining({ file }));
  });

  it.skipIf(windows)(
    'checks npm identity and refuses an entry different from the symlink target',
    async () => {
      const pkg = join(root, 'lib/node_modules', codex.packageName);
      write(
        join(pkg, 'package.json'),
        JSON.stringify({ name: codex.packageName, bin: { codex: 'bin/codex.js' } }),
      );
      const file = write(join(pkg, 'bin/codex.js'));
      fs.symlinkSync(file, join(bin, 'codex'));
      expect((await discoverAgent(codex)).installationMethod).toBe('npm');
      expect(version.probeVersion).toHaveBeenCalledWith(
        expect.objectContaining({ file, nodeScript: true }),
      );
      expect(resolveLauncher(codex, write(join(pkg, 'bin/other.js')), project, [])).toBeUndefined();
      expect(resolveLauncher(codex, write(join(bin, 'other.js')), project, [])).toBeUndefined();
    },
  );

  it('recognizes platform layouts without treating a bin prefix as proof', () => {
    expect(installationMethod(codex, '/opt/homebrew/bin/codex', [])).toBe('unknown');
    expect(installationMethod(codex, '/opt/homebrew/Caskroom/codex/1/codex', [])).toBe('homebrew');
    expect(
      installationMethod(
        claude,
        'C:/Local/Microsoft/WinGet/Packages/Anthropic.ClaudeCode_abc/claude.exe',
        [],
      ),
    ).toBe('winget');
    expect(installationMethod(claude, '/user/.local/share/claude/versions/1.0.0', [])).toBe(
      'native',
    );
    expect(installationMethod(codex, '/custom/packages/standalone/releases/1/codex', [])).toBe(
      'native',
    );
    expect(
      installDirectories(codex, 'C:\\Users\\Demo', 'win32', {
        LOCALAPPDATA: 'C:\\Local',
        CODEX_INSTALL_DIR: 'D:\\Alt',
      }).native,
    ).toContain('C:\\Local\\Programs\\OpenAI\\Codex\\bin');
    expect(installDirectories(claude, 'C:\\Users\\Demo', 'win32', {}).managed).toContain(
      'C:\\Users\\Demo\\AppData\\Local\\Microsoft\\WinGet\\Links',
    );
    expect(searchDirectories('\\\\wsl$\\Ubuntu\\bin;D:\\Tools', 'win32', 'C:\\Project')).toEqual([
      'D:\\Tools',
    ]);
  });

  it.each([
    [claude, 'cli.js'],
    [claude, 'bin/claude.exe'],
    [codex, 'bin/codex.js'],
  ] as const)('validates the package and fixed entry for $0.id / %s', (adapter, entry) => {
    const marker = write(join(bin, adapter.id + '.cmd'), 'never execute');
    const pkg = join(bin, 'node_modules', adapter.packageName);
    const file = write(join(pkg, entry));
    const metadata = write(
      join(pkg, 'package.json'),
      JSON.stringify({ name: adapter.packageName, bin: { [adapter.id]: './' + entry } }),
    );
    const reads = vi.spyOn(fs, 'readFileSync');
    expect(resolveLauncher(adapter, marker, project, [])).toEqual({ file, method: 'npm' });
    expect(reads).toHaveBeenCalledExactlyOnceWith(metadata, 'utf8');
  });

  it.each([
    'invalid JSON',
    JSON.stringify({ name: 'untrusted', bin: { codex: 'bin/codex.js' } }),
    JSON.stringify({ name: '@openai/codex', bin: { codex: '../injected.js' } }),
    JSON.stringify({ name: '@openai/codex', bin: { codex: 'bin/codex.js' } }),
  ])('refuses invalid or incomplete npm packages (%s)', (metadata) => {
    const marker = write(join(bin, 'codex.cmd'));
    write(join(bin, 'node_modules/@openai/codex/package.json'), metadata);
    expect(resolveLauncher(codex, marker, project, [])).toBeUndefined();
  });

  it.each(['.ps1', '.bat', '.cmd'])('never executes arbitrary %s wrappers', (extension) => {
    const path = write(join(bin, 'codex' + extension));
    expect(resolveLauncher(codex, path, project, [])).toBeUndefined();
  });

  it.skipIf(windows)('rejects package metadata symlinked to a credential file', () => {
    const marker = write(join(bin, 'codex.cmd'));
    const pkg = join(bin, 'node_modules/@openai/codex');
    fs.mkdirSync(pkg, { recursive: true });
    fs.symlinkSync(write(join(home, '.codex/auth.json')), join(pkg, 'package.json'));
    const reads = vi.spyOn(fs, 'readFileSync');
    expect(resolveLauncher(codex, marker, project, [])).toBeUndefined();
    expect(reads).not.toHaveBeenCalled();
  });
});
