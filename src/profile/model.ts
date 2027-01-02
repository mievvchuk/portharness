import type { AgentId } from '../core/agents.js';
import type { Kind, Scope } from '../inventory/model.js';

export interface Target {
  agent: AgentId;
  scope: Scope;
  kind: Kind;
  path: string;
}
export interface Definition {
  transport: 'stdio' | 'http';
  url?: string;
  command?: string;
  args?: string[];
  env?: { key: string; variable: string }[];
  bearer?: string;
  enabled?: boolean;
}
export interface Entry extends Target {
  name: string;
  content?: string;
  definition?: Definition;
  manual?:
    | 'metadata'
    | 'unsupported'
    | 'resources'
    | 'policy'
    | 'local'
    | 'invalid'
    | 'sensitive'
    | 'platform'
    | 'conflict';
}
export interface Profile {
  schemaVersion: 1;
  portharnessVersion: string;
  createdAt: string;
  os: string;
  agents: { id: AgentId; version: string | null }[];
  scopes: Scope[];
  components: Entry[];
  requiredEnv: string[];
  warnings: string[];
  excluded: number;
}
export class ProfileError extends Error {}
export function check(test: unknown, message = 'Invalid or unsafe profile.'): asserts test {
  if (!test) throw new ProfileError(message);
}
export function table(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  );
}
export function json(text: string): unknown {
  // Check member uniqueness before JSON.parse collapses duplicate keys.
  const stack: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}[\]]/g)) {
    const token = match[0];
    if (token === '{' || token === '[') {
      stack.push(new Set());
      check(stack.length <= 40);
    } else if (token === '}' || token === ']') stack.pop();
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0, -1)) as string;
      const keys = stack.at(-1);
      check(keys && !keys.has(key) && !['__proto__', 'prototype', 'constructor'].includes(key));
      keys.add(key);
    }
  }
  return JSON.parse(text);
}
