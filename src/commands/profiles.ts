import { Option, type Command } from 'commander';
import { resolve } from 'node:path';
import { backups, manualBackup } from '../profile/backup.js';
import { collect, detectVersions, type ExportOptions } from '../profile/export.js';
import { check, ProfileError } from '../profile/model.js';
import { context } from '../profile/paths.js';
import { compare, execute, rollbackPlan, type Approval } from '../profile/plan.js';
import { publish } from '../profile/storage.js';
import { limit, load } from '../profile/validate.js';
import type { createTerminal } from '../ui/terminal.js';

type Flags = Approval & { json?: boolean };
export function registerProfiles(
  program: Command,
  version: string,
  report: (text: string, status: number) => void,
  terminal: ReturnType<typeof createTerminal>,
) {
  function output(flags: Flags, title: string, data: object, lines: string[]) {
    report(flags.json ? JSON.stringify(data) : terminal.profile(version, title, lines), 0);
  }
  function json(c: Command) {
    return c.option('--json', 'Print a machine-readable report');
  }
  json(
    program.command('export').description('Create a portable profile without replacing any file'),
  )
    .option('--output <file>', 'New profile filename', 'portharness.json')
    .addOption(new Option('--agent <id>').choices(['claude', 'codex']))
    .addOption(new Option('--scope <scope>').choices(['user', 'project']))
    .option('--include-instructions', 'Include reviewed instructions that may contain private text')
    .option('--include-skills', 'Include reviewed SKILL.md files that may contain private text')
    .action(async (o: ExportOptions & { output: string }) => {
      if (o.includeInstructions || o.includeSkills)
        process.stderr.write(
          'Warning: Only include reviewed text. Secret detection is incomplete. Review the profile before sharing.\n',
        );
      const p = await detectVersions(collect(context(), version, o));
      const text = JSON.stringify(p, null, 2) + '\n';
      check(Buffer.byteLength(text) <= limit, 'Profile too large. Narrow the export.');
      check(!/^[\\/]{2}/.test(o.output), 'Network paths are unsupported.');
      const file = resolve(o.output);
      check(
        !/(?:^|[\\/])(?:\.portharness|\.git|\.mcp\.json|\.claude\.json|SKILL\.md|CLAUDE(?:\.local)?\.md|AGENTS(?:\.override)?\.md|config\.toml)(?:[\\/]|$)/i.test(
          file,
        ),
        'Choose a separate output file.',
      );
      publish(file, text);
      const manual = p.components.filter((e) => e.manual).length;
      output(
        o,
        'Export',
        {
          created: true,
          count: p.components.length,
          manual,
          excluded: p.excluded,
          warnings: p.warnings,
        },
        [
          'Profile created',
          p.components.length + ' components / ' + manual + ' manual / ' + p.excluded + ' excluded',
          ...p.warnings,
        ],
      );
    });
  const profile = program
    .command('profile')
    .description('Check portable profiles')
    .helpCommand(false);
  json(profile.command('validate <file>').description('Validate a versioned profile')).action(
    (file: string, o: Flags) => {
      const p = load(file);
      output(
        o,
        'Validation',
        { valid: true, schemaVersion: p.schemaVersion, count: p.components.length },
        ['Valid profile v1 / ' + p.components.length + ' components'],
      );
    },
  );
  const backup = json(
    program.command('backup').description('Snapshot discovered local files'),
  ).action((o: Flags) => {
    const data = manualBackup(context(), version);
    output(o, 'Backup', data, [
      data.backupId,
      data.count + ' files' + (data.complete ? '' : ' / Partial inventory'),
    ]);
  });
  json(backup.command('list').description('List private backups')).action((o: Flags) => {
    const entries = backups(context());
    output(
      o,
      'Backups',
      { backups: entries },
      entries.length
        ? entries.map((e) => e.createdAt + ' ' + e.operation + ' ' + e.count + ' files\n' + e.id)
        : ['No backups.'],
    );
  });
  for (const operation of ['diff', 'restore', 'rollback'] as const) {
    const rollback = operation === 'rollback';
    const command = json(
      program
        .command(operation + (rollback ? ' <id>' : ' <file>'))
        .description(
          operation === 'diff'
            ? 'Compare a profile with local files'
            : 'Preview changes before applying',
        ),
    );
    if (operation !== 'diff')
      command
        .option('--dry-run', 'Preview only (default)')
        .option('--apply', 'Apply the approved plan')
        .option('--approve <plan-id>', 'Confirm the reviewed preview')
        .option('--approve-active', 'Approve reviewed Skills and MCP changes');
    if (rollback)
      command.option('--accept-changes', 'Plan replacement of files changed since backup');
    command.action((source: string, o: Flags) => {
      if (o.apply && o.dryRun) return program.error('Conflicting flags', { code: 'cli.apply' });
      const ctx = context();
      const result = execute(ctx, rollback ? 'rollback' : 'restore', o, () =>
        rollback ? rollbackPlan(ctx, source, o.acceptChanges) : compare(ctx, load(source)),
      );
      const diff = operation === 'diff';
      const title = diff ? 'Diff' : operation + ' / ' + (result.applied ? 'Applied' : 'Preview');
      const lines = result.rows.map(
        (r) =>
          (diff ? r.status : r.action).padEnd(diff ? 12 : 9) +
          ' ' +
          r.agent +
          ' ' +
          r.scope +
          ' ' +
          r.name +
          '  ' +
          r.path +
          (r.reason ? '  ' + r.reason : ''),
      );
      lines.push(...result.warnings);
      if (!diff) {
        lines.push(result.backupFiles + ' affected files');
        if ('backupId' in result) lines.push('Backup ' + result.backupId);
        else if (result.rows.some((r) => r.action === 'CONFLICT'))
          lines.push('Resolve conflicts before applying.');
        else if (result.backupFiles)
          lines.push(
            'Review before --apply --approve ' +
              result.approval +
              (result.active ? ' --approve-active' : ''),
          );
      }
      output(o, title, diff ? { rows: result.rows, warnings: result.warnings } : result, lines);
    });
  }
}
export function profileError(error: unknown) {
  return error instanceof ProfileError ? error.message : '';
}
