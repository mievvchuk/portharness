import { join } from 'node:path';
import { lstatSync, opendirSync } from 'node:fs';
import { inventory } from '../inventory/index.js';
import { manifest } from './export.js';
import { check, json, type Target } from './model.js';
import { destination, fold, guard, read, type Context } from './paths.js';
import { checksum, digest, publish, targetOf, type Change, type State } from './storage.js';

const max = 24 * 1024 * 1024;
const idPattern = /^[0-9a-f]{64}$/;
interface Snapshot {
  createdAt: string;
  operation: 'restore' | 'backup' | 'rollback';
  files: { target: Target; binding: string; original: State; before: State; after: State }[];
}
function location(ctx: Context, id: string) {
  check(idPattern.test(id), 'Invalid backup ID.');
  return join(ctx.data, id + '.json');
}
function protect(ctx: Context) {
  const stat = lstatSync(ctx.data);
  check(
    stat.isDirectory() &&
      !stat.isSymbolicLink() &&
      (process.platform === 'win32' ||
        ((stat.mode & 0o077) === 0 && stat.uid === process.getuid?.())),
    'Backup directory must be private.',
  );
}
export function save(ctx: Context, changes: Change[], operation: Snapshot['operation']) {
  check(changes.length <= 256, 'Too many backup entries.');
  const snapshot: Snapshot = {
    createdAt: new Date().toISOString(),
    operation,
    files: changes.map(({ target, before, after }) => ({
      target: targetOf(target),
      binding: digest(destination(ctx, target)),
      original: before,
      before: checksum(before),
      after: checksum(after),
    })),
  };
  const text = JSON.stringify(snapshot);
  check(Buffer.byteLength(text) <= max, 'Backup size limit exceeded.');
  const id = digest(text);
  const file = location(ctx, id);
  guard(file, true);
  protect(ctx);
  publish(file, text);
  check(read(file, max) === text, 'Backup verification failed.');
  return id;
}
function snapshot(ctx: Context, id: string) {
  const file = location(ctx, id);
  const text = read(file, max);
  check(text && digest(text) === id, 'Missing or damaged backup.');
  protect(ctx);
  const data = json(text) as Snapshot;
  check(
    ['backup', 'restore', 'rollback'].includes(data.operation) &&
      new Date(data.createdAt).toISOString() === data.createdAt &&
      Array.isArray(data.files) &&
      data.files.length <= 256,
  );
  return data;
}
export function backups(ctx: Context) {
  if (!lstatSync(ctx.data, { throwIfNoEntry: false })) return [];
  guard(join(ctx.data, 'check'));
  protect(ctx);
  const dir = opendirSync(ctx.data);
  const result = [];
  try {
    for (let i = 0; ; i++) {
      const entry = dir.readSync();
      if (!entry) break;
      check(i < 512, 'Backup list limit exceeded.');
      const id = entry.name.slice(0, -5);
      if (!entry.name.endsWith('.json') || !idPattern.test(id)) continue;
      const { createdAt, operation, files } = snapshot(ctx, id);
      result.push({ id, createdAt, operation, count: files.length });
    }
  } finally {
    dir.closeSync();
  }
  return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export function manualBackup(ctx: Context, version: string) {
  const report = inventory(version, {}, undefined, undefined, ctx);
  const files = new Map<string, Change>();
  for (const item of report.items) {
    const target = targetOf(
      item.kind === 'mcp' && item.local
        ? { agent: 'claude', scope: 'user', path: 'state/.claude.json', kind: 'mcp' }
        : manifest(item),
    );
    const file = destination(ctx, target);
    if (files.has(file)) continue;
    const before = read(file);
    check(before !== null);
    files.set(file, { target, before, after: before });
  }
  const changes = [...files.values()];
  return { backupId: save(ctx, changes, 'backup'), count: files.size, complete: report.complete };
}
export function reverse(ctx: Context, id: string) {
  const data = snapshot(ctx, id);
  const seen = new Set<string>();
  return data.files.map(({ target, binding, original, before, after }) => {
    const file = destination(ctx, target);
    check(
      digest(file) === binding && !seen.has(fold(file)),
      'Backup belongs to another destination.',
    );
    seen.add(fold(file));
    check(
      (original === null || typeof original === 'string') &&
        checksum(original) === before &&
        (after === null || idPattern.test(after)),
      'Backup checksum mismatch.',
    );
    const current = read(file);
    return {
      target: targetOf(target),
      before: current,
      after: original,
      conflict: current !== original && checksum(current) !== after,
    };
  });
}
