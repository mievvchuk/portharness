import chalk, { Chalk } from 'chalk';
import type { DoctorReport, Check } from '../core/doctor.js';
import {
  statusLabels,
  type AgentOverview,
  type AgentReport,
  type AgentStatus,
  type Location,
} from '../core/agents.js';
import type { RuntimeInfo } from '../core/runtime.js';

export function createTerminal(
  tty = process.stdout.isTTY,
  env = process.env,
  platform = process.platform,
  level = chalk.level,
) {
  const interactive = tty && env.TERM !== 'dumb' && !env.CI;
  const color = new Chalk({ level: interactive && env.NO_COLOR === undefined ? level : 0 });
  const unicode =
    interactive &&
    (platform === 'win32'
      ? Boolean(env.WT_SESSION)
      : /utf-?8/i.test(env.LC_ALL || env.LC_CTYPE || env.LANG || ''));

  const name = 'PortHarness';
  const wordmark =
    color.level < 2
      ? color.bold.cyan(name)
      : [...name]
          .map((letter, i) => color.bold.rgb(174 - 11 * i, 137 + 8 * i, 255 - 2 * i)(letter))
          .join('');

  function header(section: string, version: string) {
    return `${wordmark}  ${color.dim(version)}  /  ${color.bold(section)}\n`;
  }

  const indicators = {
    passed: color.green(unicode ? '✓' : '[PASS]'),
    warning: color.yellow(unicode ? '!' : '[WARN]'),
    failed: color.red(unicode ? '✗' : '[FAIL]'),
  };

  function row(label: string, value: string) {
    return `${color.dim(label.padEnd(16))}  ${value}`;
  }

  function info({ version, os, architecture, node }: RuntimeInfo) {
    const status = node.compatible ? indicators.passed : indicators.failed;
    return [
      header('Info', version),
      row('Operating system', os),
      row('Architecture', architecture),
      row('Node.js', node.version),
      row('Runtime', `${status} ${node.compatible ? 'Compatible' : 'Incompatible'}`),
      row('Node.js range', node.required),
    ].join('\n');
  }

  function checkLine(check: Check, width: number) {
    const value = check.version
      ? `${check.version.padEnd(width)}  ${check.message}`
      : check.message;
    const line = `${indicators[check.status]}  ${row(check.name, value)}`;
    return check.resolution ? `${line}\n${unicode ? '   ' : '        '}${check.resolution}` : line;
  }

  function doctor({ version, checks, summary }: DoctorReport) {
    const { passed, warning, failed } = summary;
    const width = Math.max(10, ...checks.map((check) => check.version?.length ?? 0));
    return [
      header('Doctor', version),
      ...checks.map((check) => checkLine(check, width)),
      '',
      color.bold(
        `${passed} passed  /  ${warning} warning${warning === 1 ? '' : 's'}  /  ${failed} failed`,
      ),
    ].join('\n');
  }

  function agentIndicator(status: AgentStatus) {
    if (status === 'error') return indicators.failed;
    return status === 'detected' ? indicators.passed : indicators.warning;
  }

  function agents({ version, agents, summary }: AgentOverview) {
    const width = Math.max(10, ...agents.map((agent) => agent.version?.length ?? 0));
    const counts = (Object.keys(summary) as AgentStatus[])
      .filter((status) => status !== 'detected' && summary[status])
      .map((status) => `${summary[status]} ${statusLabels[status].toLowerCase()}`);
    const lines = agents.flatMap((agent) => {
      const status = statusLabels[agent.status].padEnd(18);
      const version = (agent.version ?? '-').padEnd(width);
      const config = agent.configurationFound ? 'Found' : 'None found';
      return [
        `${agentIndicator(agent.status)}  ${row(agent.name, `${status}  ${version}  ${config}`)}`,
        ...agent.warnings.map((warning) => `  ${indicators.warning} ${warning}`),
      ];
    });
    return [
      header('Agents', version),
      color.dim(
        (unicode ? '   ' : '        ') +
          `Agent             Status              ${'Version'.padEnd(width)}  Configuration`,
      ),
      ...lines,
      '',
      color.bold([`${summary.detected} of ${agents.length} detected`, ...counts].join('  /  ')),
      'Run "portharness agents inspect <agent>" with claude or codex for details.',
    ].join('\n');
  }

  function location({ path, exists }: Location) {
    const state = exists === null ? 'Unknown' : exists ? 'Found' : 'Missing';
    return `  ${state.padEnd(8)} ${path}`;
  }

  function inspect(version: string, agent: AgentReport) {
    return [
      header(agent.name, version),
      row('Status', `${agentIndicator(agent.status)} ${statusLabels[agent.status]}`),
      row('Version', agent.version ?? 'Unknown'),
      row('Installation', agent.installationMethod),
      row('Executable', agent.executable ?? 'Not found'),
      '',
      color.bold('Configuration directory'),
      location(agent.configurationDirectory),
      color.bold('Configuration files'),
      ...agent.configurationFiles.map(location),
      color.bold('Instruction files'),
      ...agent.instructionFiles.map(location),
      ...agent.warnings.map((warning) => `\n${indicators.warning} ${warning}`),
    ].join('\n');
  }

  return { wordmark, info, doctor, agents, inspect };
}
