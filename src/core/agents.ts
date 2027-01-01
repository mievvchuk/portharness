export type AgentId = 'claude' | 'codex';
export type AgentStatus =
  'detected' | 'unverified' | 'not_installed' | 'configuration_only' | 'error';
export type InstallationMethod = 'native' | 'npm' | 'homebrew' | 'winget' | 'unknown';

export interface AgentAdapter {
  id: AgentId;
  name: string;
  homeVariable: 'CLAUDE_CONFIG_DIR' | 'CODEX_HOME';
  packageName: string;
  entries: readonly string[];
  versionPattern: RegExp;
  userSettings: readonly string[];
  projectSettings: readonly string[];
  instructions: readonly string[];
}

export const agents = [
  {
    id: 'claude',
    name: 'Claude Code',
    homeVariable: 'CLAUDE_CONFIG_DIR',
    packageName: '@anthropic-ai/claude-code',
    entries: ['cli.js', 'bin/claude.exe'],
    versionPattern: /^(\d{1,5}\.\d{1,5}\.\d{1,5}(?:-(?:alpha|beta|rc)\.\d{1,8})?) \(Claude Code\)$/,
    userSettings: ['settings.json', '.claude.json'],
    projectSettings: ['.claude/settings.json', '.claude/settings.local.json'],
    instructions: ['CLAUDE.md'],
  },
  {
    id: 'codex',
    name: 'OpenAI Codex CLI',
    homeVariable: 'CODEX_HOME',
    packageName: '@openai/codex',
    entries: ['bin/codex.js'],
    versionPattern: /^codex-cli (\d{1,5}\.\d{1,5}\.\d{1,5}(?:-(?:alpha|beta|rc)\.\d{1,8})?)$/,
    userSettings: ['config.toml'],
    projectSettings: ['.codex/config.toml'],
    instructions: ['AGENTS.md', 'AGENTS.override.md'],
  },
] as const satisfies readonly AgentAdapter[];

export interface Location {
  scope: 'user' | 'project';
  path: string;
  exists: boolean | null;
}

export interface AgentSummary {
  id: AgentId;
  name: string;
  status: AgentStatus;
  version: string | null;
  installationMethod: InstallationMethod;
  configurationFound: boolean;
  warnings: string[];
}

export interface AgentReport extends AgentSummary {
  executable: string | null;
  configurationDirectory: Location;
  configurationFiles: Location[];
  instructionFiles: Location[];
}

export const statusLabels: Record<AgentStatus, string> = {
  detected: 'Detected',
  unverified: 'Unverified',
  not_installed: 'Not installed',
  configuration_only: 'Configuration only',
  error: 'Discovery error',
};

export function overview(version: string, reports: AgentReport[]) {
  const summary = { detected: 0, unverified: 0, not_installed: 0, configuration_only: 0, error: 0 };
  const agents = reports.map(
    ({ id, name, status, version, installationMethod, configurationFound, warnings }) => {
      summary[status]++;
      return { id, name, status, version, installationMethod, configurationFound, warnings };
    },
  );
  return { version, agents, summary };
}

export type AgentOverview = ReturnType<typeof overview>;
