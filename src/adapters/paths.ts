import { lstatSync, realpathSync } from 'node:fs';
import { dirname, join, posix, win32 } from 'node:path';

// Only check ancestor markers. Do not invoke Git or enumerate any directories.
export function projectRoot(cwd: string) {
  for (let dir = cwd; dirname(dir) !== dir; dir = dirname(dir)) {
    const marker = join(dir, '.git');
    const info = lstatSync(marker, { throwIfNoEntry: false });
    if (!info) continue;
    // Empty placeholder directories are not repositories. Worktrees use a .git file.
    if (
      info.isFile() ||
      (info.isDirectory() && lstatSync(join(marker, 'HEAD'), { throwIfNoEntry: false })?.isFile())
    ) {
      return dir;
    }
  }
  return cwd;
}

export function isLocal(path: string, platform: NodeJS.Platform) {
  if (/[\p{Cc}\p{Cf}]/u.test(path) || path.startsWith('//')) return false;
  return platform === 'win32'
    ? /^[A-Za-z]:[\\/]/.test(path) && !path.slice(2).includes(':')
    : posix.isAbsolute(path);
}

export function excluded(path: string, project: string, platform: NodeJS.Platform) {
  const paths = platform === 'win32' ? win32 : posix;
  const normalize = (value: string) => (platform === 'linux' ? value : value.toLowerCase());
  const relative = paths.relative(normalize(project), normalize(path));
  const inProject =
    !paths.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + paths.sep);
  return (
    !isLocal(path, platform) ||
    inProject ||
    /[\\/]node_modules[\\/]\.bin(?:[\\/]|$)/i.test(path) ||
    (platform === 'win32' && /[\\/]WindowsApps(?:[\\/]|$)/i.test(path))
  );
}

export function searchDirectories(path: string, platform: NodeJS.Platform, project: string) {
  const paths = platform === 'win32' ? win32 : posix;
  return path
    .split(paths.delimiter)
    .map((dir) => (platform === 'win32' ? dir.replace(/^"(.*)"$/, '$1') : dir))
    .filter((dir) => isLocal(dir, platform))
    .map((dir) => paths.resolve(dir))
    .filter((dir) => !excluded(dir, project, platform));
}

export function safeDirectories(directories: string[], project: string) {
  return [...new Set(directories)].filter((dir) => {
    if (excluded(dir, project, process.platform)) return false;
    try {
      const canonical = realpathSync(dir);
      return (
        !excluded(canonical, project, process.platform) &&
        (process.platform === 'win32' || !(lstatSync(canonical).mode & 0o002))
      );
    } catch {
      return false;
    }
  });
}
