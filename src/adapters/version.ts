import { execFile } from 'node:child_process';
import { devNull } from 'node:os';
import { win32 } from 'node:path';
import { promisify } from 'node:util';
import type { ProbeResult } from '../core/doctor.js';

const execute = promisify(execFile);

export function failure(error: NodeJS.ErrnoException & { killed?: boolean }): ProbeResult {
  if (error.killed || error.code === 'ETIMEDOUT') return { error: 'timeout' };
  if (error.code === 'EACCES' || error.code === 'EPERM') return { error: 'denied' };
  if (error.code === 'ENOENT') return { error: 'missing' };
  return { error: 'failed' };
}

interface VersionProbe {
  file: string;
  pattern: RegExp;
  directories: string[];
  nodeScript: boolean;
  agent?: boolean;
  acceptStderr?: boolean;
}

export async function probeVersion(probe: VersionProbe): Promise<ProbeResult> {
  const { file, nodeScript, directories } = probe;
  // Agent startup can look for a profile even before parsing --version.
  const settings = probe.agent
    ? {
        HOME: devNull,
        USERPROFILE: devNull,
        CODEX_HOME: devNull,
        CLAUDE_CONFIG_DIR: devNull,
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
        DISABLE_UPDATES: '1',
        DO_NOT_TRACK: '1',
      }
    : {
        npm_config_userconfig: devNull,
        npm_config_offline: 'true',
        npm_config_update_notifier: 'false',
        npm_config_logs_max: '0',
      };

  try {
    const { stdout, stderr } = await execute(
      nodeScript ? process.execPath : file,
      nodeScript ? [file, '--version'] : ['--version'],
      {
        shell: false,
        windowsHide: true,
        timeout: 3000,
        killSignal: 'SIGKILL',
        maxBuffer: 4096,
        cwd: process.platform === 'win32' ? win32.parse(process.execPath).root : '/',
        env: {
          PATH: directories.join(process.platform === 'win32' ? ';' : ':'),
          SystemRoot: process.platform === 'win32' ? process.env.SystemRoot : undefined,
          ...settings,
        },
      },
    );
    // Older Python versions print to stderr. Never forward raw tool output.
    const output = stdout.trim() || (probe.acceptStderr ? stderr.trim() : '');
    const version = probe.pattern.exec(output)?.[1];
    return version ? { version } : { error: 'invalid' };
  } catch (error) {
    return failure(error as NodeJS.ErrnoException);
  }
}
