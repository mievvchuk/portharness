import { mkdtempSync, realpathSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { runCli } from '../src/commands/program.js';
import { context } from '../src/profile/paths.js';

const fixture = vi.hoisted(() => ({ dir: '' }));
vi.mock('../src/profile/paths.js', async (original) => {
  const paths = await original<typeof import('../src/profile/paths.js')>();
  return { ...paths, context: () => paths.context(join(fixture.dir, 'home'), fixture.dir, {}) };
});
vi.mock('../src/adapters/agents.js', () => ({
  discoverAgent: async () => ({ version: '1.2.3' }),
  discoverAgents: vi.fn(),
}));
afterEach(() => {
  vi.restoreAllMocks();
  if (fixture.dir) rmSync(fixture.dir, { recursive: true, force: true });
});
it('distinguishes preview, confirmation, application, drift and safe validation errors', async () => {
  fixture.dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'ph-actions-')));
  const { project } = context();
  const path = join(project, 'review.json');
  const target = join(project, 'AGENTS.md');
  writeFileSync(target, 'Review this project.');
  writeFileSync(
    join(project, '.mcp.json'),
    JSON.stringify({ mcpServers: { docs: { type: 'http', url: 'https://example.org/mcp' } } }),
  );
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  async function run(args: string[], status = 0) {
    out.mockClear();
    err.mockClear();
    expect(await runCli(args)).toBe(status);
    const text = String(out.mock.calls.at(-1)?.[0] ?? '');
    expect(text).not.toContain(String.fromCharCode(27));
    if (status) {
      expect(text).toBe('');
      expect(err).toHaveBeenCalled();
    }
    return text;
  }
  expect(await run(['export', '--output', path, '--include-instructions'])).toContain(
    'Profile created',
  );
  expect(String(err.mock.calls[0]?.[0])).toContain('Warning');
  expect(readFileSync(path, 'utf8')).toContain('1.2.3');
  expect(await run(['profile', 'validate', path])).toContain('Valid profile');
  writeFileSync(target, 'Local change.');
  expect(await run(['diff', path])).toContain('modified');
  const preview = await run(['restore', path]);
  expect(preview).toContain('Preview');
  expect(preview).toContain('UPDATE');
  expect(preview).toContain('SKIP');
  await run(['restore', path, '--dry-run', '--apply'], 2);
  await run(['restore', path, '--apply'], 1);
  expect(readFileSync(target, 'utf8')).toBe('Local change.');
  const { approval } = JSON.parse(await run(['restore', path, '--json']));
  const applied = JSON.parse(
    await run(['restore', path, '--apply', '--approve', approval, '--json']),
  );
  expect(applied.applied).toBe(true);
  expect(await run(['backup', 'list'])).toContain(applied.backupId);
  expect(await run(['backup'])).toContain('2 files');
  writeFileSync(target, 'Post-restore change.');
  expect(await run(['rollback', applied.backupId])).toContain('CONFLICT');
  writeFileSync(path, '{"credential":"fixture-private"}');
  await run(['profile', 'validate', path, '--json'], 1);
  expect(String(err.mock.calls.at(-1)?.[0])).not.toContain('fixture-private');
});
