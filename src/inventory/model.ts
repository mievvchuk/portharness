import type { AgentId } from '../core/agents.js';

export type Scope = 'user' | 'project';
export type Kind = 'skills' | 'mcp' | 'instructions';
export interface Options {
  agent?: AgentId;
  scope?: Scope;
  showPaths?: boolean;
  json?: boolean;
}
export interface Source {
  agent: AgentId;
  scope: Scope;
  path: string;
}
export interface Component extends Source {
  name: string;
  valid: boolean;
  conflict: boolean;
}
export interface Skill extends Component {
  kind: 'skills';
  scripts: boolean;
  resources: boolean;
  modelInvocable: boolean | null;
  userInvocable: boolean | null;
}
export interface Server extends Component {
  kind: 'mcp';
  transport: 'stdio' | 'http' | 'sse' | 'ws' | 'unknown';
  enabled: boolean | null;
  authConfigured: boolean;
  local: boolean;
}
export interface Instruction extends Component {
  kind: 'instructions';
}
export type Item = Skill | Server | Instruction;
export type Warn = (message: string) => void;
