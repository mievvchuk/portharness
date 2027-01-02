import { containsSecret } from '../core/secrets.js';
import { isDeepStrictEqual } from 'node:util';
import { parse, stringify } from 'smol-toml';
import type { AgentId } from '../core/agents.js';
import { safeName } from '../inventory/files.js';
import { check, json, table, type Definition } from './model.js';

const variable = /^[A-Z_][A-Z0-9_]{0,79}$/;
const forbidden =
  /^(?:sh|bash|zsh|fish|cmd|powershell|pwsh|wscript|cscript|eval|env|sudo)(?:\.exe)?$/i;
export function allowed(d: Definition, agent: AgentId) {
  const claude = agent === 'claude';
  if (
    [d.bearer, ...(d.env ?? []).flatMap((v) => [v.key, v.variable])].some(
      (v) => v && (containsSecret(v) || /^[A-Z0-9]{32,}$/.test(v)),
    )
  )
    return false;
  if (claude && (d.bearer !== undefined || d.enabled !== undefined)) return false;
  if (d.transport === 'http') {
    return (
      !d.command &&
      !d.args &&
      !d.env &&
      !!d.url &&
      /^https:\/\/[a-z0-9.-]+(?::\d{1,5})?(?:\/(?:api\/)?(?:mcp|sse))?\/?$/i.test(d.url) &&
      URL.canParse(d.url) &&
      new URL(d.url).hostname.split('.').every((label) => safeName(label) === label) &&
      !/^https:\/\/(localhost|[0-9.]+)(?:[/:]|$)/i.test(d.url) &&
      (!d.bearer || variable.test(d.bearer))
    );
  }
  return (
    d.transport === 'stdio' &&
    !d.url &&
    !d.bearer &&
    !!d.command &&
    /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(d.command) &&
    safeName(d.command) === d.command &&
    !forbidden.test(d.command) &&
    !/^(con|prn|aux|nul|com\d|lpt\d)(?:\.|$)|\.$/i.test(d.command) &&
    (!d.args ||
      (d.args.length <= 16 &&
        d.args.every(
          (arg) =>
            /^(?:--?(?:yes|stdio|quiet|verbose|offline|read-only|y)|stdio|(?:@[a-z0-9_-]+\/)?[a-z0-9_-]*mcp[a-z0-9_-]*)$/i.test(
              arg,
            ) && !/(secret|token|password|sk-|[a-z0-9]{32})/i.test(arg),
        ))) &&
    (!d.env ||
      (d.env.length <= 32 &&
        new Set(d.env.map((v) => v.key)).size === d.env.length &&
        d.env.every(
          (v) =>
            variable.test(v.variable) && variable.test(v.key) && (claude || v.key === v.variable),
        )))
  );
}

export function nativeDefinition(d: Definition, agent: AgentId) {
  const claude = agent === 'claude';
  const raw: Record<string, unknown> = claude ? { type: d.transport } : {};
  if (d.enabled !== undefined) raw.enabled = d.enabled;
  if (d.url) raw.url = d.url;
  if (d.bearer) raw.bearer_token_env_var = d.bearer;
  if (d.command) raw.command = d.command;
  if (d.args?.length) raw.args = d.args;
  if (d.env?.length) {
    if (claude)
      raw.env = Object.fromEntries(d.env.map((v) => [v.key, '$' + '{' + v.variable + '}']));
    else raw.env_vars = d.env.map((v) => v.variable);
  }
  return raw;
}

export function definition(value: unknown, agent: AgentId): Definition | undefined {
  if (!table(value)) return;
  const d: Definition =
    value.url !== undefined
      ? { transport: 'http', url: String(value.url) }
      : { transport: 'stdio', command: String(value.command) };
  if (typeof value.enabled === 'boolean') d.enabled = value.enabled;
  if (typeof value.bearer_token_env_var === 'string') d.bearer = value.bearer_token_env_var;
  if (
    Array.isArray(value.args) &&
    value.args.every((v) => typeof v === 'string') &&
    value.args.length
  )
    d.args = [...value.args];
  if (table(value.env) && Object.keys(value.env).length) {
    const env = value.env;
    d.env = Object.keys(env)
      .sort()
      .map((key) => ({
        key,
        variable:
          typeof env[key] === 'string'
            ? (/^\$\{([A-Z_][A-Z0-9_]*)\}$/.exec(env[key])?.[1] ?? '')
            : '',
      }));
  }
  if (
    Array.isArray(value.env_vars) &&
    value.env_vars.every((v) => typeof v === 'string') &&
    value.env_vars.length
  )
    d.env = value.env_vars.map((key) => ({ key, variable: key }));
  if (!allowed(d, agent)) return;
  const normalized = { ...value };
  if (agent === 'claude' && normalized.type === undefined && d.transport === 'stdio')
    normalized.type = 'stdio';
  if (normalized.type === 'streamable-http') normalized.type = 'http';
  if (Array.isArray(normalized.args) && !normalized.args.length) delete normalized.args;
  if (table(normalized.env) && !Object.keys(normalized.env).length) delete normalized.env;
  if (isDeepStrictEqual(plain(normalized), nativeDefinition(d, agent))) return d;
  return;
}

function plain(value: unknown): unknown {
  if (typeof value === 'number')
    check(
      Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)),
      'Cannot preserve numeric precision.',
    );
  if (Array.isArray(value)) return value.map(plain);
  if (table(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  return value;
}
export function configuration(text: string | null, agent: AgentId) {
  const claude = agent === 'claude';
  const raw: unknown =
    text === null
      ? {}
      : claude
        ? json(text)
        : parse(text, { maxDepth: 32, unsafeKeyBehaviour: 'throw' });
  check(table(raw));
  const key = claude ? 'mcpServers' : 'mcp_servers';
  if (!Object.hasOwn(raw, key)) raw[key] = {};
  const servers = raw[key];
  check(table(servers));
  function serialize() {
    const output = claude ? JSON.stringify(raw, null, 2) + '\n' : stringify(raw, { maxDepth: 32 });
    check(Buffer.byteLength(output) <= 1048576);
    const round = claude
      ? json(output)
      : parse(output, { maxDepth: 32, unsafeKeyBehaviour: 'throw' });
    check(isDeepStrictEqual(plain(round), plain(raw)), 'Lossy configuration rewrite blocked.');
    return output;
  }
  return { servers, serialize };
}
