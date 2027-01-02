import type { Audit } from '../audit/index.js';
import type { Inventory } from '../inventory/index.js';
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

  function inventory({ version, agents, counts, items, warnings, complete }: Inventory) {
    const lines = [
      header('Inventory', version),
      color.dim('Supported agents  ' + agents.map((agent) => agent.name).join(' / ')),
    ];
    const state = (value: boolean | null) =>
      value === null ? 'unspecified' : value ? 'yes' : 'no';
    for (const agent of agents) {
      if (!items.some((item) => item.agent === agent.id)) continue;
      lines.push('', color.bold.cyan(agent.name));
      for (const kind of ['skills', 'mcp', 'instructions']) {
        const group = items.filter((item) => item.agent === agent.id && item.kind === kind);
        if (!group.length) continue;
        lines.push(
          color.bold(
            kind === 'mcp'
              ? 'Configured MCP servers'
              : kind === 'skills'
                ? 'Skills'
                : 'Instruction files',
          ),
        );
        const width = Math.max(...group.map((item) => item.name.length));
        for (const item of group) {
          const mark = item.valid && !item.conflict ? indicators.passed : indicators.warning;
          const scope = item.kind === 'mcp' && item.local ? 'local' : item.scope;
          const status = [!item.valid ? 'invalid' : '', item.conflict ? 'conflict' : '']
            .filter(Boolean)
            .join(' ');
          const details =
            item.kind === 'mcp'
              ? [
                  item.transport,
                  'enabled ' + state(item.enabled),
                  'auth fields ' + state(item.authConfigured),
                ]
              : item.kind === 'skills'
                ? [
                    'scripts ' + state(item.scripts),
                    'resources ' + state(item.resources),
                    'model invocation ' + state(item.modelInvocable),
                    'user invocation ' + state(item.userInvocable),
                  ]
                : [];
          const row = mark + '  ' + scope.padEnd(7) + '  ' + item.name.padEnd(width);
          lines.push(row.trimEnd() + (status ? '  ' + status : ''));
          if (details.length)
            lines.push('  ' + details.join((process.stdout.columns ?? 100) < 80 ? '\n  ' : ' / '));
          lines.push('  ' + color.dim(item.path));
        }
      }
    }
    if (!items.length) lines.push(complete ? 'No entries found.' : 'No entries confirmed.');
    for (const message of warnings) lines.push(indicators.warning + ' ' + message);
    lines.push(
      color.bold(
        [
          counts.user + ' user',
          counts.project + ' project',
          counts.conflicts + ' conflicting',
          complete ? 'Complete' : 'Partial',
        ].join(' / '),
      ),
    );
    return lines.join('\n');
  }
  function profile(version: string, section: string, lines: string[]) {
    return [
      header(section, version),
      ...lines.map((line) =>
        /^(MANUAL|CONFLICT)/.test(line)
          ? color.yellow(line)
          : /^(CREATE|UPDATE)/.test(line)
            ? color.cyan(line)
            : line,
      ),
    ].join('\n');
  }
  function audit({ version, mode, complete, checked, findings, summary, status }: Audit) {
    const lines = [header('Audit / ' + mode, version)];
    for (const f of findings) {
      const paint =
        f.severity === 'critical' || f.severity === 'high'
          ? color.red
          : f.severity === 'medium'
            ? color.yellow
            : color.cyan;
      lines.push(
        paint(f.severity.toUpperCase().padEnd(13)) + ' ' + f.id + '  ' + f.evidence,
        '  ' + f.component + '  ' + f.location,
        '  ' + f.explanation,
        '  ' + f.remediation,
      );
    }
    const label = status ? indicators.failed : complete ? indicators.passed : indicators.warning;
    lines.push(
      label +
        ' ' +
        (complete ? 'Complete' : 'Incomplete') +
        ' / ' +
        checked +
        ' checked / ' +
        summary.total +
        ' findings / ' +
        summary.blocking +
        ' blocking / ' +
        summary.hidden +
        ' hidden',
    );
    return lines.join('\n');
  }
  return { wordmark, info, doctor, agents, inspect, inventory, profile, audit };
}
