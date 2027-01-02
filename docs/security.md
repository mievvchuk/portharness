# Security audit

Run the audit from a trusted installation in the intended project directory. It performs bounded offline checks and makes no configuration changes. It never runs a Skill, invokes an agent or MCP server, follows instructions, fetches a URL or tests authentication.

```sh
portharness audit
portharness audit --json
portharness audit --agent claude --scope user
portharness audit --agent codex --scope project --strict
portharness audit --severity medium --json
portharness audit --profile portharness.json --strict
portharness audit --backups --json
```

## Scope and policy

The default selects both agents and scopes using the [inventory search locations](inventory.md). Local audit examines Skill files and MCP definitions. Local instruction bodies are outside these checks. Profile mode validates the entire supplied file and inspects included content and definitions. Agent and scope filters apply to local or profile components. Profile validation always covers the entire document. Backup mode cannot be combined with profile, agent or scope options. All modes accept JSON, strict and severity options.

The severity filter sets the minimum displayed level. From highest to lowest the choices are critical, high, medium, low and informational. Filtering never changes the exit code or hides the total count. Evidence is either confirmed (an observed property) or heuristic (a pattern that needs review). A confirmed property does not establish compromise. Unknown provenance alone is not a finding.

| Code | Meaning                                                                                                                                                                                  |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | No blocking finding. Check completeness and hidden counts before relying on a partial report.                                                                                            |
| 1    | Execution failure, invalid profile or confirmed high or critical finding. Strict mode also fails on all medium or higher findings, including heuristics, and incomplete required checks. |
| 2    | Invalid arguments or incompatible options.                                                                                                                                               |

## Output contract

JSON reports contain version, mode (local, profile or backups), strict, complete, checked, findings, summary and status. Checked counts selected components or inspected backup directory entries. Summary gives total, hidden and blocking finding counts. Strict incompleteness can also block execution. Each finding supplies id, category, severity, evidence, component, location, explanation and remediation. Use the ID for automation. Locations are ordinal references inside the selected inventory or backup listing. They intentionally exclude user names, untrusted labels, raw text, command arguments, URLs and credential fragments. Filters or a different inventory can change ordinals. Each rule is reported once per location.

## Rule catalog

| IDs                                                | Default evidence and severity       | Scope                                                                     |
| -------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------- |
| scan.incomplete, scan.invalid, scan.conflict       | Confirmed medium                    | Missing coverage, invalid data or duplicate names                         |
| scan.link                                          | Confirmed high                      | A linked location was skipped                                             |
| profile.invalid                                    | Confirmed high                      | Profile validation or reading failed                                      |
| profile.manual                                     | Confirmed low                       | Component content excluded from inspection                                |
| skill.executable                                   | Confirmed informational             | Script extension or executable mode                                       |
| skill.download                                     | Heuristic low                       | Possible remote download                                                  |
| skill.shell, skill.credentials                     | Heuristic high                      | Risky shell text or credential requests                                   |
| skill.override, skill.escape                       | Heuristic medium                    | Trust overrides or references outside the directory                       |
| skill.control, skill.limit                         | Confirmed medium                    | Control characters or exceeded inspection bounds                          |
| secret.candidate                                   | Heuristic high                      | Potential literal credential                                              |
| mcp.auth, mcp.http, mcp.relative                   | Confirmed high                      | Literal authentication fields, remote cleartext HTTP or relative commands |
| mcp.loopback                                       | Confirmed informational             | HTTP loopback development address                                         |
| mcp.shell                                          | Confirmed medium                    | Interpreter or command helper                                             |
| mcp.package, mcp.pattern                           | Heuristic medium, high respectively | Potentially unpinned package or shell evaluation                          |
| mcp.location, mcp.environment                      | Heuristic medium                    | Executable location or sensitive process variables                        |
| backup.integrity                                   | Confirmed critical                  | Snapshot or original checksum mismatch                                    |
| backup.invalid, backup.missing, backup.permissions | Confirmed high                      | Invalid structure, missing referenced snapshot or unsafe POSIX access     |
| backup.pending, backup.destination                 | Confirmed medium                    | Operation marker, temporary file or unresolved destination                |
| backup.extra, backup.acl                           | Confirmed low                       | Unexpected entry or unverified Windows ACL                                |

## Limits and handling

The audit uses the existing inventory limits and [profile requirements](profiles.md). Skill inspection is limited to 128 entries per Skill, four levels below its root, 128 KiB per file, 4,096 entries and 8 MiB of scanned text per run. Hidden files, sensitive-looking resources and unsupported file types are skipped with an incomplete result. Backup inspection examines at most 512 entries and 96 MiB of snapshot data with a per-file limit of 24 MiB. Audit checks stored paths against the current roots. Snapshots from another project may require repeating the check there.

Local checks do not load cloud catalogs or managed providers. Analysis recognizes common patterns, simple variable placeholders and loopback HTTP hosts without resolving DNS. It cannot prove a command safe, infer every dependency pin or guarantee that text is free of secrets. Inspect content privately. Never run an unfamiliar profile solely because an audit returned 0.

Treat profiles as untrusted active data. Inspect the JSON before sharing or approving. Plan approval binds normalized input, target paths, affected file identities and contents, planned output and warnings. Changes require a fresh preview. MCP and Skill changes also require separate active approval. See [recovery](recovery.md) for private snapshot handling.

POSIX checks cover ownership and group or other permission bits. Windows writes use the existing account-specific ACL mechanism. Offline backup audit cannot verify the effective ACL and marks that check incomplete. Inspect file and directory access manually. No audit automatically deletes, repairs or uploads anything.

## Repository security

CI checks tracked files for selected secret patterns and private artifacts, verifies registry sources and SHA-512 lock entries, disables dependency lifecycle scripts and runs npm audit on Linux. The development advisory check uses the registry. Runtime audit remains offline. Dependabot configuration requests weekly npm and Actions reviews. Its availability depends on repository settings. Built-in GitHub secret scanning, push protection and private reporting must be verified by the owner. Repository checks cover the current tree, not prior history.

Read the [threat model](threat-model.md) and [disclosure policy](../SECURITY.md).
