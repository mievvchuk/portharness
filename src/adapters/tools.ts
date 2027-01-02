import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { posix, win32 } from 'node:path';
import type { ProbeResult, Tool } from '../core/doctor.js';
import { packageEntry } from './npm-entry.js';
import { excluded, projectRoot, safeDirectories, searchDirectories } from './paths.js';
import { failure, probeVersion } from './version.js';

const npmLayout = { id: 'npm', packageName: 'npm', entries: ['bin/npm-cli.js'] };

const versions = {
  npm: /^(\d+\.\d+\.\d+)$/,
  git: /^git version (\d+\.\d+\.\d+)(?:\.windows\.\d+| \(Apple Git-\d+\))?$/,
  python: /^Python (\d+\.\d+\.\d+)$/,
};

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

export async function probeTool(tool: Tool): Promise<ProbeResult> {
  const project = projectRoot(process.cwd());
  const directories = safeDirectories(
    searchDirectories(process.env.PATH ?? '', process.platform, project),
    project,
  );
  let result: ProbeResult = { error: 'missing' };
  for (const candidate of candidates(tool, process.platform, directories)) {
    // Treat npm.cmd as a location marker only. Never launch a command interpreter.
    const script = candidate.endsWith('.cmd');
    let file = candidate;
    try {
      const candidateInfo = statSync(candidate, { throwIfNoEntry: false });
      if (!candidateInfo?.isFile() || (process.platform !== 'win32' && candidateInfo.mode & 0o002))
        continue;
      if (excluded(realpathSync(candidate), project, process.platform)) continue;
      if (script) {
        const entry = packageEntry(
          npmLayout,
          win32.join(win32.dirname(candidate), 'node_modules/npm'),
          project,
        );
        if (!entry) continue;
        file = entry;
      }
      accessSync(file, script ? constants.R_OK : constants.X_OK);
    } catch (error) {
      result = failure(error as NodeJS.ErrnoException);
      continue;
    }

    return probeVersion({
      file,
      directories,
      nodeScript: script,
      pattern: versions[tool],
      acceptStderr: tool === 'python',
    });
  }
  return result;
}
