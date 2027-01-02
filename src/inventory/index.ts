import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { isLocal, projectRoot } from '../adapters/paths.js';
import { agents } from '../core/agents.js';
import { display } from './files.js';
import { servers, claudeServers, type InspectServer } from './mcp.js';
import type { Item, Kind, Options, Scope } from './model.js';
import { ancestors, instruction, nested } from './project.js';
import { skills } from './skills.js';

export function inventory(
  version: string,
  options: Options,
  kind?: Kind,
  name?: string,
  context = { home: homedir(), cwd: process.cwd(), env: process.env },
  inspect?: InspectServer,
) {
  const { home, cwd, env } = context;
  const selected = agents.filter((a) => !options.agent || options.agent === a.id);
  const warnings = new Set<string>();
  const found: Item[] = [];
  const budget = { remaining: 512 };
  const want = (type: Kind) => !kind || kind === type;
  for (const adapter of selected) {
    const agent = adapter.id;
    const claude = agent === 'claude';
    const custom = env[adapter.homeVariable];
    const validRoot = !custom || isLocal(custom, process.platform);
    const config = custom && validRoot ? resolve(custom) : join(home, '.' + agent);
    let project = cwd;
    if (options.scope !== 'user' || (claude && want('mcp'))) {
      try {
        project = projectRoot(cwd);
      } catch {
        warnings.add(agent + ' project: Cannot resolve project root.');
      }
    }
    const absolute = !!options.showPaths;
    if (claude && want('mcp')) {
      const warn = (message: string) => warnings.add('claude MCP: ' + message);
      const file = join(project, '.mcp.json');
      const shared =
        options.scope === 'user'
          ? []
          : servers(
              file,
              { agent, scope: 'project', path: display(file, project, '<project>', absolute) },
              warn,
              inspect,
            );
      if (validRoot) {
        const json = join(custom ? config : home, '.claude.json');
        const path = display(
          json,
          custom ? config : home,
          custom ? '$CLAUDE_CONFIG_DIR' : '~',
          absolute,
        );
        found.push(...claudeServers(json, path, project, options.scope, warn, shared, inspect));
      } else {
        warn('Unsupported configuration directory.');
        found.push(...shared);
      }
    }
    function scan(scope: Scope, root: string, label: string) {
      const warn = (message: string) => warnings.add(agent + ' ' + scope + ': ' + message);
      const source = (file: string) => ({
        agent,
        scope,
        path: display(file, root, label, !!options.showPaths),
      });
      const scanSkills = (dir: string) => {
        if (want('skills')) found.push(...skills(join(dir, 'skills'), source, warn, budget));
      };
      const instructions = (dir: string, names: readonly string[]) => {
        if (want('instructions'))
          for (const entry of names) {
            const file = join(dir, entry);
            found.push(...instruction(file, source(file), warn));
          }
      };
      if (scope === 'user') {
        if (!validRoot) {
          warn('Unsupported configuration directory.');
          return;
        }
        scanSkills(config);
        instructions(config, adapter.instructions);
        if (!claude && want('mcp')) {
          const file = join(config, 'config.toml');
          found.push(...servers(file, source(file), warn, inspect));
        }
        return;
      }
      const chain = ancestors(cwd, root, warn);
      if (claude) {
        if (kind === 'mcp') return;
        for (const dir of nested(root, chain, warn)) {
          scanSkills(join(dir, '.claude'));
          instructions(dir, [...adapter.instructions, 'CLAUDE.local.md', '.claude/CLAUDE.md']);
        }
      } else {
        for (const dir of chain) {
          scanSkills(join(dir, '.agents'));
          instructions(dir, adapter.instructions);
          if (want('mcp')) {
            const file = join(dir, '.codex/config.toml');
            found.push(...servers(file, source(file), warn, inspect));
          }
        }
      }
    }
    if (options.scope !== 'project') {
      scan('user', custom ? config : home, custom ? '$' + adapter.homeVariable : '~');
      if (!claude && want('skills'))
        found.push(
          ...skills(
            join(home, '.agents/skills'),
            (file) => ({
              agent,
              scope: 'user',
              path: display(file, home, '~', !!options.showPaths),
            }),
            (message) => warnings.add('codex user: ' + message),
            budget,
          ),
        );
    }
    if (options.scope !== 'user') {
      scan('project', project, '<project>');
    }
  }
  const seen = new Map<string, Item>();
  for (const item of found) {
    if (item.kind === 'instructions' || item.name === '[redacted]') continue;
    const key = [item.agent, item.kind, item.name].join('/');
    const first = seen.get(key);
    if (first) {
      first.conflict = true;
      item.conflict = true;
    }
    seen.set(key, item);
  }
  const items = found.filter(
    (item) => name === undefined || (name !== '[redacted]' && item.name === name),
  );
  const user = items.filter((i) => i.scope === 'user').length;
  return {
    version,
    agents: selected.map(({ id, name }) => ({ id, name })),
    complete: warnings.size === 0,
    warnings: [...warnings].sort(),
    items,
    counts: {
      user,
      project: items.length - user,
      conflicts: items.filter((i) => i.conflict).length,
    },
  };
}
export type Inventory = ReturnType<typeof inventory>;
