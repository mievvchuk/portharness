import { containsSecret, placeholder, sensitiveKey } from '../core/secrets.js';
import { table } from '../profile/model.js';
import type { Emit } from './rules.js';

export function inspectServer(raw: Record<string, unknown>, emit: Emit) {
  const command = typeof raw.command === 'string' ? raw.command.trim() : '';
  const args = Array.isArray(raw.args)
    ? raw.args.filter((a): a is string => typeof a === 'string')
    : [];
  const exe = command
    .split(/[\\/]/)
    .at(-1)
    ?.replace(/\.(exe|cmd|bat)$/i, '')
    .toLowerCase();
  const text = [command, ...args].join(' ');
  if (
    raw.headersHelper ||
    /^(?:bash|sh|zsh|fish|cmd|powershell|pwsh|wscript|cscript)$/.test(exe ?? '')
  )
    emit('mcp.shell');
  if (/[;&|]\s*\w|\$\(|\x60|(?:^|\s)(?:-e|--eval|-encodedcommand)\s/i.test(text))
    emit('mcp.pattern');
  if (/^(?:[a-z]:[\\/]|[\\/]|~|\$|%)/i.test(command)) emit('mcp.location');
  else if (/[\\/]/.test(command)) emit('mcp.relative');
  if (
    /^(npx|uvx|bunx|pnpm|npm)$/.test(exe ?? '') &&
    !args.some((a) => /(?:@|==)\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(a))
  )
    emit('mcp.package');
  if (typeof raw.url === 'string') {
    try {
      const url = new URL(raw.url);
      if (url.protocol === 'http:')
        emit(
          /^(?:localhost\.?|127(?:\.\d+){3}|\[::1\])$/i.test(url.hostname)
            ? 'mcp.loopback'
            : 'mcp.http',
        );
      if (url.password || url.username) emit('mcp.auth');
      for (const [key, value] of url.searchParams)
        if (sensitiveKey.test(key) && value && !placeholder(value)) emit('secret.candidate');
    } catch {
      emit('scan.invalid', true);
    }
  }
  for (const group of [raw.env, raw.headers, raw.http_headers, raw.oauth]) {
    if (!table(group)) continue;
    for (const [key, value] of Object.entries(group)) {
      if (typeof value !== 'string' || !value || placeholder(value)) continue;
      if (/^(?:authorization|proxy-authorization|x-api-key|client_secret)$/i.test(key))
        emit('mcp.auth');
      else if (sensitiveKey.test(key) || containsSecret(value)) emit('secret.candidate');
    }
  }
  if (typeof raw.bearer_token === 'string' && raw.bearer_token && !placeholder(raw.bearer_token))
    emit('mcp.auth');
  if (
    containsSecret(text) ||
    args.some(
      (a, i) =>
        /^--(?:password|token|api-key|secret)$/i.test(a) &&
        !!args[i + 1] &&
        !placeholder(args[i + 1] ?? ''),
    )
  )
    emit('secret.candidate');
  const refs = [
    ...(Array.isArray(raw.env_vars) ? raw.env_vars : []),
    ...Object.keys(table(raw.env) ? raw.env : {}),
    raw.bearer_token_env_var,
    ...(table(raw.env_http_headers) ? Object.values(raw.env_http_headers) : []),
  ];
  if (
    refs.some(
      (v) =>
        typeof v === 'string' &&
        /^(?:NODE_OPTIONS|LD_PRELOAD|DYLD_INSERT_LIBRARIES|PYTHONPATH|PATH|SSH_AUTH_SOCK|AWS_SECRET_ACCESS_KEY)$/i.test(
          v,
        ),
    ) ||
    /\$\{(?:PATH|HOME|SSH_AUTH_SOCK|AWS_SECRET_ACCESS_KEY)\}/i.test(text)
  )
    emit('mcp.environment');
}
