import { readFileSync } from 'node:fs';
import { machine } from 'node:os';

export interface Manifest {
  version: string;
  engines: { node: string };
}

export function readManifest(): Manifest {
  return JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  ) as Manifest;
}

// The manifest lists Node.js lines as a union of ^major.minor.patch ranges.
export function supportsNode(version: string, range: string): boolean {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
  const [major, minor = 0, patch = 0] = version.split('.').map(Number);
  return range.split('||').some((part) => {
    const match = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(part.trim());
    if (!match) throw new Error('Unsupported Node.js engine range');
    return (
      major === Number(match[1]) &&
      (minor > Number(match[2]) || (minor === Number(match[2]) && patch >= Number(match[3])))
    );
  });
}

const systems = new Map([
  ['darwin', 'macOS'],
  ['linux', 'Linux'],
  ['win32', 'Windows'],
]);

export function runtimeInfo(manifest: Manifest) {
  return {
    version: manifest.version,
    os: systems.get(process.platform) ?? process.platform,
    architecture: machine(),
    node: {
      version: process.versions.node,
      required: manifest.engines.node,
      compatible: supportsNode(process.versions.node, manifest.engines.node),
    },
  };
}

export type RuntimeInfo = ReturnType<typeof runtimeInfo>;
