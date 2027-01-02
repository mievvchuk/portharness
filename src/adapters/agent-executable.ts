import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { dirname, join, posix, sep, win32 } from 'node:path';
import type { AgentAdapter, InstallationMethod } from '../core/agents.js';
import { packageEntry } from './npm-entry.js';
import { excluded, isLocal, safeDirectories, searchDirectories } from './paths.js';
import { probeVersion } from './version.js';

export function installDirectories(
  adapter: AgentAdapter,
  home: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
) {
  const windows = platform === 'win32';
  const paths = windows ? win32 : posix;
  const local = env.LOCALAPPDATA || paths.join(home, 'AppData/Local');
  const native: string[] = [];
  const managed: string[] = [];
  if (adapter.id === 'codex' && env.CODEX_INSTALL_DIR && isLocal(env.CODEX_INSTALL_DIR, platform)) {
    native.push(paths.resolve(env.CODEX_INSTALL_DIR));
  }
  if (windows && adapter.id === 'codex') {
    native.push(paths.join(local, 'Programs/OpenAI/Codex/bin'));
  }
  native.push(paths.join(home, '.local/bin'));
  if (windows) {
    managed.push(paths.join(env.APPDATA || paths.join(home, 'AppData/Roaming'), 'npm'));
    if (adapter.id === 'claude') managed.push(paths.join(local, 'Microsoft/WinGet/Links'));
  }
  return { native, managed };
}

export function installationMethod(
  adapter: AgentAdapter,
  file: string,
  nativeDirectories: string[],
): InstallationMethod {
  const path = file.replaceAll('\\', '/');
  const brew =
    adapter.id === 'claude'
      ? /\/(?:Caskroom|Cellar)\/claude-code(?:@latest)?\//
      : /\/(?:Caskroom|Cellar)\/codex\//;
  if (brew.test(path)) return 'homebrew';
  if (
    adapter.id === 'claude' &&
    /\/WinGet\/(?:Links|Packages\/Anthropic\.ClaudeCode(?:_[^/]+)?)\//i.test(path)
  ) {
    return 'winget';
  }
  if (adapter.id === 'claude' && path.includes('/.local/share/claude/versions/')) return 'native';
  if (adapter.id === 'codex' && path.includes('/packages/standalone/releases/')) return 'native';
  if (nativeDirectories.includes(dirname(file))) return 'native';
  return 'unknown';
}

export function resolveLauncher(
  adapter: AgentAdapter,
  file: string,
  project: string,
  nativeDirectories: string[],
) {
  const target = realpathSync(file);
  if (excluded(target, project, process.platform)) return;
  if (file.endsWith('.cmd')) {
    const entry = packageEntry(
      adapter,
      join(dirname(file), 'node_modules', adapter.packageName),
      project,
    );
    if (entry) return { file: entry, method: 'npm' as const };
    return;
  }
  if (/\.(cmd|bat|ps1)$/i.test(target)) return;
  const suffix = sep + join('node_modules', adapter.packageName) + sep;
  const index = target.lastIndexOf(suffix);
  if (index !== -1) {
    const root = target.slice(0, index + suffix.length);
    if (packageEntry(adapter, root, project) === target) {
      return { file: target, method: 'npm' as const };
    }
    return;
  }
  if (target.includes(sep + 'node_modules' + sep) || /\.[cm]?js$/i.test(target)) return;
  if (process.platform === 'win32' && !target.toLowerCase().endsWith('.exe')) return;
  return { file: target, method: installationMethod(adapter, target, nativeDirectories) };
}

interface Installation {
  executable: string | null;
  installationMethod: InstallationMethod;
  version: string | null;
}

const messages = {
  denied: 'Permission denied during the version check.',
  missing: 'The executable or its runtime is unavailable.',
  invalid: 'The version response was not recognized.',
  timeout: 'The version check timed out.',
  failed: 'The version check failed.',
};

export async function findInstallation(
  adapter: AgentAdapter,
  home: string,
  project: string,
  warnings: string[],
): Promise<Installation> {
  const { env, platform } = process;
  const fallback = installDirectories(adapter, home, platform, env);
  const directories = safeDirectories(
    [
      ...searchDirectories(env.PATH ?? '', platform, project),
      ...fallback.native,
      ...fallback.managed,
    ],
    project,
  );
  const extensions = platform === 'win32' ? ['.exe', '.cmd', '.bat', '.ps1'] : [''];
  const installation: Installation = {
    executable: null,
    installationMethod: 'unknown',
    version: null,
  };
  for (const directory of directories) {
    for (const extension of extensions) {
      const file = join(directory, adapter.id + extension);
      try {
        const candidateInfo = statSync(file, { throwIfNoEntry: false });
        if (
          !candidateInfo?.isFile() ||
          (process.platform !== 'win32' && candidateInfo.mode & 0o002)
        )
          continue;
        installation.executable = file;
        const launcher = resolveLauncher(adapter, file, project, fallback.native);
        if (!launcher) {
          warnings.push('Skipped an unsupported or unsafe launcher.');
          return installation;
        }
        installation.installationMethod = launcher.method;
        const nodeScript = launcher.file.endsWith('.js');
        accessSync(launcher.file, nodeScript ? constants.R_OK : constants.X_OK);
        const result = await probeVersion({
          file: launcher.file,
          pattern: adapter.versionPattern,
          directories: [dirname(process.execPath)],
          nodeScript,
          agent: true,
        });
        if ('version' in result) installation.version = result.version;
        else warnings.push(messages[result.error]);
        return installation;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'EPERM' && code !== 'EACCES' && code !== 'ELOOP' && code !== 'ENOENT') {
          throw error;
        }
        warnings.push('An executable location could not be accessed.');
        if (installation.executable) return installation;
      }
    }
  }
  return installation;
}
