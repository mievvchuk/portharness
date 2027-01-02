import { containsSecret } from '../core/secrets.js';
import { Ajv } from 'ajv';
import { resolve } from 'node:path';
import { safeName } from '../inventory/files.js';
import { parseSkill } from '../inventory/skills.js';
import { allowed } from './config.js';
import { check, json, ProfileError, type Profile, type Entry } from './model.js';
import { fold, read, validateTarget } from './paths.js';
import schema from './profile.schema.json' with { type: 'json' };

const valid = new Ajv({ ownProperties: true, strict: true }).compile<Profile>(schema);
export const limit = 4 * 1024 * 1024;
export function references(entries: Entry[]) {
  return [
    ...new Set(
      entries.flatMap(({ definition: d }) => [
        ...(d?.env ?? []).map((v) => v.variable),
        ...(d?.bearer ? [d.bearer] : []),
      ]),
    ),
  ].sort();
}
export function reviewed(text: string) {
  return (
    Boolean(text) &&
    Buffer.byteLength(text) <= 131072 &&
    !/[\p{Cc}\p{Cf}]/u.test(text.replace(/[\r\n\t]/g, '')) &&
    !containsSecret(text) &&
    !/(?:\/(?:home|Users)\/|[a-z]:[\\/]Users[\\/])/i.test(text)
  );
}
export function validate(value: unknown): Profile {
  check(valid(value), 'Invalid profile schema or unsupported version. Use a version 1 profile.');
  check(new Date(value.createdAt).toISOString() === value.createdAt);
  check(new Set(value.agents.map((a) => a.id)).size === value.agents.length);
  const ids = new Set<string>();
  const names = new Set<string>();
  const spelling = new Map<string, string>();
  for (const entry of value.components) {
    const { name, agent, scope, kind, content, definition: d, manual } = entry;
    check(value.agents.some((a) => a.id === agent) && value.scopes.includes(scope));
    validateTarget(entry);
    const parts = entry.path.split('/');
    const namespace = parts[0] === 'project' ? '' : agent;
    for (let n = 1; n <= parts.length; n++) {
      const prefix = namespace + '/' + parts.slice(0, n).join('/');
      const prior = spelling.get(fold(prefix));
      check(prior === undefined || prior === prefix, 'Conflicting path spellings.');
      spelling.set(fold(prefix), prefix);
    }
    check(name !== '[redacted]' && safeName(name) === name && !containsSecret(entry.path));
    const id = fold([agent, entry.path, kind === 'mcp' ? name : ''].join('/'));
    check(!ids.has(id), 'Duplicate profile destination.');
    ids.add(id);
    if (kind !== 'instructions' && !manual) {
      const key = fold(agent + '/' + kind + '/' + name);
      check(!names.has(key), 'Duplicate active component.');
      names.add(key);
    }
    if (kind === 'instructions') check(entry.path.endsWith('/' + name));
    if (kind === 'mcp') check(!content && !!manual !== !!d && (!d || allowed(d, agent)));
    else {
      check(!d && !!manual !== !!content);
      if (content) {
        check(reviewed(content), 'Unsafe content. Remove sensitive values and control characters.');
        if (kind === 'skills') {
          const fields = parseSkill(
            content,
            entry.path.split('/').at(-2) ?? '',
            agent === 'claude',
          );
          check(
            fields.valid &&
              fields.name === name &&
              (!content.startsWith('---') ||
                parseSkill(content.slice(0, 16384), name, agent === 'claude').valid),
          );
        }
      }
    }
  }
  check(JSON.stringify(references(value.components)) === JSON.stringify(value.requiredEnv));
  check(Buffer.byteLength(JSON.stringify(value)) <= limit);
  return value;
}
export function load(file: string) {
  try {
    check(!/^[\\/]{2}/.test(file), 'Network paths are unsupported.');
    const text = read(resolve(file), limit, false);
    check(text, 'Profile missing or empty.');
    return validate(json(text));
  } catch (error) {
    if (error instanceof ProfileError) throw error;
    throw new ProfileError('Cannot read profile. Check JSON and permissions.');
  }
}
