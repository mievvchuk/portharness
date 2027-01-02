import { join } from 'node:path';
import { lstatSync, unlinkSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { searchDirectories } from '../adapters/paths.js';
import { inventory } from '../inventory/index.js';
import { manifest } from './export.js';
import { configuration, definition, nativeDefinition } from './config.js';
import { check, ProfileError, type Entry, type Profile, type Target } from './model.js';
import { destination, fold, read, guard, type Context } from './paths.js';
import { digest, targetOf, type Change, commit, publish, syncParent, identity } from './storage.js';
import { save, reverse, snapshot } from './backup.js';

type Status =
  | 'missing'
  | 'unchanged'
  | 'modified'
  | 'local-only'
  | 'conflicting'
  | 'unsupported'
  | 'manual'
  | 'unknown';
interface Row extends Target {
  name: string;
  status: Status;
  action: 'CREATE' | 'UPDATE' | 'SKIP' | 'CONFLICT' | 'MANUAL' | 'REMOVE';
  reason: string;
}
export interface Approval {
  apply?: boolean;
  dryRun?: boolean;
  approve?: string;
  approveActive?: boolean;
  acceptChanges?: boolean;
}
function row(entry: Target, name: string, status: Status, reason = ''): Row {
  const action = {
    missing: 'CREATE',
    modified: 'UPDATE',
    unchanged: 'SKIP',
    'local-only': 'SKIP',
    unknown: 'CONFLICT',
    conflicting: 'CONFLICT',
    unsupported: 'MANUAL',
    manual: 'MANUAL',
  } as const;
  return { ...targetOf(entry), name, status, action: action[status], reason };
}
function plan(ctx: Context, source: string, rows: Row[], changes: Change[], warnings: string[]) {
  const approval = digest(
    JSON.stringify([
      source,
      rows,
      changes.map((c) => [
        destination(ctx, c.target),
        identity(destination(ctx, c.target)),
        c.before,
        c.after,
      ]),
      warnings,
    ]),
  ).slice(0, 24);
  const active = changes.some((c) => c.target.kind !== 'instructions');
  return { changes, report: { approval, active, backupFiles: changes.length, rows, warnings } };
}

function available(ctx: Context, name: string) {
  const names = process.platform === 'win32' ? [name, name + '.exe', name + '.cmd'] : [name];
  return searchDirectories(ctx.env.PATH ?? '', process.platform, ctx.project)
    .slice(0, 128)
    .some((dir) => names.some((n) => lstatSync(join(dir, n), { throwIfNoEntry: false })?.isFile()));
}

export function compare(ctx: Context, p: Profile) {
  const rows: Row[] = [];
  const warnings = [...p.warnings];
  const changes = new Map<string, Change>();
  const local: Entry[] = [];
  for (const agent of p.agents)
    if (!available(ctx, agent.id)) warnings.push('Check ' + agent.id + ' installation on PATH.');
  const configs = new Map<string, ReturnType<typeof configuration>>();
  const files = new Map<string, string | null>();
  const seen = new Set<string>();
  const key = (file: string, e: Entry) => fold(file) + (e.kind === 'mcp' ? '/' + fold(e.name) : '');
  for (const agent of p.agents) {
    for (const scope of p.scopes) {
      const inv = inventory(
        p.portharnessVersion,
        { agent: agent.id, scope },
        undefined,
        undefined,
        ctx,
      );
      warnings.push(...inv.warnings);
      for (const item of inv.items) {
        if (item.kind === 'mcp' && item.local) {
          warnings.push('Local Claude MCP definitions require manual review.');
          continue;
        }
        try {
          const entry = manifest(item);
          destination(ctx, entry);
          local.push(entry);
        } catch {
          warnings.push('Unsupported local entry.');
        }
      }
    }
  }
  for (const entry of p.components) {
    const { name, agent, manual, definition: d, kind } = entry;
    const result = (status: Status, reason = '') => rows.push(row(entry, name, status, reason));
    try {
      const file = destination(ctx, entry);
      const id = key(file, entry);
      if (seen.has(id)) {
        result('conflicting', 'Duplicate destination');
        continue;
      }
      seen.add(id);

      if (manual) {
        result(
          manual === 'unsupported' || manual === 'platform'
            ? 'unsupported'
            : manual === 'conflict'
              ? 'conflicting'
              : 'manual',
          manual,
        );
        continue;
      }
      if (
        local.some(
          (other) =>
            other.agent === agent &&
            other.kind === kind &&
            kind !== 'instructions' &&
            fold(other.name) === fold(name) &&
            destination(ctx, other) !== file,
        )
      ) {
        result('conflicting', 'Name used at another location');
        continue;
      }
      if (!files.has(file)) files.set(file, read(file));
      const before = files.get(file) ?? null;
      let after = entry.content;
      let missing = before === null;
      if (d) {
        if (d.command && /\.(cmd|exe|bat|ps1)$/i.test(d.command) && process.platform !== 'win32') {
          result('unsupported', 'Windows command');
          continue;
        }
        if (d.command && !available(ctx, d.command))
          warnings.push('Check executable availability for ' + name + '.');
        let config = configs.get(file);
        if (!config) {
          config = configuration(before, agent);
          configs.set(file, config);
        }
        const { servers, serialize } = config;
        if (Object.keys(servers).some((n) => n !== name && fold(n) === fold(name))) {
          result('conflicting', 'Name collision');
          continue;
        }
        missing = !Object.hasOwn(servers, name);
        if (!missing) {
          const old = definition(servers[name], agent);
          if (!old) {
            result('conflicting', 'Unmanaged local fields');
            continue;
          }
          if (isDeepStrictEqual(old, definition(nativeDefinition(d, agent), agent))) {
            result('unchanged');
            continue;
          }
        }
        servers[name] = nativeDefinition(d, agent);
        after = serialize();
      } else if (before?.replaceAll('\r\n', '\n') === after?.replaceAll('\r\n', '\n')) {
        result('unchanged');
        continue;
      }
      check(after);
      changes.set(file, { target: targetOf(entry), before, after });
      result(missing ? 'missing' : 'modified');
    } catch {
      result('unknown', 'Check path, access or configuration');
    }
  }
  for (const entry of local) {
    if (!seen.has(key(destination(ctx, entry), entry)))
      rows.push(row(entry, entry.name, 'local-only'));
  }
  if (p.os !== process.platform) warnings.push('Review platform compatibility.');
  if (p.requiredEnv.length) warnings.push('Configure required environment variables manually.');
  return plan(ctx, JSON.stringify(p), rows, [...changes.values()], [...new Set(warnings)]);
}

export function rollbackPlan(ctx: Context, id: string, accept = false) {
  const files = reverse(ctx, id);
  const rows = files.map(({ target, before, after, conflict }) => {
    if (conflict && !accept) return row(target, 'file', 'conflicting', 'Changed after backup');
    const r = row(
      target,
      'file',
      before === after ? 'unchanged' : before === null ? 'missing' : 'modified',
      conflict ? 'Explicitly replace local edits' : '',
    );
    if (after === null && before !== null) r.action = 'REMOVE';
    return r;
  });
  return plan(
    ctx,
    id,
    rows,
    files.filter((f) => f.before !== f.after),
    [],
  );
}

export function execute(
  ctx: Context,
  operation: 'restore' | 'rollback',
  options: Approval,
  recalculate: () => ReturnType<typeof plan>,
) {
  check(!(options.apply && options.dryRun), 'Choose either --apply or --dry-run.');
  const { changes, report } = recalculate();
  if (!options.apply) return { ...report, applied: false };
  check(!report.rows.some((r) => r.action === 'CONFLICT'), 'Resolve conflicts before applying.');
  if (!changes.length) return { ...report, applied: false };
  check(
    options.approve === report.approval,
    'Review the current preview and pass --approve <plan-id>.',
  );
  check(!report.active || options.approveActive, 'Review active files and pass --approve-active.');
  const marker = join(ctx.data, 'active.lock');
  check(!guard(marker), 'Active or interrupted operation. See docs/recovery.md.');
  const backupId = save(ctx, changes, operation);
  syncParent(marker);
  // The exclusive marker remains after interruption. Its ID identifies the durable undo record.
  publish(marker, backupId);
  syncParent(marker);
  function verify() {
    check(read(marker, 64) === backupId, 'Operation marker changed.');
  }
  verify();
  check(recalculate().report.approval === report.approval, 'Plan changed. Review a new preview.');
  snapshot(ctx, backupId);
  commit(ctx, changes, backupId, verify);
  try {
    verify();
    unlinkSync(marker);
    syncParent(marker);
  } catch {
    throw new ProfileError('Files written. Verify operation state and backup ' + backupId + '.');
  }
  return { ...report, backupId, applied: true };
}
