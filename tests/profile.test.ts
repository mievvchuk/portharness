import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  readFileSync,
  existsSync,
  statSync,
  linkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { context, destination, guard, read, type Context } from '../src/profile/paths.js';
import { collect } from '../src/profile/export.js';
import { validate, load, limit } from '../src/profile/validate.js';
import { json, type Entry, type Profile } from '../src/profile/model.js';
import { backups, manualBackup, reverse, save } from '../src/profile/backup.js';
import { compare, execute, rollbackPlan } from '../src/profile/plan.js';
import { configuration, definition } from '../src/profile/config.js';
import { commit, publish } from '../src/profile/storage.js';

let root: string, ctx: Context;
const instructions: Entry = {
  agent: 'codex',
  scope: 'project',
  kind: 'instructions',
  name: 'AGENTS.md',
  path: 'project/AGENTS.md',
  content: 'Review tests.',
};
function profile(...components: Entry[]): Profile {
  return {
    schemaVersion: 1,
    portharnessVersion: '0.1.0',
    createdAt: new Date().toISOString(),
    os: 'linux',
    agents: [
      { id: 'claude', version: null },
      { id: 'codex', version: null },
    ],
    scopes: ['user', 'project'],
    components,
    requiredEnv: [],
    warnings: [],
    excluded: 0,
  };
}
function put(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'ph-profile-')));
  const cwd = join(root, 'project');
  put(join(cwd, '.git'), 'gitdir: elsewhere');
  ctx = context(join(root, 'home'), cwd, {
    CODEX_HOME: join(root, '配置 dir'),
    CLAUDE_CONFIG_DIR: join(root, 'custom'),
  });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('exports only selected portable metadata by default', () => {
  put(
    join(ctx.home, '.agents/skills/demo/SKILL.md'),
    '---\nname: demo\ndescription: Test\n---\nDo not export',
  );
  put(join(root, '配置 dir/AGENTS.md'), 'secret');
  put(join(ctx.project, 'CLAUDE.md'), 'user@example.org');
  const p = collect(ctx, '0.1.0', { agent: 'codex', scope: 'user' });
  expect(p.components.map((c) => c.path)).toEqual(['config/AGENTS.md', 'skills/demo/SKILL.md']);
  expect(JSON.stringify(p)).not.toMatch(/Do not export|secret|配置|ph-profile/);
  expect(p.components.every((c) => c.manual === 'metadata')).toBe(true);
  const file = join(root, 'export.json');
  publish(file, JSON.stringify(p));
  expect(load(file)).toEqual(p);
  expect(() => publish(file, 'overwrite')).toThrow();
});
it('excludes dangerous values, raw authentication, unsupported commands and local records', () => {
  put(
    join(ctx.project, '.mcp.json'),
    JSON.stringify({
      mcpServers: {
        private: {
          type: 'http',
          url: 'https://example.org/mcp',
          headers: { Authorization: 'fixture-private' },
        },
        injection: { command: 'cmd.exe', args: ['/c', 'fixture-private'] },
        windows: { command: 'C:\\Users\\example\\fixture-private.exe' },
        auth: { command: 'server', env: { TOKEN: 'fixture-private' } },
      },
    }),
  );
  put(
    join(root, 'custom/.claude.json'),
    JSON.stringify({
      projects: { [ctx.project]: { mcpServers: { local: { command: 'private' } } } },
    }),
  );
  put(join(ctx.project, 'AGENTS.md'), 'password=fixture-private');
  put(join(ctx.project, '.claude/skills/cli/SKILL.md'), 'body');
  put(join(ctx.project, '.claude/skills/cli/scripts/run.sh'), 'fixture-private');
  const p = collect(ctx, '0.1.0', { includeInstructions: true, includeSkills: true });
  expect(p.excluded).toBe(1);
  expect(p.components.every((c) => c.manual)).toBe(true);
  expect(JSON.stringify(p)).not.toMatch(/fixture-private|Users|Authorization/);
});
it.each([
  'project/../AGENTS.md',
  'project/C:/AGENTS.md',
  'project/nul/AGENTS.md',
  'project/COM1.txt/AGENTS.md',
  'project/CON/AGENTS.md',
  'project/.git/AGENTS.md',
  'project/a./AGENTS.md',
  'project/a\\b/AGENTS.md',
  '/etc/AGENTS.md',
  'project//AGENTS.md',
  'project/AGENTS.md:stream',
  'project/\u001b/AGENTS.md',
])('rejects unsafe target %s', (path) => {
  expect(() => validate(profile({ ...instructions, path }))).toThrow();
});
it('rejects unknown fields, duplicates, invalid YAML, unsupported versions and huge files', () => {
  for (const data of [
    { ...profile(), schemaVersion: 2 },
    { ...profile(), raw: 'no' },
    profile(instructions, instructions),
    profile({ ...instructions, content: 'token: value' }),
    profile({
      ...instructions,
      kind: 'skills',
      name: 'demo',
      path: 'project/.agents/skills/demo/SKILL.md',
      content: '---\nname: &x demo\nx: *x\n---',
    }),
  ]) {
    expect(() => validate(data)).toThrow();
  }
  for (const data of ['{"__proto__":{}}', '{"a":1,"\\u0061":2}', '['.repeat(45) + ']'.repeat(45)])
    expect(() => json(data)).toThrow();
  const file = join(root, 'bad');
  for (const text of ['{', ' '.repeat(limit + 1)]) {
    put(file, text);
    expect(() => load(file)).toThrow();
  }
});
it('blocks case collisions, hard links, junctions and symlinked backups', () => {
  const file = destination(ctx, instructions);
  put(join(ctx.project, 'agents.md'), 'text');
  expect(() => guard(file)).toThrow();
  put(join(root, 'outside/AGENTS.md'), 'outside');
  symlinkSync(join(root, 'outside'), join(ctx.project, 'docs'), 'junction');
  const p = profile({ ...instructions, path: 'project/docs/AGENTS.md' });
  expect(compare(ctx, p).report.rows[0]?.action).toBe('CONFLICT');
  mkdirSync(ctx.home);
  symlinkSync(join(root, 'outside'), join(ctx.home, '.portharness'), 'junction');
  expect(() => save(ctx, [], 'backup')).toThrow();
  const linked = join(root, 'linked');
  linkSync(join(root, 'outside/AGENTS.md'), linked);
  expect(() => read(linked)).toThrow();
});
it('normalizes references and refuses shell arguments, credentials and unsafe imports', () => {
  expect(definition({ command: 'mcp-server', env_vars: ['API_KEY'] }, 'codex')).toMatchObject({
    env: [{ key: 'API_KEY', variable: 'API_KEY' }],
  });
  for (const d of [
    { transport: 'stdio', command: 'sh' },
    { transport: 'stdio', command: 'node', args: ['-e', 'run'] },
    { transport: 'http', url: 'https://example.org/mcp?key=value' },
    { transport: 'http', url: 'https://admin:password@example.org' },
    { transport: 'stdio', command: '$(touch marker)' },
  ]) {
    expect(() =>
      validate(
        profile({
          kind: 'mcp',
          agent: 'codex',
          scope: 'user',
          path: 'config/config.toml',
          name: 'docs',
          definition: d as Entry['definition'] & object,
        }),
      ),
    ).toThrow();
  }
  expect(() => configuration('[invalid', 'codex')).toThrow();
  expect(() => configuration('{"mcpServers":[]}', 'claude')).toThrow();
});
it('preserves unrelated JSON and TOML fields and restores exact original bytes', () => {
  const toml = join(root, '配置 dir/config.toml');
  const claude = join(root, 'custom/.claude.json');
  const old =
    '# retained by rollback\nmodel = "example"\n[mcp_servers.db]\ncommand="old"\n[mcp_servers.other]\ncommand="other"\n';
  put(toml, old);
  put(claude, '{"account":"fixture-private","mcpServers":{"keep":{"command":"other"}}}');
  const p = validate(
    profile(
      ...(['claude', 'codex'] as const).map((agent) => ({
        agent,
        name: 'db',
        kind: 'mcp' as const,
        scope: 'user' as const,
        path: agent === 'claude' ? 'state/.claude.json' : 'config/config.toml',
        definition: { transport: 'stdio' as const, command: 'mcp-new' },
      })),
    ),
  );
  const recalc = () => compare(ctx, p);
  const { report } = recalc();
  expect(report.rows.map((row) => row.status)).toEqual([
    'missing',
    'modified',
    'local-only',
    'local-only',
  ]);
  expect(JSON.stringify(report)).not.toContain('fixture-private');
  const result = execute(
    ctx,
    'restore',
    { apply: true, approve: report.approval, approveActive: true },
    recalc,
  );
  expect(read(claude)).toContain('fixture-private');
  expect(read(toml)).toContain('example');
  expect(read(toml)).toContain('other');
  expect(recalc().changes).toEqual([]);
  if (!('backupId' in result)) throw Error();
  const undo = () => rollbackPlan(ctx, result.backupId);
  execute(
    ctx,
    'rollback',
    { apply: true, approve: undo().report.approval, approveActive: true },
    undo,
  );
  expect(read(toml)).toBe(old);
});
it('blocks stale approvals and unexpected local edits before rollback', () => {
  const file = destination(ctx, instructions);
  const recalc = () => compare(ctx, profileData);
  const profileData = profile(instructions);
  const initial = recalc().report;
  put(file, 'changed');
  expect(() =>
    execute(ctx, 'restore', { apply: true, approve: initial.approval }, recalc),
  ).toThrow();
  expect(existsSync(ctx.data)).toBe(false);
  const result = execute(
    ctx,
    'restore',
    { apply: true, approve: recalc().report.approval },
    recalc,
  );
  if (!('backupId' in result)) throw Error();
  put(file, 'later');
  const undo = () => rollbackPlan(ctx, result.backupId);
  expect(() =>
    execute(ctx, 'rollback', { apply: true, approve: undo().report.approval }, undo),
  ).toThrow();
  expect(read(file)).toBe('later');
  const resolved = () => rollbackPlan(ctx, result.backupId, true);
  execute(ctx, 'rollback', { apply: true, approve: resolved().report.approval }, resolved);
  expect(read(file)).toBe('changed');
});
it('rejects tampered checksums and wrong project bindings', () => {
  put(destination(ctx, instructions), 'fixture-private');
  const { backupId } = manualBackup(ctx, '0.1.0');
  expect(backups(ctx)[0]?.count).toBe(1);
  expect(() => reverse({ ...ctx, project: root }, backupId)).toThrow();
  const file = join(ctx.data, backupId + '.json');
  if (process.platform !== 'win32') expect(statSync(file).mode & 0o077).toBe(0);
  put(file, readFileSync(file, 'utf8') + ' ');
  expect(() => reverse(ctx, backupId)).toThrow();
  expect(() => reverse(ctx, '../escape')).toThrow();
});
it('reverts completed writes on a later failure without deleting unrelated files', () => {
  const first = destination(ctx, instructions);
  const second = { ...instructions, agent: 'claude' as const, path: 'project/CLAUDE.md' };
  put(first, 'old');
  put(destination(ctx, second), 'external change');
  const changes = [
    { target: instructions, before: 'old', after: 'new' },
    { target: second, before: null, after: 'new' },
  ];
  const id = save(ctx, changes, 'restore');
  expect(() => commit(ctx, changes, id)).toThrow(/reversed/);
  expect(read(first)).toBe('old');
  expect(read(destination(ctx, second))).toBe('external change');
  expect(reverse(ctx, id)).toHaveLength(2);
});
it('distinguishes unsupported, unmanaged, malformed and manual entries', () => {
  const server: Entry = {
    agent: 'claude',
    scope: 'project',
    kind: 'mcp',
    name: 'docs',
    path: 'project/.mcp.json',
    definition: { transport: 'stdio', command: 'mcp-demo' },
  };
  const file = destination(ctx, server);
  put(file, '{"mcpServers":{"docs":{"command":"server","env":{"KEY":"fixture-private"}}}}');
  expect(compare(ctx, profile(server)).report.rows[0]?.status).toBe('conflicting');
  put(file, 'invalid');
  expect(compare(ctx, profile(server)).report.rows[0]?.status).toBe('unknown');
  const manual = collect(ctx, '0.1.0', {});
  expect(manual.warnings).toContain('partial');
  if (process.platform !== 'win32')
    expect(
      compare(
        ctx,
        profile({ ...server, definition: { transport: 'stdio', command: 'server.exe' } }),
      ).report.rows[0]?.status,
    ).toBe('unsupported');
});
