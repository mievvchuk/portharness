import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  fstatSync,
  lstatSync,
  linkSync,
  openSync,
  renameSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { check, ProfileError, type Target } from './model.js';
import { destination, fold, guard, read, type Context } from './paths.js';

export function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
export type State = string | null;
export interface Change {
  target: Target;
  before: State;
  after: State;
}
export function checksum(value: State) {
  return value === null ? null : digest(value);
}
export function targetOf({ agent, scope, kind, path }: Target) {
  return { agent, scope, kind, path };
}

// Windows ignores POSIX mode bits. Restrict the empty file before writing any bytes.
function protectWindows(file: string) {
  const root = process.env.SystemRoot;
  check(root && /^[A-Za-z]:[\\/]/.test(root), 'Windows system directory unavailable.');
  const cwd = join(root, 'System32');
  const options = {
    cwd,
    windowsHide: true,
    timeout: 5000,
    encoding: 'utf8' as const,
    stdio: 'pipe' as const,
  };
  const identity = execFileSync(join(cwd, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], options);
  const sid = /S-1-[0-9-]+/.exec(identity)?.[0];
  check(sid, 'Windows account unavailable.');
  execFileSync(
    join(cwd, 'icacls.exe'),
    [file, '/inheritance:r', '/grant:r', '*' + sid + ':F', '/Q'],
    options,
  );
}

function guardParent(file: string) {
  return fold(realpathSync.native(dirname(file))) === fold(dirname(file));
}
// Publish a complete sibling file. Creation uses an exclusive hard link.
export function publish(file: string, data: string, previous: State = null) {
  const tmp = join(dirname(file), '.ph-' + randomUUID());
  check(guard(file) === (previous !== null), 'Destination already exists or changed.');
  const original = identity(file);
  const fd = openSync(tmp, 'wx', 0o600);
  const initial = fstatSync(fd);
  function sameFile() {
    const current = lstatSync(tmp, { throwIfNoEntry: false });
    return current && current.ino === initial.ino && current.dev === initial.dev;
  }
  try {
    try {
      check(guard(tmp) && sameFile(), 'Unsafe temporary file.');
      if (process.platform === 'win32') protectWindows(tmp);
      writeFileSync(fd, data);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    check(
      guard(tmp) && sameFile() && read(file) === previous && identity(file) === original,
      'Destination changed. Review a new plan.',
    );
    if (previous === null) linkSync(tmp, file);
    else renameSync(tmp, file);
  } finally {
    try {
      if (sameFile() && guardParent(tmp)) unlinkSync(tmp);
    } catch {
      /* A successful rename consumes the temporary file. */
    }
  }
}
export function identity(file: string) {
  const stat = lstatSync(file, { bigint: true, throwIfNoEntry: false });
  return stat
    ? [stat.dev, stat.ino, stat.mode, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
    : null;
}
export function replace(ctx: Context, change: Change) {
  const file = destination(ctx, change.target);
  guard(file, true);
  check(read(file) === change.before, 'Destination changed. Review a new plan.');
  if (change.after === null) unlinkSync(file);
  else publish(file, change.after, change.before);
}
export function syncParent(file: string) {
  if (process.platform === 'win32') return;
  const fd = openSync(dirname(file), 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

export function commit(ctx: Context, changes: Change[], backupId: string, verify = () => {}) {
  const done: { change: Change; written: string | null }[] = [];
  const originals = changes.map((c) => identity(destination(ctx, c.target)));
  try {
    for (const [index, change] of changes.entries()) {
      verify();
      const path = destination(ctx, change.target);
      check(identity(path) === originals[index]);
      replace(ctx, change);
      done.push({ change, written: identity(path) });
      syncParent(destination(ctx, change.target));
      check(read(destination(ctx, change.target)) === change.after);
    }
  } catch {
    const completed = done.length;
    let recovered = true;
    for (const { change, written } of done.reverse()) {
      try {
        check(identity(destination(ctx, change.target)) === written);
        replace(ctx, { target: change.target, before: change.after, after: change.before });
        syncParent(destination(ctx, change.target));
        check(read(destination(ctx, change.target)) === change.before);
      } catch {
        recovered = false;
      }
    }
    throw new ProfileError(
      'Write failed after ' +
        completed +
        ' completed operations. ' +
        (recovered ? 'Completed writes reversed.' : 'Recovery incomplete.') +
        ' Backup ' +
        backupId +
        '.',
    );
  }
}
