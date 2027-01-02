import { safePath } from '../core/secrets.js';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { agents, type AgentAdapter, type AgentReport, type Location } from '../core/agents.js';
import { findInstallation } from './agent-executable.js';
import { isLocal, projectRoot } from './paths.js';

function displayPath(absolute: string, portable: string, showPaths: boolean) {
  return showPaths ? safePath(absolute) : safePath(portable);
}

function configurations(
  adapter: AgentAdapter,
  home: string,
  project: string,
  showPaths: boolean,
  warnings: string[],
) {
  const override = process.env[adapter.homeVariable];
  const userDirectory = override ? resolve(override) : join(home, '.' + adapter.id);
  const userLabel = override ? `<${adapter.homeVariable}>` : `<home>/.${adapter.id}`;

  function location(scope: Location['scope'], name: string, directory = false): Location {
    const globalState = name === '.claude.json' && !override;
    const root = scope === 'project' ? project : globalState ? home : userDirectory;
    const label = scope === 'project' ? '<project>' : globalState ? '<home>' : userLabel;
    const path = join(root, name);
    const portable = name ? label + '/' + name : label;
    let exists: boolean | null = null;
    if (!isLocal(path, process.platform)) {
      warnings.push('Skipped a non-local configuration path.');
    } else {
      try {
        const stat = statSync(path, { throwIfNoEntry: false });
        exists = stat ? (directory ? stat.isDirectory() : stat.isFile()) : false;
      } catch {
        warnings.push('Some configuration locations could not be checked.');
      }
    }
    return { scope, path: displayPath(path, portable, showPaths), exists };
  }

  const configurationDirectory = location('user', '', true);
  const configurationFiles = [
    ...adapter.userSettings.map((name) => location('user', name)),
    ...adapter.projectSettings.map((name) => location('project', name)),
  ];
  const instructionFiles = [
    ...adapter.instructions.map((name) => location('user', name)),
    ...adapter.instructions.map((name) => location('project', name)),
  ];
  const configurationFound = [
    configurationDirectory,
    ...configurationFiles,
    ...instructionFiles,
  ].some((item) => item.exists);
  return { configurationFound, configurationDirectory, configurationFiles, instructionFiles };
}

export async function discoverAgent(
  adapter: AgentAdapter,
  showPaths = false,
): Promise<AgentReport> {
  const warnings: string[] = [];
  const report: AgentReport = {
    id: adapter.id,
    name: adapter.name,
    status: 'error',
    version: null,
    installationMethod: 'unknown',
    executable: null,
    configurationFound: false,
    configurationDirectory: { scope: 'user', path: `<${adapter.homeVariable}>`, exists: null },
    configurationFiles: [],
    instructionFiles: [],
    warnings,
  };
  try {
    const home = homedir();
    const project = projectRoot(process.cwd());
    Object.assign(report, configurations(adapter, home, project, showPaths, warnings));
    const installation = await findInstallation(adapter, home, project, warnings);
    const { executable, version, installationMethod } = installation;
    if (executable) {
      const portable = executable.startsWith(join(home, '.local/bin') + sep)
        ? '<home>/.local/bin/' + basename(executable)
        : '<path>/' + basename(executable);
      report.executable = displayPath(executable, portable, showPaths);
      report.version = version;
      report.installationMethod = installationMethod;
      report.status = version ? 'detected' : 'unverified';
    } else {
      report.status = report.configurationFound ? 'configuration_only' : 'not_installed';
    }
  } catch {
    warnings.push('Discovery failed. Check local filesystem access.');
  }
  report.warnings = [...new Set(warnings)];
  return report;
}

export function discoverAgents() {
  return Promise.all(agents.map((adapter) => discoverAgent(adapter)));
}
