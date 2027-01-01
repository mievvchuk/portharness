import { machine } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { diagnose } from '../src/core/doctor.js';
import { readManifest, runtimeInfo, supportsNode } from '../src/core/runtime.js';

const manifest = readManifest();

describe('runtime compatibility', () => {
  it.each([
    ['22.12.9', false],
    ['22.13.0', true],
    ['22.14.0', true],
    ['23.0.0', false],
    ['24.0.0', true],
    ['25.3.0', false],
    ['26.0.1', true],
    ['26.1.0-rc.1', false],
    ['28.0.0', false],
  ] as const)('checks Node.js %s against the package engines', (version, expected) => {
    expect(supportsNode(version, manifest.engines.node)).toBe(expected);
  });

  it('compares patch versions and detects unsupported manifest syntax', () => {
    expect(supportsNode('22.13.1', '^22.13.2')).toBe(false);
    expect(() => supportsNode('22.13.1', '>=22')).toThrow('engine range');
  });

  it('limits info to package metadata and runtime facts', () => {
    expect(runtimeInfo(manifest)).toEqual({
      version: manifest.version,
      os: expect.any(String),
      architecture: machine(),
      node: { version: process.versions.node, required: manifest.engines.node, compatible: true },
    });
  });

  it('uses the platform identifier on systems outside the CI matrix', () => {
    vi.stubGlobal('process', Object.create(process, { platform: { value: 'freebsd' } }));
    try {
      expect(runtimeInfo(manifest).os).toBe('freebsd');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('doctor checks', () => {
  it('classifies checks and counts each status independently', async () => {
    const info = runtimeInfo(manifest);
    const report = await diagnose(
      info,
      async (id) => {
        if (id === 'git') return { error: 'timeout' };
        if (id === 'python') return { error: 'denied' };
        return { version: '10.0.0' };
      },
      async () => [],
    );
    expect(report.version).toBe(manifest.version);
    expect(report.summary).toEqual({ passed: 4, warning: 2, failed: 0 });
    expect(report.checks).toMatchObject([
      { id: 'os', category: 'informational', status: 'passed', message: info.os },
      {
        id: 'architecture',
        category: 'informational',
        status: 'passed',
        message: info.architecture,
      },
      { id: 'node', category: 'required', status: 'passed', version: info.node.version },
      { id: 'npm', category: 'recommended', status: 'passed', version: '10.0.0' },
      {
        id: 'git',
        status: 'warning',
        message: 'Version check timed out',
        resolution: expect.any(String),
      },
      {
        id: 'python',
        status: 'warning',
        message: 'Permission denied',
        resolution: expect.any(String),
      },
    ]);
  });
});
