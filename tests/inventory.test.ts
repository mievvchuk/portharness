import { Socket } from 'node:net';
import { ChildProcess } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  readFileSync,
  existsSync,
} from 'node:fs';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { inventory } from '../src/inventory/index.js';
import type { Options, Kind } from '../src/inventory/model.js';
import { parseSkill } from '../src/inventory/skills.js';
import { runCli } from '../src/commands/program.js';
import { createTerminal } from '../src/ui/terminal.js';

vi.mock('node:fs', async (importOriginal) => ({ ...(await importOriginal<typeof fs>()) }));
let root: string, home: string, project: string, cwd: string;
let env: NodeJS.ProcessEnv;
function put(base: string, path: string, data = 'hidden-body') {
  const file = join(base, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
  return file;
}
function scan(options: Options = {}, kind?: Kind) {
  return inventory('1', options, kind, undefined, { home, cwd, env });
}
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'ph-')));
  home = join(root, 'home');
  project = join(root, 'repo');
  cwd = join(project, 'app');
  mkdirSync(cwd, { recursive: true });
  put(project, '.git', 'gitdir: elsewhere');
  env = {};
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});
const skill = '---\nname: review\ndescription: hidden-description\n---\nhidden-body';
it('finds nested Claude Skills, ancestor Codex Skills and optional restrictions', () => {
  put(
    home,
    '.claude/skills/review/SKILL.md',
    '---\ndisable-model-invocation: true\nuser-invocable: false\n---',
  );
  put(project, 'other/.claude/skills/review/SKILL.md');
  put(project, 'other/.claude/skills/review/scripts/run.sh');
  put(project, 'other/.claude/skills/review/references/file');
  put(home, '.agents/skills/x/SKILL.md', skill);
  put(home, '.codex/skills/legacy/SKILL.md', skill);
  put(project, '.agents/skills/x/SKILL.md', skill);
  put(
    project,
    '.agents/skills/x/agents/openai.yaml',
    'policy:\n  allow_implicit_invocation: false',
  );
  put(project, 'other/.agents/skills/ignored/SKILL.md', skill);
  put(cwd, '.agents/skills/empty/README.md');
  const report = scan();
  expect(report.complete).toBe(true);
  expect(report.counts).toEqual({ user: 3, project: 2, conflicts: 5 });
  expect(report.items[0]).toMatchObject({ modelInvocable: false, userInvocable: false });
  expect(report.items[1]).toMatchObject({ scripts: true, resources: true });
  expect(scan({ scope: 'project', agent: 'codex' }).items).toMatchObject([
    { name: 'review', modelInvocable: false, conflict: false },
  ]);
  expect(JSON.stringify(report)).not.toMatch(/hidden|ph-/);
});
it.each([
  'name: [',
  'name: !!str review',
  'name: &n review\nx: *n',
  'name: a\nname: b',
  'name: !custom review',
  'name: "\\u001B[31m"',
  'name: __proto__',
  'name: 42',
  'disable-model-invocation: yes',
])('rejects unsafe metadata %s', (text) => {
  expect(parseSkill('---\n' + text + '\n---', 'sample', true).valid).toBe(false);
});
it('rejects missing Codex fields and truncated headers', () => {
  expect(parseSkill('text', 'x', false).valid).toBe(false);
  put(home, '.claude/skills/sample/SKILL.md', '---\n' + ' '.repeat(20000) + '\n---');
  expect(scan()).toMatchObject({ complete: false, items: [{ valid: false }] });
});
it('separates Claude scopes and discards other projects and all private values', () => {
  const dir = (env.CLAUDE_CONFIG_DIR = join(root, 'custom'));
  const file = put(
    dir,
    '.claude.json',
    JSON.stringify({
      account: 'hidden',
      mcpServers: { db: { command: 'hidden', args: ['hidden'], env: { API_KEY: 'hidden' } } },
      projects: {
        [project]: {
          mcpServers: { local: { type: 'sse', url: 'hidden' } },
          disabledMcpServers: ['local', 'db'],
        },
        other: { mcpServers: { unrelated: { command: 'bad' } } },
      },
    }),
  );
  put(
    project,
    '.mcp.json',
    JSON.stringify({
      mcpServers: { db: { type: 'http', url: 'hidden', headers: { Authorization: 'hidden' } } },
    }),
  );
  put(dir, 'skills/check/SKILL.md');
  put(dir, 'CLAUDE.md');
  const before = readFileSync(file);
  const result = scan({}, 'mcp');
  expect(result.items).toMatchObject([
    { scope: 'user', transport: 'stdio', conflict: true, authConfigured: true },
    { scope: 'project', name: 'local', enabled: false, local: true },
    { scope: 'project', transport: 'http', conflict: true, local: false, authConfigured: true },
  ]);
  expect(scan({ scope: 'user' }).items).toHaveLength(3);
  expect(JSON.stringify(scan({ showPaths: true }))).not.toMatch(/hidden|unrelated/);
  expect(result.items.every((item) => item.kind === 'mcp' && item.enabled === false)).toBe(true);
  expect(readFileSync(file)).toEqual(before);
});
it('parses Codex TOML tables without expansion, including project overrides', () => {
  const dir = (env.CODEX_HOME = join(root, 'custom'));
  put(
    dir,
    'config.toml',
    '[mcp_servers."my-db"]\nurl="hidden"\nenabled=false\nbearer_token_env_var="hidden"',
  );
  put(dir, 'skills/x/SKILL.md', skill);
  put(
    project,
    '.codex/config.toml',
    '[mcp_servers.my-db]\ncommand="$HOME/hidden"\nargs=["hidden"]\nenabled=true',
  );
  put(cwd, '.codex/config.toml', '[mcp_servers.extra]\ncommand="test"');
  const result = scan({}, 'mcp');
  expect(result.items).toMatchObject([
    { transport: 'http', enabled: false, authConfigured: true, conflict: true },
    { transport: 'stdio', enabled: true, conflict: true },
    { name: 'extra', enabled: null },
  ]);
  expect(scan().counts.user).toBe(2);
  expect(JSON.stringify(result)).not.toContain('hidden');
  expect(scan({}, 'mcp')).toEqual(result);
});
it('uses presence checks alone for instructions and ignores unrelated malformed configs', () => {
  put(home, '.claude/CLAUDE.md');
  put(home, '.codex/AGENTS.override.md');
  put(project, 'AGENTS.md');
  put(cwd, 'AGENTS.override.md');
  put(project, '.claude/CLAUDE.md');
  put(cwd, 'CLAUDE.local.md');
  put(project, '.mcp.json', 'invalid');
  const open = vi.spyOn(fs, 'openSync');
  const report = scan({}, 'instructions');
  expect(report.counts).toMatchObject({ user: 2, project: 4 });
  expect(report.complete).toBe(true);
  expect(open).not.toHaveBeenCalled();
});
it('distinguishes empty, inaccessible, malformed and oversized sources', () => {
  expect(scan()).toMatchObject({ complete: true, items: [] });
  put(home, '.claude.json', '{hidden');
  put(home, '.codex/config.toml', '[broken');
  put(project, '.mcp.json', ' '.repeat(1048577));
  expect(scan()).toMatchObject({ complete: false, items: [] });
  vi.spyOn(fs, 'openSync').mockImplementation(() => {
    throw Object.assign(Error('hidden'), { code: 'EACCES' });
  });
  expect(scan().warnings.join()).toContain('unreadable');
  expect(JSON.stringify(scan())).not.toContain('hidden');
});
it('skips directory links and cycles', () => {
  const dir = join(home, '.agents/skills');
  mkdirSync(dir, { recursive: true });
  put(root, 'outside/SKILL.md', skill);
  symlinkSync(join(root, 'outside'), join(dir, 'escape'), 'junction');
  symlinkSync(dir, join(dir, 'loop'), 'junction');
  expect(scan()).toMatchObject({ complete: false, items: [] });
});
it('redacts hostile names and rejects invalid transports and prototype keys', () => {
  put(
    project,
    '.mcp.json',
    '{"mcpServers":{"__proto__":{"polluted":true},"bad\\u001b[31m":{"type":"hidden"},"sk-hidden":{"command":"hidden"},"invalid":{"command":1}}}',
  );
  const result = scan({ showPaths: true });
  expect(result.complete).toBe(false);
  expect(result.items.every((item) => !item.valid)).toBe(true);
  expect({}).not.toHaveProperty('polluted');
  expect(JSON.stringify(result)).not.toMatch(/hidden|proto|31m/);
  expect(createTerminal(true, { NO_COLOR: '1' }, 'linux', 3).inventory(result)).not.toMatch(
    /hidden|proto|31m/,
  );
});
it('bounds nested project traversal and rejects relative overrides', () => {
  env.CODEX_HOME = '../other';
  put(project, 'a/b/c/d/e/f/CLAUDE.md');
  expect(scan()).toMatchObject({ complete: false, items: [] });
});

it('handles list and inspect filters, ambiguity and safe usage errors', async () => {
  vi.spyOn(process, 'cwd').mockReturnValue(cwd);
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(home, 'custom'));
  vi.stubEnv('CODEX_HOME', join(home, 'codex'));
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  put(project, '.agents/skills/x/SKILL.md', skill);
  put(cwd, '.claude/skills/x/SKILL.md', skill);
  const marker = join(root, 'launched');
  put(
    project,
    '.mcp.json',
    JSON.stringify({
      mcpServers: {
        db: {
          command: process.execPath,
          args: ['-e', 'require("fs").writeFileSync(' + JSON.stringify(marker) + ',"")'],
        },
      },
    }),
  );
  const connect = vi.spyOn(Socket.prototype, 'connect').mockImplementation(() => {
    throw Error('Unexpected network call');
  });
  const launch = vi
    .spyOn(ChildProcess.prototype as ChildProcess & { spawn(): void }, 'spawn')
    .mockImplementation(() => {
      throw Error('Unexpected launch');
    });
  const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  for (const args of [
    'list',
    'skills list',
    'skills inspect review --agent codex',
    'mcp list',
    'mcp inspect db',
    'instructions list',
  ]) {
    expect(await runCli([...args.split(' '), '--scope', 'project', '--json'])).toBe(0);
    const json = String(stdout.mock.calls.at(-1)?.[0]);
    expect(json).not.toContain(String.fromCharCode(27));
    expect(JSON.parse(json)).toMatchObject({ complete: true });
    expect(json).not.toMatch(/hidden|launched/);
  }
  expect(await runCli(['list', '--scope', 'project', '--show-paths'])).toBe(0);
  expect(String(stdout.mock.calls.at(-1)?.[0])).toContain(project);
  expect(connect).not.toHaveBeenCalled();
  expect(launch).not.toHaveBeenCalled();
  expect(existsSync(marker)).toBe(false);
  expect(stderr).not.toHaveBeenCalled();
  for (const args of [
    'skills inspect review --scope project',
    'mcp inspect hidden --scope project',
    'skills list --agent hidden',
    'list --scope hidden',
    'mcp inspect',
    'instructions inspect hidden',
  ]) {
    expect(await runCli(args.split(' '))).toBe(2);
    expect(String(stderr.mock.calls.at(-1)?.[0])).not.toContain('hidden');
  }
});
