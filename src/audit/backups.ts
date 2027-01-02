import { lstatSync, opendirSync } from 'node:fs';
import { join } from 'node:path';
import { privateMode, idPattern, snapshot } from '../profile/backup.js';
import { ProfileError } from '../profile/model.js';
import { digest } from '../profile/storage.js';
import { destination, guard, read, type Context } from '../profile/paths.js';
import type { Emit } from './rules.js';

export function auditBackups(ctx: Context, report: (reference: string) => Emit) {
  const storage = report('storage');
  try {
    guard(join(ctx.data, 'active.lock'));
    if (!lstatSync(ctx.data, { throwIfNoEntry: false })) return 0;
    if (process.platform === 'win32') storage('backup.acl', true);
    else if (!privateMode(ctx.data)) storage('backup.permissions');
    const names: string[] = [];
    const dir = opendirSync(ctx.data);
    try {
      for (;;) {
        const entry = dir.readSync();
        if (!entry) break;
        if (names.length >= 512) {
          storage('scan.incomplete', true);
          return 0;
        }
        names.push(entry.name);
      }
    } finally {
      dir.closeSync();
    }
    let budget = 96 * 1024 * 1024;
    let count = 0;
    for (const name of names.sort()) {
      const emit = report('entry-' + ++count);
      const file = join(ctx.data, name);
      try {
        const stat = lstatSync(file);
        if (stat.isSymbolicLink()) {
          emit('scan.link', true);
          continue;
        }
        if (!stat.isFile() || stat.nlink !== 1) {
          emit('backup.extra', true);
          continue;
        }
        if (!privateMode(file)) emit('backup.permissions');
        if (name === 'active.lock') {
          emit('backup.pending', true);
          const id = read(file, 64);
          if (!id || !idPattern.test(id)) emit('backup.invalid', true);
          else if (!names.includes(id + '.json')) emit('backup.missing', true);
          continue;
        }
        const id = name.slice(0, -5);
        if (!idPattern.test(id) || !name.endsWith('.json')) {
          emit(name.startsWith('.ph-') ? 'backup.pending' : 'backup.extra', true);
          continue;
        }
        budget -= stat.size;
        if (budget < 0) {
          emit('scan.incomplete', true);
          break;
        }
        const data = snapshot(ctx, id, true);
        for (const { target, binding } of data.files) {
          try {
            const path = destination(ctx, target);
            if (digest(path) !== binding) {
              emit('backup.destination', true);
              break;
            }
            guard(path);
          } catch {
            emit('backup.destination', true);
            break;
          }
        }
      } catch (error) {
        emit(
          error instanceof ProfileError && /checksum|damaged/.test(error.message)
            ? 'backup.integrity'
            : 'backup.invalid',
          true,
        );
      }
    }
    return count;
  } catch {
    storage('scan.incomplete', true);
    return 0;
  }
}
