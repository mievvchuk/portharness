import { dirname, join, parse } from 'node:path';
import { directories, present } from './files.js';
import type { Instruction, Source, Warn } from './model.js';

export function ancestors(cwd: string, root: string, warn: Warn) {
  const chain: string[] = [];
  for (let dir = cwd; ; dir = dirname(dir)) {
    chain.push(dir);
    if (dir === root) break;
    if (chain.length === 24 || dir === dirname(dir)) {
      warn('Project ancestor limit reached.');
      break;
    }
  }
  return chain.reverse();
}

const excluded = new Set(['node_modules', 'vendor', 'dist', 'build', 'coverage', 'target']);
export function nested(root: string, chain: string[], warn: Warn) {
  const paths = new Set(chain);
  const queue = [{ dir: root, depth: 0 }];
  for (const { dir, depth } of queue) {
    if (dir === parse(dir).root) {
      warn('Skipped filesystem root traversal.');
      break;
    }
    for (const name of directories(dir, warn, 1024)) {
      if (excluded.has(name)) continue;
      const child = join(dir, name);
      if (paths.size >= 128) {
        warn('Project directory limit reached.');
        return paths;
      }
      if (depth >= 5) {
        warn('Project depth limit reached.');
        continue;
      }
      paths.add(child);
      queue.push({ dir: child, depth: depth + 1 });
    }
  }
  return paths;
}

export function instruction(file: string, source: Source, warn: Warn): Instruction[] {
  return present(file, warn)
    ? [{ ...source, kind: 'instructions', name: parse(file).base, valid: true, conflict: false }]
    : [];
}
