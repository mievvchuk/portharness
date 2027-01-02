# Portable Profiles

A profile describes selected local agent components. A private backup preserves original file contents for recovery on the same machine. Share only a reviewed profile. Never share the backup directory.

## Migration

1. Build PortHarness on each machine with `npm ci` and `npm run build`. Replace `portharness` with the absolute path to the compiled CLI preceded by `node` if working from a checkout. Run commands in the intended project.
2. Review source files, close agents and use a trusted PATH. Export writes a new `portharness.json` in the current directory by default. Existing files are never replaced. Choose a separate filename in an existing directory for another export.
3. Transfer the file yourself. On the destination, review the actual JSON, instructions, Skill content, destinations and MCP definitions. Verify its origin through a trusted channel. Validation checks structure and supported forms. It cannot establish author identity or intent.
4. Set the intended user configuration directories. Start at the corresponding repository root or subdirectory. Validate, compare and preview. Check the installation and trust settings of each agent, any executables and required environment variables.
5. Resolve conflicts before applying. Pass the plan ID from your own preview. Only add `--approve-active` after reviewing the active files. Inspect the result and run diff again. Save the backup ID.

```sh
portharness export
portharness export --agent codex --scope user --output codex.json --json
portharness export --agent claude --scope project --output team.json
portharness export --include-instructions --include-skills --output reviewed.json

portharness profile validate reviewed.json --json
portharness diff reviewed.json --json
portharness restore reviewed.json
portharness restore reviewed.json --dry-run --json
portharness restore reviewed.json --apply --approve PLAN_ID --approve-active
```

The inclusion flags are explicit consent to copy reviewed free text. A warning goes to stderr before inclusion. Check the output for private information before sharing. Keep exported files outside version control. The repository ignores the default name.

## Version 1

See the [JSON Schema](../src/profile/profile.schema.json) and [synthetic profile](../examples/profile.v1.json). The CLI also enforces semantic rules for cross-field consistency, case collisions, safe paths, YAML metadata, references and supported transports.

| Field                             | Meaning                                                                                                                                                                      |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| schemaVersion                     | Integer 1. Other versions are rejected.                                                                                                                                      |
| portharnessVersion, createdAt, os | Package version, UTC ISO timestamp with milliseconds and source platform (linux, darwin or win32).                                                                           |
| agents                            | Selected agent IDs and versions from existing CLI detection. A null version means unverified or unavailable.                                                                 |
| scopes                            | Selected user and project scopes.                                                                                                                                            |
| components                        | Deterministically ordered manifests with kind, agent, scope, name and portable path. A supported entry carries content or a definition. Other entries carry a manual reason. |
| requiredEnv                       | Sorted unique environment variable names derived from supported MCP definitions. Provide values separately on the destination.                                               |
| warnings, excluded                | Compatibility and review flags and count of discovered entries omitted from the profile. Partial discovery can leave further entries unknown.                                |

The first segment of each path selects an allowed local root. Forward slashes separate segments on every platform. `project/` uses the nearest Git root or current directory. `config/` uses the agent's user configuration directory including absolute local `CLAUDE_CONFIG_DIR` or `CODEX_HOME` overrides. `state/.claude.json` uses the home directory or Claude override. `skills/` uses the independent Codex `~/.agents/skills` directory. Only recognized [inventory layouts](inventory.md) are accepted. Use the same logical project structure across machines. Ordinary spaces and Unicode are supported. Hidden arbitrary subdirectories, device names, drive prefixes, traversal, alternate data streams, redacted identifiers and ambiguous aliases are rejected.

## Automatic and manual work

| Component    | Supported automatic restoration                                                              | Manual work                                                                                            |
| ------------ | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Instructions | Reviewed AGENTS.md, AGENTS.override.md, CLAUDE.md and CLAUDE.local.md in supported locations | Metadata-only entries, imports and custom fallback files                                               |
| Skills       | Reviewed standalone SKILL.md with supported metadata, including legacy Codex locations       | Scripts, assets, references, Codex sidecar policy and Skills that depend on these resources            |
| Claude MCP   | User JSON mcpServers and root project .mcp.json definitions                                  | Private project records in .claude.json, project disable policy, headers, OAuth and unsupported fields |
| Codex MCP    | User and project config.toml mcp_servers tables including explicit enabled state             | Authentication stores, project trust, arbitrary overrides and unsupported fields                       |

STDIO definitions support bare program names, a narrow list of simple MCP arguments and named environment references. Claude project environment references use literal `${NAME}` strings. Codex supports env_vars. Check the receiving agent's support for interpolation in its scope. HTTPS endpoints are restricted to simple hosts and root, mcp or sse routes, optionally under api. Codex bearer_token_env_var becomes a variable name. Arbitrary command lines, package installation, credential values, URL parameters, per-machine executable paths and unrecognized settings require manual setup. Windows launchers are never converted into Unix commands. No connection, authentication, download or installation is attempted.

Export uses the existing trusted agent version probes. Validation, diff and preview never run an imported executable. Availability checks look for files on PATH. They do not verify installation integrity or read required secret values. A missing executable can leave a restored definition unusable. Agents may execute or load content later. Read all files and check local permissions before opening a project.

## Reports and approval

All commands accept `--json` after the command. Successful stdout is one object. Errors use stderr with exit 1 for operational or validation failure and 2 for invalid usage. A completed preview or partial inventory returns 0. Review warnings and actions independently.

- Export reports created, count, manual, excluded and warnings. The file carries the actual profile. Validation reports valid, schemaVersion and count.
- Diff reports rows and warnings. Each row has agent, scope, kind, name, path, status, action and reason. Status values are missing, unchanged, modified, local-only, conflicting, unsupported, manual and unknown. Text comparison normalizes CRLF. MCP comparisons use supported definitions. Metadata-only content requires manual review.
- Restore and rollback add applied, approval, active and backupFiles. Completed writes also include backupId. CREATE and UPDATE are planned edits. SKIP preserves unchanged and local-only components. MANUAL leaves unsupported items alone. CONFLICT blocks application. REMOVE is limited to rollback of files absent before the recorded operation.
- Approval binds the reviewed source, rows, warnings, destinations and affected content. A changed plan requires a new preview. Never automate approval of untrusted input. Reapplying an unchanged profile performs no writes and creates no backup.
- JSON and TOML edits preserve unrelated parsed fields. Re-serialization can change formatting and discard comments. Unsafe or unfamiliar server fields in an existing definition block replacement.

## Backups and recovery

Restore and rollback share an exclusive operation marker. See [recovery after interruption](recovery.md) before retrying a failed operation.

```sh
portharness backup
portharness backup list --json
portharness rollback BACKUP_ID
portharness rollback BACKUP_ID --apply --approve PLAN_ID --approve-active
```

Manual backup covers files represented by the current inventory. An empty configuration with no discovered entries, external resources and unrelated agent files are outside that snapshot. Automatic backups cover every affected file, including absence before creation. Backup reports include the ID, file count and discovery completeness. Listing shows IDs, UTC timestamps, operations and counts without contents.

Private snapshots live in `~/.portharness/backups/`. Files contain sensitive original text, SHA-256 checksums of before and expected after states, and bindings to resolved destinations. Each ID is the SHA-256 checksum of its snapshot. These checks detect corruption and drift. They do not authenticate an attacker-controlled backup directory. Do not import backups from another machine. Keep your home directory private. POSIX files use mode 0600 and new directories use 0700. Windows uses the system whoami and icacls utilities without a shell to limit file access to the current user. Backups are local plaintext. Secure the volume and manage retention yourself.

Run rollback from the same project with the same configuration roots. Changed files block rollback. Inspect and preserve those edits separately, or restore them to the expected state. To deliberately replace changes, preview with `rollback BACKUP_ID --accept-changes`, then repeat with that flag, `--apply --approve PLAN_ID` and active approval when required. This also applies to changes after a manual snapshot. Rollback saves a fresh backup of the files it changes.

Writes use flushed sibling files, exclusive links for creation and rename for replacement. Destinations are checked again before publication. Linked files and redirected directories are refused. On failure PortHarness attempts to reverse completed operations in reverse order, retaining the backup for manual recovery. After interruption, inspect backup list and preview rollback. Newly created empty directories may remain. Use a local filesystem supporting hard links. Close concurrent writers. A multi-file operation is not a filesystem transaction and path checks cannot eliminate every hostile race.

## Boundaries

The profile limit is 4 MiB and 256 components. Included text is limited to 128 KiB per file. Configuration reads are bounded to 1 MiB per file. A snapshot is limited to 256 files and 24 MiB. Inventory traversal limits still apply. The parser rejects duplicate JSON keys, unsafe object keys and unsupported schema versions. YAML and TOML checks reuse the inventory parsers.

Names, source references and reviewed text may still convey private information. Pattern checks cannot identify all secrets or malicious instructions. Never distribute profiles without reviewing them. No profile, backup or configuration is transmitted by PortHarness. Cloud synchronization, remote installation and agent account migration are outside this release.

See the official [Claude Code MCP](https://code.claude.com/docs/en/mcp), [Claude Code Skills](https://code.claude.com/docs/en/skills), [Codex MCP](https://developers.openai.com/codex/mcp/) and [Codex Skills](https://developers.openai.com/codex/skills/) documentation.
