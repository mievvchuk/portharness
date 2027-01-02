import { json } from '../profile/model.js';
import { parse } from 'smol-toml';
import { readText, safeName } from './files.js';
import type { Server, Source, Warn } from './model.js';

type Table = Record<string, unknown>;
function table(value: unknown): value is Table {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === null || Object.getPrototypeOf(value) === Object.prototype)
  );
}
function strings(value: unknown) {
  return table(value) && Object.values(value).every((v) => typeof v === 'string');
}
function describe(data: Table, claude: boolean) {
  const type = data.type ?? (claude ? 'stdio' : data.url !== undefined ? 'http' : 'stdio');
  const transport: Server['transport'] =
    type === 'stdio' || type === 'http'
      ? type
      : claude && type === 'streamable-http'
        ? 'http'
        : claude && (type === 'sse' || type === 'ws')
          ? type
          : 'unknown';
  const headers = [data.headers, data.http_headers, data.env_http_headers];
  const authKey = (key: unknown) =>
    typeof key === 'string' && /auth|token|password|api[-_]?key|secret|cookie/i.test(key);
  const authConfigured =
    [
      data.oauth,
      data.bearer_token_env_var,
      data.bearer_token,
      data.headersHelper,
      data.scopes,
    ].some((v) => v !== undefined) ||
    (Array.isArray(data.env_vars) && data.env_vars.some(authKey)) ||
    [...headers, data.env].some((group) => table(group) && Object.keys(group).some(authKey));
  const valid =
    transport !== 'unknown' &&
    (transport === 'stdio'
      ? typeof data.command === 'string' && Boolean(data.command.trim()) && data.url === undefined
      : typeof data.url === 'string' && Boolean(data.url.trim()) && data.command === undefined) &&
    (data.args === undefined ||
      (Array.isArray(data.args) && data.args.every((v) => typeof v === 'string'))) &&
    [...headers, data.env].every((group) => group === undefined || strings(group)) &&
    (claude || data.enabled === undefined || typeof data.enabled === 'boolean');
  return { transport, authConfigured, valid };
}
export type InspectServer = (server: Server, data: Table) => void;
function definitions(
  record: Table,
  location: Source,
  warn: Warn,
  local = false,
  shared = false,
  inspect?: InspectServer,
) {
  const result: Server[] = [];
  const claude = location.agent === 'claude';
  const definitions = record[claude ? 'mcpServers' : 'mcp_servers'];
  if (definitions === undefined) {
    if (shared) warn('Missing mcpServers table.');
    return result;
  }
  if (!table(definitions)) {
    warn('Invalid server table.');
    return result;
  }
  const names = Object.keys(definitions).sort();
  if (names.length > 256) warn('Server limit reached.');
  for (const key of names.slice(0, 256)) {
    const value = definitions[key];
    const config = table(value) ? value : {};
    const name = safeName(key);
    const fields = describe(config, claude);
    const valid = fields.valid && name !== '[redacted]';
    if (!valid) warn('Invalid or unsupported MCP definition.');
    const enabled = !claude && typeof config.enabled === 'boolean' ? config.enabled : null;
    const server: Server = {
      ...location,
      kind: 'mcp',
      name,
      ...fields,
      valid,
      enabled,
      local,
      conflict: false,
    };
    inspect?.(server, config);
    result.push(server);
  }
  return result;
}

function configuration(file: string, claude: boolean, warn: Warn) {
  const text = readText(file, warn);
  if (text === undefined) return;
  try {
    const data: unknown = claude
      ? json(text)
      : parse(text, { maxDepth: 32, unsafeKeyBehaviour: 'throw' });
    if (table(data)) return data;
  } catch {
    /* Parser errors may contain credentials. */
  }
  warn('Malformed or unsupported MCP configuration.');
}

export function servers(file: string, location: Source, warn: Warn, inspect?: InspectServer) {
  const shared = location.agent === 'claude';
  const data = configuration(file, shared, warn);
  return data ? definitions(data, location, warn, false, shared, inspect) : [];
}

export function claudeServers(
  file: string,
  path: string,
  project: string,
  scope: Source['scope'] | undefined,
  warn: Warn,
  shared: Server[],
  inspect?: InspectServer,
) {
  const data = configuration(file, true, warn);
  const result: Server[] = [];
  if (data) {
    if (scope !== 'project')
      result.push(
        ...definitions(data, { agent: 'claude', scope: 'user', path }, warn, false, false, inspect),
      );
    const projects = data.projects;
    if (projects !== undefined && !table(projects)) warn('Invalid projects table.');
    if (table(projects) && Object.hasOwn(projects, project)) {
      const current = projects[project];
      if (!table(current)) warn('Invalid local project configuration.');
      else {
        if (scope !== 'user')
          result.push(
            ...definitions(
              current,
              { agent: 'claude', scope: 'project', path },
              warn,
              true,
              false,
              inspect,
            ),
          );
        const disabled = current.disabledMcpServers;
        if (Array.isArray(disabled) && disabled.every((v) => typeof v === 'string')) {
          const names = new Set(disabled);
          for (const server of [...result, ...shared])
            if (names.has(server.name)) server.enabled = false;
        } else if (disabled !== undefined) warn('Invalid disabled server list.');
      }
    }
  }
  return [...result, ...shared];
}
