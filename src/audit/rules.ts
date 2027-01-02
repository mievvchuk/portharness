export const severities = ['critical', 'high', 'medium', 'low', 'informational'] as const;
export type Severity = (typeof severities)[number];
type Evidence = 'confirmed' | 'heuristic';
const rules = {
  'scan.incomplete': [
    'medium',
    'confirmed',
    'Required inspection was incomplete.',
    'Check access, supported formats and size limits.',
  ],
  'scan.link': [
    'high',
    'confirmed',
    'A linked location was skipped.',
    'Review the link and replace it with an approved local file.',
  ],
  'scan.invalid': [
    'medium',
    'confirmed',
    'Invalid or unsupported metadata.',
    'Check the documented syntax and field types.',
  ],
  'scan.conflict': [
    'medium',
    'confirmed',
    'Multiple entries use this name.',
    'Resolve duplicate definitions.',
  ],
  'profile.invalid': [
    'high',
    'confirmed',
    'Profile validation failed.',
    'Obtain a clean supported profile and validate it locally.',
  ],
  'profile.manual': [
    'low',
    'confirmed',
    'Content is unavailable or excluded.',
    'Review the source manually before migration.',
  ],
  'skill.executable': [
    'informational',
    'confirmed',
    'A script or executable resource is present.',
    'Review executable files before enabling the Skill.',
  ],
  'skill.download': [
    'low',
    'heuristic',
    'Text references a remote download.',
    'Review the source and verify downloaded artifacts independently.',
  ],
  'skill.shell': [
    'high',
    'heuristic',
    'Text resembles a risky shell operation.',
    'Review shell instructions before use.',
  ],
  'skill.credentials': [
    'high',
    'heuristic',
    'Text appears to request credential access.',
    'Remove unnecessary access to private data.',
  ],
  'skill.override': [
    'medium',
    'heuristic',
    'Text appears to override existing trust instructions.',
    'Review agent permissions and instruction boundaries.',
  ],
  'skill.escape': [
    'medium',
    'heuristic',
    'A reference may leave the Skill directory.',
    'Review relative paths and external dependencies.',
  ],
  'skill.control': [
    'medium',
    'confirmed',
    'Hidden control characters in text.',
    'Inspect with a control-aware text viewer.',
  ],
  'skill.limit': [
    'medium',
    'confirmed',
    'File or traversal limit exceeded.',
    'Inspect skipped resources separately.',
  ],
  'secret.candidate': [
    'high',
    'heuristic',
    'Possible embedded credential.',
    'Check privately, remove and rotate if exposed.',
  ],
  'mcp.auth': [
    'high',
    'confirmed',
    'An authentication field contains a literal value.',
    'Use a supported credential store or variable reference.',
  ],
  'mcp.http': [
    'high',
    'confirmed',
    'Remote endpoint uses plain HTTP.',
    'Use an authenticated HTTPS endpoint.',
  ],
  'mcp.loopback': [
    'informational',
    'confirmed',
    'Plain HTTP targets a loopback address.',
    'Keep development endpoints local.',
  ],
  'mcp.shell': [
    'medium',
    'confirmed',
    'An interpreter or helper can execute commands.',
    'Review the command and prefer a direct executable.',
  ],
  'mcp.pattern': [
    'high',
    'heuristic',
    'Command text resembles shell evaluation or chaining.',
    'Inspect arguments and remove unnecessary evaluation.',
  ],
  'mcp.relative': [
    'high',
    'confirmed',
    'Executable resolution depends on a relative path.',
    'Use a trusted installation outside the project.',
  ],
  'mcp.location': [
    'medium',
    'heuristic',
    'Executable location needs verification.',
    'Verify the source, owner and permissions.',
  ],
  'mcp.package': [
    'medium',
    'heuristic',
    'A package runner appears to lack an exact version.',
    'Pin and review the package version.',
  ],
  'mcp.environment': [
    'medium',
    'heuristic',
    'A process-control or sensitive environment reference is present.',
    'Restrict inherited variables and verify their purpose.',
  ],
  'backup.integrity': [
    'critical',
    'confirmed',
    'Backup checksum or recorded file state is inconsistent.',
    'Preserve the evidence and recover from a trusted copy.',
  ],
  'backup.invalid': [
    'high',
    'confirmed',
    'Backup structure or version is unsupported.',
    'Verify the backup format and original installation.',
  ],
  'backup.missing': [
    'high',
    'confirmed',
    'An operation references a missing snapshot.',
    'Locate the original snapshot before recovery.',
  ],
  'backup.extra': [
    'low',
    'confirmed',
    'Unexpected file in backup storage.',
    'Inspect the directory privately.',
  ],
  'backup.permissions': [
    'high',
    'confirmed',
    'Storage ownership or permissions are too broad.',
    'Restrict access to the owning account.',
  ],
  'backup.acl': [
    'low',
    'confirmed',
    'Windows access controls were not verified.',
    'Check the owner and ACL in Windows Security.',
  ],
  'backup.destination': [
    'medium',
    'confirmed',
    'Backup targets cannot be verified here.',
    'Retry from the original project with the same roots.',
  ],
  'backup.pending': [
    'medium',
    'confirmed',
    'Operation marker present. Work may be active or interrupted.',
    'Check for a running writer and follow the recovery guide.',
  ],
} as const satisfies Record<string, readonly [Severity, Evidence, string, string]>;
export type Rule = keyof typeof rules;
export type Emit = (id: Rule, incomplete?: boolean) => void;

export function finding(id: Rule, component: string, location: string) {
  const [severity, evidence, explanation, remediation] = rules[id];
  return {
    id,
    category: id.split('.')[0],
    severity,
    evidence,
    component,
    location,
    explanation,
    remediation,
  };
}
export type Finding = ReturnType<typeof finding>;
