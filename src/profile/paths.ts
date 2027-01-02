import { homedir } from 'node:os';
import { join, resolve, parse, relative, sep } from 'node:path';
import { lstatSync, mkdirSync, opendirSync, realpathSync } from 'node:fs';
import { isLocal, projectRoot } from '../adapters/paths.js';
import { safeName, readText } from '../inventory/files.js';
import { check, type Target } from './model.js';

export function context(
  home = homedir(),
  cwd = process.cwd(),
  env: NodeJS.ProcessEnv = process.env,
) {
  return { home, cwd, env, project: projectRoot(cwd), data: join(home, '.portharness', 'backups') };
}
export type Context = ReturnType<typeof context>;
export const fold = (s: string) => s.normalize('NFC').toUpperCase();

function segment(value: string) {
  value = value.normalize('NFC');
  return (
    /^[\p{L}\p{N}_][\p{L}\p{N}_ .-]{0,95}$/u.test(value) &&
    !/[. ]$/.test(value) &&
    !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(value) &&
    value.split(' ').every((part) => !part || safeName(part) === part)
  );
}

export function validateTarget(t: Target) {
  const { agent, scope, path, kind } = t;
  check(
    ['claude', 'codex'].includes(agent) &&
      ['user', 'project'].includes(scope) &&
      typeof path === 'string' &&
      path.length <= 512,
  );
  const [root, ...parts] = path.split('/');
  const project = scope === 'project',
    claude = agent === 'claude';
  const leaf = parts.pop();
  check(parts.length <= 26 && leaf);
  if (kind === 'mcp') {
    if (claude) check(path === (project ? 'project/.mcp.json' : 'state/.claude.json'));
    else if (project)
      check(root === 'project' && leaf === 'config.toml' && parts.pop() === '.codex');
    else check(path === 'config/config.toml');
  } else if (kind === 'skills') {
    check(leaf === 'SKILL.md' && segment(parts.pop() ?? ''));
    if (project)
      check(
        root === 'project' &&
          parts.pop() === 'skills' &&
          parts.pop() === (claude ? '.claude' : '.agents'),
      );
    else check((root === 'config' && parts.pop() === 'skills') || (!claude && root === 'skills'));
  } else {
    check(kind === 'instructions' && root === (project ? 'project' : 'config'));
    if (claude) {
      check(leaf === 'CLAUDE.md' || (project && leaf === 'CLAUDE.local.md'));
      if (project && leaf === 'CLAUDE.md' && parts.at(-1) === '.claude') parts.pop();
    } else check(['AGENTS.md', 'AGENTS.override.md'].includes(leaf));
  }
  check((project || !parts.length) && parts.every(segment));
}

export function destination(ctx: Context, t: Target) {
  validateTarget(t);
  const [root, ...parts] = t.path.split('/');
  const custom = ctx.env[t.agent === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME'];
  const base =
    root === 'project'
      ? ctx.project
      : root === 'skills'
        ? join(ctx.home, '.agents/skills')
        : custom || (root === 'state' ? ctx.home : join(ctx.home, '.' + t.agent));
  check(
    isLocal(base, process.platform) && resolve(base) !== parse(base).root,
    'Unsupported destination root.',
  );
  const file = join(base, ...parts);
  check(!fold(file).startsWith(fold(ctx.data + sep)), 'Private backup destination blocked.');
  return file;
}

function spelling(dir: string, part: string) {
  const handle = opendirSync(dir);
  try {
    for (let i = 0; i < 8192; i++) {
      const entry = handle.readSync();
      if (!entry) return;
      if (fold(entry.name) === fold(part)) return entry.name.normalize('NFC');
    }
    throw Error();
  } finally {
    handle.closeSync();
  }
}

// Check every existing ancestor, including junctions and spelling aliases.
export function guard(file: string, create = false, exact = true) {
  check(isLocal(file, process.platform) && file === resolve(file), 'Unsafe path.');
  const root = parse(file).root;
  let dir = root;
  for (const part of relative(root, file).split(sep)) {
    const next = join(dir, part);
    const info = lstatSync(next, { throwIfNoEntry: false });
    if (!info && exact && spelling(dir, part) !== undefined) check(false, 'Case collision.');
    if (!info) {
      if (next === file || !create) return false;
      mkdirSync(next, { mode: 0o700 });
    }
    const stat = info ?? lstatSync(next);
    check(
      !stat.isSymbolicLink() && fold(realpathSync.native(next)) === fold(next),
      'Unsafe link or redirected path.',
    );
    if (next === file) {
      check(stat.isFile() && stat.nlink === 1, 'Unsafe file type.');
      if (exact) check(spelling(dir, part) === part.normalize('NFC'), 'Case collision.');
      return true;
    }
    check(stat.isDirectory(), 'Invalid parent directory.');
    if (
      exact &&
      process.platform !== 'linux' &&
      realpathSync.native(next).normalize('NFC').slice(2) !== next.normalize('NFC').slice(2)
    ) {
      check(spelling(dir, part) === part.normalize('NFC'), 'Case collision.');
    }
    dir = next;
  }
  return false;
}

export function read(file: string, limit = 1048576, exact = true) {
  if (!guard(file, false, exact)) return null;
  const data = readText(file, () => {}, limit);
  check(data !== undefined && !data.includes('\uFFFD'), 'Unreadable, oversized or malformed file.');
  return data;
}
export function portable(path: string) {
  return path
    .replace(/^<project>\//, 'project/')
    .replace(/^~\/\.agents\/skills\//, 'skills/')
    .replace(/^(?:~|\$CLAUDE_CONFIG_DIR)\/\.claude\.json$/, 'state/.claude.json')
    .replace(/^(?:~\/\.(?:claude|codex)|\$CLAUDE_CONFIG_DIR|\$CODEX_HOME)\//, 'config/');
}
