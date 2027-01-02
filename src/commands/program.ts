import { audit, type AuditOptions } from '../audit/index.js';
import { severities } from '../audit/rules.js';
import { registerProfiles, profileError } from './profiles.js';
import { registerInventory } from './inventory.js';
import { Command, CommanderError, Option } from 'commander';
import { discoverAgent, discoverAgents } from '../adapters/agents.js';
import { agents, overview } from '../core/agents.js';
import { probeTool } from '../adapters/tools.js';
import { diagnose } from '../core/doctor.js';
import { readManifest, runtimeInfo, type Manifest } from '../core/runtime.js';
import { createTerminal } from '../ui/terminal.js';

export function createProgram(manifest: Manifest, report: (text: string, status: number) => void) {
  const terminal = createTerminal();
  const program = new Command()
    .name('portharness')
    .description('Your AI development environment. Anywhere.')
    .version(manifest.version)
    .addHelpText('beforeAll', terminal.wordmark + '\n')
    .helpCommand(false)
    .enablePositionalOptions()
    .exitOverride()
    // Commander includes raw argument values in errors. Print safe usage hints in runCli.
    .configureOutput({ outputError: () => undefined });

  program
    .command('doctor')
    .description('Check the runtime and recommended development tools')
    .option('--json', 'Print a machine-readable JSON report')
    .action(async ({ json }: { json?: boolean }) => {
      const result = await diagnose(runtimeInfo(manifest), probeTool, discoverAgents);
      report(
        json ? JSON.stringify(result) : terminal.doctor(result),
        result.summary.failed ? 1 : 0,
      );
    });

  program
    .command('info')
    .description('Show the PortHarness version and runtime compatibility')
    .option('--json', 'Print machine-readable JSON')
    .action(({ json }: { json?: boolean }) => {
      const info = runtimeInfo(manifest);
      report(json ? JSON.stringify(info) : terminal.info(info), 0);
    });

  const list = program
    .command('agents')
    .description('Discover Claude Code and OpenAI Codex CLI')
    .option('--json', 'Print a machine-readable overview')
    .action(async ({ json }: { json?: boolean }) => {
      const result = overview(manifest.version, await discoverAgents());
      report(json ? JSON.stringify(result) : terminal.agents(result), result.summary.error ? 1 : 0);
    });

  list
    .command('inspect <agent>')
    .description('Inspect one agent (claude or codex) without reading settings')
    .option('--show-paths', 'Reveal absolute local paths, which may include usernames')
    .option('--json', 'Print machine-readable discovery details')
    .action(async (id: string, { json, showPaths }: { json?: boolean; showPaths?: boolean }) => {
      const adapter = agents.find((agent) => agent.id === id);
      if (!adapter) return program.error('Unknown agent', { code: 'cli.agent' });
      const agent = await discoverAgent(adapter, showPaths);
      const result = { version: manifest.version, agent };
      report(
        json || list.opts<{ json?: boolean }>().json
          ? JSON.stringify(result)
          : terminal.inspect(manifest.version, agent),
        agent.status === 'error' ? 1 : 0,
      );
    });

  registerInventory(program, manifest.version, report, terminal.inventory);
  registerProfiles(program, manifest.version, report, terminal);
  program
    .command('audit')
    .description('Inspect local Skills and MCP, a profile or private backups offline')
    .addOption(new Option('--agent <id>', 'Filter components').choices(agents.map((a) => a.id)))
    .addOption(new Option('--scope <scope>', 'Filter locations').choices(['user', 'project']))
    .addOption(
      new Option('--severity <level>', 'Minimum displayed severity').choices([...severities]),
    )
    .option('--profile <file>', 'Validate and inspect a portable profile')
    .option('--backups', 'Check private backup storage')
    .option('--strict', 'Fail on medium or higher risks and incomplete checks')
    .option('--json', 'Print a machine-readable security report')
    .action((options: AuditOptions) => {
      if (options.backups && (options.profile !== undefined || options.agent || options.scope))
        return program.error('Invalid combination', { code: 'audit.options' });
      const result = audit(manifest.version, options);
      report(options.json ? JSON.stringify(result) : terminal.audit(result), result.status);
    });
  return program;
}

const usageErrors = new Map([
  ['audit.options', 'Use --backups without --profile, --scope or --agent.'],
  ['cli.apply', 'Choose either --apply or --dry-run.'],
  [
    'commander.invalidArgument',
    'Check the allowed --agent, --scope or --severity choices in command help.',
  ],
  ['commander.optionMissingArgument', 'Supply a value for the filter.'],
  ['inventory.ambiguous', 'Ambiguous name. Narrow the list with --agent and --scope.'],
  ['inventory.missing', 'Unknown name. Check the filtered list.'],
  ['inventory.incomplete', 'Name not found in partial inventory. Review list warnings.'],
  ['commander.unknownCommand', 'Unknown command. Check the command name.'],
  ['commander.unknownOption', 'Unknown option. Use --help after a command to list its options.'],
  ['commander.excessArguments', 'Too many arguments. Check the command syntax with --help.'],
  ['commander.missingArgument', 'Specify the required name, file or backup ID.'],
  ['cli.agent', 'Unknown agent. Choose "claude" or "codex".'],
  ['cli.version', 'Use "portharness --version" on its own.'],
  ['cli.help', 'Use --help alone or immediately after a command.'],
]);

// Commander processes help and version before validating the remaining arguments.
function validateDisplayOptions(program: Command, args: string[]) {
  if (args.some((arg) => arg.startsWith('-V') || arg === '--version')) {
    if (args.length !== 1 || (args[0] !== '-V' && args[0] !== '--version')) {
      program.error('Invalid version request', { code: 'cli.version' });
    }
  }
  const help = args.findIndex((arg) => arg === '--help' || arg === '-h');
  if (help === -1) return;
  let command = program;
  for (const name of args.slice(0, help)) {
    const next = command.commands.find((child) => child.name() === name);
    if (!next) return program.error('Invalid help request', { code: 'cli.help' });
    command = next;
  }
  if (help !== args.length - 1) program.error('Invalid help request', { code: 'cli.help' });
}

export async function runCli(args: string[]): Promise<number> {
  try {
    let status = 0;
    const program = createProgram(readManifest(), (text, code) => {
      process.stdout.write(text + '\n');
      status = code;
    });
    validateDisplayOptions(program, args);
    await program.parseAsync(args.length ? args : ['--help'], { from: 'user' });
    return status;
  } catch (error) {
    if (profileError(error)) {
      process.stderr.write('Error: ' + profileError(error) + '\n');
      return 1;
    }
    if (error instanceof CommanderError) {
      if (error.exitCode === 0) return 0;
      const message = usageErrors.get(error.code) ?? 'Invalid usage.';
      process.stderr.write(`Error: ${message} Run "portharness --help" for usage.\n`);
      return 2;
    }
    process.stderr.write(
      'Error: PortHarness could not complete the command. Check the installation and Node.js version.\n',
    );
    return 1;
  }
}
