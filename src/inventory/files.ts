import { unsafeLabel, containsSecret } from '../core/secrets.js';
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  opendirSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { dirname, parse, relative, sep } from 'node:path';
import { isLocal } from '../adapters/paths.js';
import type { Warn } from './model.js';

export function safeName(name: string) {
  return /^[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,63}$/u.test(name) &&
    !unsafeLabel(name) &&
    !['__proto__', 'constructor', 'prototype'].includes(name)
    ? name
    : '[redacted]';
}

export function display(file: string, root: string, label: string, absolute: boolean) {
  const base = absolute ? parse(file).root : root;
  const segments = relative(base, file)
    .split(sep)
    .map((part) => {
      const plain = part.replace(/^\./, '');
      return unsafeLabel(part) ||
        containsSecret(part) ||
        /[\p{C}\p{Zl}\p{Zp}$\x60@=:]/u.test(part) ||
        plain.length > 96
        ? '[redacted]'
        : part;
    });
  return absolute ? base + segments.join(sep) : [label, ...segments].join('/');
}

// Never descend through links, including intermediate components.
export function present(file: string, warn: Warn, directory = false) {
  try {
    if (!isLocal(file, process.platform)) throw Error();
    const parents: string[] = [];
    for (let p = file; dirname(p) !== p; p = dirname(p)) parents.push(p);
    for (const path of parents.reverse()) {
      const info = lstatSync(path, { throwIfNoEntry: false });
      if (!info) return false;
      if (
        info.isSymbolicLink() ||
        (process.platform === 'win32' &&
          realpathSync.native(path).toUpperCase() !== path.toUpperCase())
      ) {
        warn('Skipped a symbolic link.');
        return false;
      }
      if (path === file && !directory ? !info.isFile() : !info.isDirectory()) throw Error();
    }
    return true;
  } catch {
    warn('Location inaccessible or unsupported.');
    return false;
  }
}

export function readText(file: string, warn: Warn, limit = 1024 * 1024, prefix = false) {
  if (!present(file, warn)) return;
  try {
    const fd = openSync(
      file,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1 || (!prefix && stat.size > limit)) throw Error();
      const buffer = Buffer.alloc(Math.min(stat.size, limit));
      let n = 0;
      while (n < buffer.length) {
        const count = readSync(fd, buffer, n, buffer.length - n, null);
        if (!count) throw Error();
        n += count;
      }
      const current = lstatSync(file);
      if (
        current.ino !== stat.ino ||
        current.dev !== stat.dev ||
        current.size !== stat.size ||
        current.mtimeMs !== stat.mtimeMs ||
        !present(file, warn)
      )
        throw Error();
      return buffer.toString('utf8');
    } finally {
      closeSync(fd);
    }
  } catch {
    warn('File unreadable, linked or over the size limit.');
    return;
  }
}

export function directories(root: string, warn: Warn, limit: number, skillRoot = false) {
  if (!present(root, warn, true)) return [];
  const entries: string[] = [];
  try {
    const dir = opendirSync(root);
    try {
      for (let i = 0; ; i++) {
        const entry = dir.readSync();
        if (!entry) break;
        if (i === limit) {
          warn('Directory entry limit reached.');
          return [];
        }
        if (entry.name.startsWith('.')) continue;
        if (entry.isSymbolicLink()) {
          if (skillRoot) warn('Skipped a symbolic link.');
          continue;
        }
        if (entry.isDirectory()) entries.push(entry.name);
      }
    } finally {
      dir.closeSync();
    }
  } catch {
    warn('Cannot enumerate directory.');
    return [];
  }
  return entries.sort();
}
