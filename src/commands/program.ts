import chalk from 'chalk';
import { Command } from 'commander';

export function createProgram(version: string): Command {
  const program = new Command()
    .name('portharness')
    .description(chalk.bold('Your AI development environment. Anywhere.'))
    .version(version);

  // The initialization phase intentionally has no environment-management commands.
  program.action(() => program.outputHelp());

  return program;
}
