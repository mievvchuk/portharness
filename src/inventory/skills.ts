import { join } from 'node:path';
import { isAlias, isNode, isMap, parseDocument, visit } from 'yaml';
import { directories, present, readText, safeName } from './files.js';
import type { Skill, Source, Warn } from './model.js';

function metadata(text: string) {
  const doc = parseDocument(text, {
    schema: 'core',
    prettyErrors: false,
    logLevel: 'error',
    resolveKnownTags: false,
  });
  if (doc.errors.length || doc.warnings.length || !isMap(doc.contents)) throw Error();
  let count = 0;
  visit(doc, (_, node, path) => {
    if (
      ++count > 512 ||
      path.length > 20 ||
      isAlias(node) ||
      (isNode(node) && (node.tag || ('anchor' in node && node.anchor)))
    )
      throw Error();
  });
  return doc;
}

function flag(value: unknown, invert = false) {
  if (value === undefined) return null;
  if (typeof value !== 'boolean') throw Error();
  return invert ? !value : value;
}

export function parseSkill(text: string, folder: string, claude: boolean, policy?: string) {
  const fallback = safeName(folder);
  try {
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
    const start = lines.shift()?.trim() === '---';
    const end = lines.findIndex((line) => line.trimEnd() === '---');
    if (start && end < 0) throw Error();
    const doc = start && end > 0 ? metadata(lines.slice(0, end).join('\n')) : undefined;
    const raw: unknown = doc?.get('name');
    const description: unknown = doc?.get('description');
    const name = typeof raw === 'string' ? safeName(raw) : fallback;
    const valid =
      name !== '[redacted]' &&
      (typeof raw === 'string' || (claude && raw === undefined)) &&
      (typeof description === 'string'
        ? Boolean(description.trim())
        : claude && description === undefined);
    const modelInvocable = claude
      ? flag(doc?.get('disable-model-invocation'), true)
      : flag(
          policy === undefined
            ? undefined
            : metadata(policy).getIn(['policy', 'allow_implicit_invocation']),
        );
    return {
      name,
      valid,
      modelInvocable,
      userInvocable: claude ? flag(doc?.get('user-invocable')) : null,
    };
  } catch {
    return { name: fallback, valid: false, modelInvocable: null, userInvocable: null };
  }
}

export function skills(
  root: string,
  source: (file: string) => Source,
  warn: Warn,
  budget: { remaining: number },
) {
  const result: Skill[] = [];
  for (const folder of directories(root, warn, 512, true)) {
    if (budget.remaining-- <= 0) {
      warn('Skill limit reached.');
      break;
    }
    const base = join(root, folder);
    const file = join(base, 'SKILL.md');
    const text = readText(file, warn, 16384, true);
    if (text === undefined) continue;
    const location = source(file);
    const claude = location.agent === 'claude';
    const policy = claude ? undefined : readText(join(base, 'agents/openai.yaml'), warn, 16384);
    const fields = parseSkill(text, folder, claude, policy);
    if (!fields.valid) warn('Invalid or unsupported Skill metadata.');
    result.push({
      ...location,
      ...fields,
      kind: 'skills',
      conflict: false,
      scripts: present(join(base, 'scripts'), warn, true),
      resources: ['assets', 'references', 'resources'].some((dir) =>
        present(join(base, dir), warn, true),
      ),
    });
  }
  return result;
}
