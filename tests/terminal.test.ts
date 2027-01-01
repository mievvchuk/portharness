import { stripVTControlCharacters } from 'node:util';
import { describe, expect, it } from 'vitest';
import { diagnose } from '../src/core/doctor.js';
import { readManifest, runtimeInfo } from '../src/core/runtime.js';
import { createTerminal } from '../src/ui/terminal.js';

const info = runtimeInfo(readManifest());

describe('terminal output', () => {
  it('uses a gradient only when the terminal supports it', () => {
    const { wordmark } = createTerminal(true, {}, 'darwin', 3);
    expect(wordmark).toContain('38;2;174;137;255');
    expect(wordmark).toContain('38;2;64;217;235');
    expect(stripVTControlCharacters(wordmark)).toBe('PortHarness');
    expect(createTerminal(true, {}, 'linux', 1).wordmark).not.toContain('38;2;');
  });

  it.each([
    [true, { NO_COLOR: '1' }],
    [true, { NO_COLOR: '' }],
    [true, { TERM: 'dumb' }],
    [true, { CI: 'true' }],
    [false, { FORCE_COLOR: '3' }],
  ] as const)('prints plain text for tty=%s and %j', (tty, env) => {
    const output = createTerminal(tty, env, 'linux', 3).info(info);
    expect(output).not.toContain('\x1b');
    expect(output).toContain('PortHarness');
    expect(output).toContain('[PASS] Compatible');
    expect(output).toContain(info.node.required);
  });

  it('aligns ASCII results on a classic Windows console and shows fixes', async () => {
    const terminal = createTerminal(true, {}, 'win32', 0);
    const incompatible = { ...info, node: { ...info.node, compatible: false } };
    const result = await diagnose(
      incompatible,
      async (id) => (id === 'git' ? { error: 'failed' } : { version: '1.0.0' }),
      async () => [],
    );
    const output = terminal.doctor(result);
    expect(output).toContain('[PASS]  Operating system  ' + info.os);
    expect(output).toContain('[FAIL]  Node.js           ' + info.node.version);
    expect(output).toContain('[WARN]  Git               Version check failed');
    expect(output).toContain('Verify the Git installation on PATH.');
    expect(output).toContain('4 passed  /  1 warning  /  1 failed');
    expect(terminal.info(incompatible)).toContain('[FAIL] Incompatible');
  });

  it('uses Unicode when a UTF-8 locale or Windows Terminal is detected', async () => {
    const report = await diagnose(
      info,
      async () => ({ error: 'invalid' }),
      async () => [],
    );
    for (const terminal of [
      createTerminal(true, { LANG: 'en_US.UTF-8' }, 'darwin', 0),
      createTerminal(true, { WT_SESSION: 'present' }, 'win32', 0),
    ]) {
      const output = terminal.doctor(report);
      expect(output).toContain('✓  Operating system');
      expect(output).toContain('!  npm');
      expect(output).toContain('3 warnings');
    }
  });
});
