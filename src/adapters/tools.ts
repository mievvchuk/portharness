import { execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { devNull } from 'node:os';
import { posix, win32 } from 'node:path';
import { promisify } from 'node:util';
import type { ProbeResult, Tool } from '../core/doctor.js';

const execute = promisify(execFile);
const versions = {
  npm: /^(\d+\.\d+\.\d+)$/,
  git: /^git version (\d+\.\d+\.\d+)(?:\.windows\.\d+| \(Apple Git-\d+\))?$/,
  python: /^Python (\d+\.\d+\.\d+)$/,
};

export function searchDirectories(path: string, platform: NodeJS.Platform, cwd: string) {
  const windows = platform === 'win32';
  const paths = windows ? win32 : posix;
  const normalize = (dir: string) => (windows ? dir.toLowerCase() : dir);
  return path
    .split(paths.delimiter)
    .map((dir) => (windows ? dir.replace(/^"(.*)"$/, '$1') : dir))
    .filter((dir) => (windows ? /^[A-Za-z]:[\\/]/.test(dir) : paths.isAbsolute(dir)))
    .map((dir) => paths.resolve(dir))
    .filter(
      (dir) =>
        normalize(dir) !== normalize(cwd) &&
        !/[\\/]node_modules[\\/]\.bin$/i.test(dir) &&
        !(windows && /[\\/]WindowsApps$/i.test(dir)),
    );
}

export function* candidates(tool: Tool, platform: NodeJS.Platform, directories: string[]) {
  const windows = platform === 'win32';
  const paths = windows ? win32 : posix;
  const names =
    tool === 'python' ? (windows ? ['python', 'python3', 'py'] : ['python3', 'python']) : [tool];

  for (const name of names) {
    for (const dir of directories) {
      yield paths.join(dir, windows ? `${name}.exe` : name);
      if (windows && name === 'npm') yield paths.join(dir, 'npm.cmd');
    }
  }
}

function failure(error: NodeJS.ErrnoException & { killed?: boolean }): ProbeResult {
  if (error.killed || error.code === 'ETIMEDOUT') return { error: 'timeout' };
  if (error.code === 'EACCES' || error.code === 'EPERM') return { error: 'denied' };
  if (error.code === 'ENOENT') return { error: 'missing' };
  return { error: 'failed' };
}

export async function probeTool(tool: Tool): Promise<ProbeResult> {
  const directories = searchDirectories(process.env.PATH ?? '', process.platform, process.cwd());
  let result: ProbeResult = { error: 'missing' };
  for (const candidate of candidates(tool, process.platform, directories)) {
    // Treat npm.cmd as a location marker only. Never launch a command interpreter.
    const script = candidate.endsWith('.cmd');
    const file = script
      ? win32.join(win32.dirname(candidate), 'node_modules/npm/bin/npm-cli.js')
      : candidate;
    try {
      if (!statSync(candidate, { throwIfNoEntry: false })?.isFile()) continue;
      if (script && !statSync(file, { throwIfNoEntry: false })?.isFile()) continue;
      accessSync(file, script ? constants.R_OK : constants.X_OK);
    } catch (error) {
      result = failure(error as NodeJS.ErrnoException);
      continue;
    }

    try {
      const { stdout, stderr } = await execute(
        script ? process.execPath : file,
        script ? [file, '--version'] : ['--version'],
        {
          shell: false,
          windowsHide: true,
          timeout: 3000,
          killSignal: 'SIGKILL',
          maxBuffer: 4096,
          cwd: process.platform === 'win32' ? win32.parse(process.execPath).root : '/',
          env: {
            PATH: directories.join(process.platform === 'win32' ? ';' : ':'),
            SystemRoot: process.env.SystemRoot,
            npm_config_userconfig: devNull,
            npm_config_offline: 'true',
            npm_config_update_notifier: 'false',
            npm_config_logs_max: '0',
          },
        },
      );
      // Older Python versions print to stderr. Never forward raw tool output.
      const output = stdout.trim() || (tool === 'python' ? stderr.trim() : '');
      const version = versions[tool].exec(output)?.[1];
      return version ? { version } : { error: 'invalid' };
    } catch (error) {
      return failure(error as NodeJS.ErrnoException);
    }
  }
  return result;
}
