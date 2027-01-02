import { join, dirname } from 'node:path';
import { agents } from '../core/agents.js';
import { discoverAgent } from '../adapters/agents.js';
import { inventory } from '../inventory/index.js';
import type { Options, Item } from '../inventory/model.js';
import { safeName } from '../inventory/files.js';
import { configuration, definition } from './config.js';
import { check, type Profile, type Entry } from './model.js';
import { destination, fold, guard, portable, read, type Context } from './paths.js';
import { references, reviewed, validate } from './validate.js';

export interface ExportOptions extends Options {
  includeSkills?: boolean;
  includeInstructions?: boolean;
}
export function manifest(item: Item): Entry {
  const { name, agent, kind, scope } = item;
  check(name !== '[redacted]' && safeName(name) === name);
  return { name, agent, kind, scope, path: portable(item.path) };
}
export function collect(ctx: Context, version: string, options: ExportOptions) {
  const report = inventory(version, options, undefined, undefined, ctx);
  const components: Entry[] = [];
  const warnings = new Set<string>();
  if (!report.complete) warnings.add('partial');
  const seen = new Set<string>();
  const configs = new Map<string, Record<string, unknown>>();
  let excluded = 0;
  for (const item of report.items) {
    try {
      if (item.kind === 'mcp' && item.local) {
        excluded++;
        continue;
      }
      const entry = manifest(item);
      const file = destination(ctx, entry);
      const id = fold(file) + (item.kind === 'mcp' ? '/' + fold(item.name) : '');
      if (seen.has(id) || components.length >= 256) {
        excluded++;
        continue;
      }
      seen.add(id);
      if (!item.valid) entry.manual = 'invalid';
      else if (item.conflict) entry.manual = 'conflict';
      else if (item.kind === 'mcp') {
        if (!configs.has(file)) configs.set(file, configuration(read(file), item.agent).servers);
        const raw = configs.get(file)?.[item.name];
        const d = definition(raw, item.agent);
        if (!d) entry.manual = 'unsupported';
        else if (item.agent === 'claude' && item.enabled === false) entry.manual = 'policy';
        else if (d.command && /\.(bat|cmd|exe|ps1)$/i.test(d.command)) entry.manual = 'platform';
        else entry.definition = d;
      } else if (item.kind === 'skills' && (item.scripts || item.resources))
        entry.manual = 'resources';
      else if (
        item.kind === 'skills' &&
        item.agent === 'codex' &&
        guard(join(dirname(file), 'agents/openai.yaml'))
      )
        entry.manual = 'policy';
      else if (item.kind === 'skills' ? options.includeSkills : options.includeInstructions) {
        const text = read(file, 131072);
        if (text && reviewed(text)) {
          entry.content = text;
          warnings.add('review-content');
        } else entry.manual = 'sensitive';
      } else entry.manual = 'metadata';
      if (entry.manual) warnings.add('manual');
      components.push(entry);
    } catch {
      excluded++;
    }
  }
  if (excluded) warnings.add('excluded');
  components.sort((a, b) => {
    const key = (e: Entry) => [e.agent, e.scope, e.path, e.name].join('/');
    return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
  });
  const profile: Profile = {
    schemaVersion: 1,
    portharnessVersion: version,
    createdAt: new Date().toISOString(),
    os: process.platform,
    agents: report.agents.map(({ id }) => ({ id, version: null })),
    scopes: options.scope ? [options.scope] : ['user', 'project'],
    components,
    requiredEnv: references(components),
    warnings: [...warnings].sort(),
    excluded,
  };
  return validate(profile);
}

export async function detectVersions(profile: Profile) {
  for (const adapter of agents) {
    const record = profile.agents.find((a) => a.id === adapter.id);
    if (record) record.version = (await discoverAgent(adapter)).version;
  }
  return validate(profile);
}
