import { Option, type Command } from 'commander';
import { agents } from '../core/agents.js';
import { inventory, type Inventory } from '../inventory/index.js';
import type { Options, Kind } from '../inventory/model.js';

export function registerInventory(
  program: Command,
  version: string,
  report: (text: string, status: number) => void,
  render: (result: Inventory) => string,
) {
  function filters(command: Command) {
    return command
      .addOption(new Option('--agent <id>', 'Filter by agent').choices(agents.map((a) => a.id)))
      .addOption(
        new Option('--scope <scope>', 'Filter by configuration scope').choices(['user', 'project']),
      )
      .option('--show-paths', 'Include absolute paths, which can contain usernames')
      .option('--json', 'Print machine-readable inventory');
  }
  function run(options: Options, kind?: Kind, name?: string) {
    const result = inventory(version, options, kind, name);
    if (name !== undefined && result.items.length !== 1) {
      const code = result.items.length
        ? 'inventory.ambiguous'
        : result.complete
          ? 'inventory.missing'
          : 'inventory.incomplete';
      return program.error('Cannot resolve component', { code });
    }
    report(options.json ? JSON.stringify(result) : render(result), 0);
  }
  filters(
    program.command('list').description('List local Skills, MCP configurations and instructions'),
  ).action((options: Options) => run(options));
  for (const kind of ['skills', 'mcp', 'instructions'] as const) {
    const group = program
      .command(kind)
      .description(
        'Browse ' +
          {
            skills: 'local Skills',
            mcp: 'configured MCP servers',
            instructions: 'instruction files',
          }[kind],
      )
      .helpCommand(false);
    filters(group.command('list').description('List matching entries')).action((options: Options) =>
      run(options, kind),
    );
    if (kind !== 'instructions')
      filters(group.command('inspect <name>').description('Inspect one exact name')).action(
        (name: string, options: Options) => run(options, kind, name),
      );
  }
}
