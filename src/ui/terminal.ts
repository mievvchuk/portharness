import chalk, { Chalk } from 'chalk';
import type { DoctorReport, Check } from '../core/doctor.js';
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

  function checkLine(check: Check) {
    const value = check.version ? `${check.version.padEnd(10)}  ${check.message}` : check.message;
    const line = `${indicators[check.status]}  ${row(check.name, value)}`;
    return check.resolution ? `${line}\n${unicode ? '   ' : '        '}${check.resolution}` : line;
  }

  function doctor({ version, checks, summary }: DoctorReport) {
    const { passed, warning, failed } = summary;
    return [
      header('Doctor', version),
      ...checks.map(checkLine),
      '',
      color.bold(
        `${passed} passed  /  ${warning} warning${warning === 1 ? '' : 's'}  /  ${failed} failed`,
      ),
    ].join('\n');
  }

  return { wordmark, info, doctor };
}
