import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'smol-toml';
import { expect, it } from 'vitest';

const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));
it('migrates a reviewed project through the CLI and reverses exactly the approved changes', () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'ph-migrate-')));
  const src = join(root, 'source'),
    dst = join(root, 'new tree Ω');
  const profile = join(root, 'sample.json');
  function put(dir: string, name: string, content: string) {
    const file = join(dir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  function run(dir: string, args: string[], code = 0) {
    const home = dir + '-home';
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), entry, ...args, '--json'],
      {
        cwd: dir,
        timeout: 15000,
        encoding: 'utf8',
        env: {
          HOME: home,
          USERPROFILE: home,
          CODEX_HOME: join(home, 'custom'),
          CLAUDE_CONFIG_DIR: join(home, 'settings'),
          PATH: '',
          SystemRoot: process.env.SystemRoot,
          NO_COLOR: '1',
          TEMP: root,
          TMP: root,
        },
      },
    );
    expect(status, stderr).toBe(code);
    expect(stdout + stderr).not.toContain('fixture-private');
    expect(stdout).not.toContain(String.fromCharCode(27));
    if (code) {
      expect(stdout).toBe('');
      return null;
    }
    return JSON.parse(stdout);
  }
  try {
    put(src, 'AGENTS.md', 'Review tests first.');
    put(src, '.claude/skills/review/SKILL.md', '---\nname: review\n---\nReview tests.');
    put(
      src,
      '.mcp.json',
      JSON.stringify({
        mcpServers: {
          docs: { type: 'http', url: 'https://example.org/mcp' },
          local: { command: 'mcp-example', env: { ACCESS_TOKEN: '$' + '{EXAMPLE_TOKEN}' } },
          private: { command: 'private', env: { KEY: 'fixture-private' } },
        },
      }),
    );
    put(
      src + '-home',
      'custom/config.toml',
      '[mcp_servers.search]\nurl="https://example.org/mcp"\nbearer_token_env_var="SEARCH_KEY"\nenabled=false\n',
    );
    mkdirSync(dst);
    const data = run(src, [
      'export',
      '--output',
      profile,
      '--include-skills',
      '--include-instructions',
    ]);
    expect(data).toMatchObject({ created: true, count: 6, manual: 1 });
    expect(readFileSync(profile, 'utf8')).not.toContain('fixture-private');
    run(src, ['export', '--output', profile], 1);
    expect(run(dst, ['profile', 'validate', profile]).valid).toBe(true);
    expect(
      run(dst, ['diff', profile]).rows.filter((r: { status: string }) => r.status === 'missing'),
    ).toHaveLength(5);
    const snapshot = () =>
      readdirSync(root, { recursive: true })
        .filter((f) => !String(f).includes('tsx-'))
        .sort();
    const before = snapshot();
    const plan = run(dst, ['restore', profile, '--dry-run']);
    expect(plan.applied).toBe(false);
    expect(snapshot()).toEqual(before);
    const apply = ['restore', profile, '--apply', '--approve', plan.approval];
    run(dst, apply, 1);
    expect(readdirSync(dst)).toEqual([]);
    const result = run(dst, [...apply, '--approve-active']);
    expect(result.applied).toBe(true);
    expect(readFileSync(join(dst, 'AGENTS.md'), 'utf8')).toBe('Review tests first.');
    expect(readFileSync(join(dst, '.mcp.json'), 'utf8')).toContain('$' + '{EXAMPLE_TOKEN}');
    expect(parse(readFileSync(join(dst + '-home', 'custom/config.toml'), 'utf8'))).toMatchObject({
      mcp_servers: { search: { enabled: false } },
    });
    expect(run(dst, [...apply, '--approve-active']).backupFiles).toBe(0);
    expect(run(dst, ['backup', 'list']).backups).toHaveLength(1);
    const undo = ['rollback', result.backupId];
    const preview = run(dst, undo);
    expect(
      run(dst, [...undo, '--apply', '--approve', preview.approval, '--approve-active']).applied,
    ).toBe(true);
    expect(existsSync(join(dst, 'AGENTS.md'))).toBe(false);
    expect(existsSync(join(dst, '.mcp.json'))).toBe(false);
    expect(run(dst, ['backup']).count).toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 90000);
