import { statusLabels, type AgentId, type AgentSummary } from './agents.js';
import type { RuntimeInfo } from './runtime.js';

const tools = { npm: 'npm', git: 'Git', python: 'Python' } as const;
export type Tool = keyof typeof tools;
export type ProbeResult =
  { version: string } | { error: 'missing' | 'denied' | 'timeout' | 'invalid' | 'failed' };

export interface Check {
  id: 'os' | 'architecture' | 'node' | Tool | AgentId;
  name: string;
  category: 'required' | 'recommended' | 'informational';
  status: 'passed' | 'warning' | 'failed';
  version?: string;
  message: string;
  resolution?: string;
}

function toolCheck(id: Tool, result: ProbeResult): Check {
  const name = tools[id];
  const base = { id, name, category: 'recommended' } as const;
  if ('version' in result) {
    return { ...base, status: 'passed', version: result.version, message: 'Available' };
  }

  const problems = {
    missing: ['Not found on PATH', `Install ${name} or add it to PATH.`],
    denied: ['Permission denied', `Check execute permissions for ${name}.`],
    timeout: ['Version check timed out', `Check whether ${name} starts normally.`],
    invalid: ['Unrecognized version', `Verify the ${name} installation on PATH.`],
    failed: ['Version check failed', `Verify the ${name} installation on PATH.`],
  } as const;
  const [message, resolution] = problems[result.error];
  return { ...base, status: 'warning', message, resolution };
}

function agentCheck(agent: AgentSummary): Check {
  const base = { id: agent.id, name: agent.name, category: 'recommended' } as const;
  if (agent.status === 'detected' && agent.version) {
    return { ...base, status: 'passed', version: agent.version, message: 'Available' };
  }
  return {
    ...base,
    status: 'warning',
    message: statusLabels[agent.status],
    resolution: `Run "portharness agents inspect ${agent.id}" for details.`,
  };
}

export async function diagnose(
  info: RuntimeInfo,
  probe: (id: Tool) => Promise<ProbeResult>,
  discover: () => Promise<AgentSummary[]>,
) {
  const [toolChecks, reports] = await Promise.all([
    Promise.all((Object.keys(tools) as Tool[]).map(async (id) => toolCheck(id, await probe(id)))),
    discover(),
  ]);
  const { node } = info;
  const checks: Check[] = [
    {
      id: 'os',
      name: 'Operating system',
      category: 'informational',
      status: 'passed',
      message: info.os,
    },
    {
      id: 'architecture',
      name: 'Architecture',
      category: 'informational',
      status: 'passed',
      message: info.architecture,
    },
    {
      id: 'node',
      name: 'Node.js',
      category: 'required',
      version: node.version,
      ...(node.compatible
        ? { status: 'passed', message: 'Compatible' }
        : {
            status: 'failed',
            message: 'Incompatible',
            resolution: `Use a Node.js version matching ${node.required}.`,
          }),
    },
    ...toolChecks,
    ...reports.map(agentCheck),
  ];

  const summary = { passed: 0, warning: 0, failed: 0 };
  for (const check of checks) summary[check.status]++;
  return { version: info.version, checks, summary };
}

export type DoctorReport = Awaited<ReturnType<typeof diagnose>>;
