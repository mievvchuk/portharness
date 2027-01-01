import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { posix, win32 } from 'node:path';
import { excluded } from './paths.js';

interface PackageLayout {
  id: string;
  packageName: string;
  entries: readonly string[];
}

// Only package metadata in a recognized global layout is eligible for reading.
// Neither a wrapper's contents nor a manifest-provided command is ever executed.
export function packageEntry(adapter: PackageLayout, root: string, project: string) {
  const { join, sep } = process.platform === 'win32' ? win32 : posix;
  const manifest = join(root, 'package.json');
  const metadata = lstatSync(manifest, { throwIfNoEntry: false });
  if (
    !metadata?.isFile() ||
    metadata.size > 65536 ||
    excluded(realpathSync(manifest), project, process.platform)
  ) {
    return;
  }
  const canonicalRoot = realpathSync(root);
  if (!canonicalRoot.endsWith(sep + join('node_modules', adapter.packageName))) return;
  let pkg: { name?: unknown; bin?: Record<string, unknown> } | null;
  try {
    pkg = JSON.parse(readFileSync(manifest, 'utf8'));
  } catch {
    return;
  }
  const bin = pkg?.bin?.[adapter.id];
  if (pkg?.name !== adapter.packageName || typeof bin !== 'string') return;
  const entry = adapter.entries.find((value) => bin === value || bin === './' + value);
  if (!entry) return;
  const file = join(root, entry);
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
  const resolved = realpathSync(file);
  if (excluded(resolved, project, process.platform) || resolved !== join(canonicalRoot, entry)) {
    return;
  }
  return resolved;
}
