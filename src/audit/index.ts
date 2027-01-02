import { inventory } from '../inventory/index.js';
import type { Options, Server } from '../inventory/model.js';
import { nativeDefinition } from '../profile/config.js';
import { context, destination, portable, type Context } from '../profile/paths.js';
import { load } from '../profile/validate.js';
import { auditBackups } from './backups.js';
import { inspectServer } from './mcp.js';
import { inspectSkill, inspectText } from './skill.js';
import { finding, severities, type Severity, type Rule, type Emit, type Finding } from './rules.js';

export interface AuditOptions extends Options {
  strict?: boolean;
  profile?: string;
  backups?: boolean;
  severity?: Severity;
}

export function audit(version: string, options: AuditOptions, ctx: Context = context()) {
  const mode = options.backups ? 'backups' : options.profile !== undefined ? 'profile' : 'local';
  const findings: Finding[] = [];
  let complete = true,
    checked = 0,
    failed = false;
  function reporter(component: string, location: string): Emit {
    const seen = new Set<Rule>();
    return (id, incomplete = false) => {
      if (incomplete) complete = false;
      if (!seen.has(id)) findings.push(finding(id, component, location));
      seen.add(id);
    };
  }
  const general = reporter(mode, 'selected sources');
  try {
    if (mode === 'backups') checked = auditBackups(ctx, (ref) => reporter('backup', ref));
    else if (options.profile !== undefined) {
      const profile = load(options.profile);
      if (profile.excluded || profile.warnings.includes('partial'))
        general('scan.incomplete', true);
      for (const entry of profile.components) {
        if (
          (options.agent && options.agent !== entry.agent) ||
          (options.scope && options.scope !== entry.scope)
        )
          continue;
        const emit = reporter(entry.kind, entry.agent + '/' + entry.scope + '/' + ++checked);
        if (entry.manual) emit('profile.manual', true);
        if (entry.content) inspectText(entry.content, emit);
        if (entry.definition) inspectServer(nativeDefinition(entry.definition, entry.agent), emit);
      }
    } else {
      const risks = new WeakMap<Server, Rule[]>();
      const budget = { bytes: 8 * 1024 * 1024, entries: 4096 };
      const report = inventory(version, options, undefined, undefined, ctx, (server, data) => {
        const ids = new Set<Rule>();
        inspectServer(data, (id) => ids.add(id));
        risks.set(server, [...ids]);
      });
      for (const warning of report.warnings)
        general(warning.includes('symbolic link') ? 'scan.link' : 'scan.incomplete', true);
      for (const item of report.items) {
        if (item.kind === 'instructions') continue;
        const emit = reporter(item.kind, item.agent + '/' + item.scope + '/' + ++checked);
        if (!item.valid) emit('scan.invalid', true);
        if (item.conflict) emit('scan.conflict');
        if (item.kind === 'mcp') {
          for (const id of risks.get(item) ?? (['scan.incomplete'] as const))
            emit(id, id === 'scan.invalid' || id === 'scan.incomplete');
        } else {
          try {
            if (budget.entries <= 0) {
              emit('skill.limit', true);
              break;
            }
            inspectSkill(destination(ctx, { ...item, path: portable(item.path) }), emit, budget);
          } catch {
            emit('scan.incomplete', true);
          }
        }
      }
    }
  } catch {
    failed = true;
    general(mode === 'profile' ? 'profile.invalid' : 'scan.incomplete', true);
  }
  const rank = (s: Severity) => severities.indexOf(s);
  findings.sort(
    (a, b) => rank(a.severity) - rank(b.severity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const blocking = findings.filter((f) =>
    options.strict ? rank(f.severity) <= 2 : f.evidence === 'confirmed' && rank(f.severity) <= 1,
  ).length;
  const visible = findings.filter(
    (f) => rank(f.severity) <= rank(options.severity ?? 'informational'),
  );
  const status = failed || blocking || (options.strict && !complete) ? 1 : 0;
  return {
    version,
    mode,
    strict: !!options.strict,
    complete,
    checked,
    findings: visible,
    summary: { total: findings.length, hidden: findings.length - visible.length, blocking },
    status,
  };
}
export type Audit = ReturnType<typeof audit>;
