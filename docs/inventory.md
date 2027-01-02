# Local inventory

Run these commands inside the project. Replace the sample names with exact, case-sensitive names from a list.

```sh
portharness list
portharness skills list --scope project
portharness skills inspect review --agent claude
portharness mcp list --scope user
portharness mcp inspect docs --json
portharness instructions list --agent codex --show-paths
```

Each command takes the same optional filters. Use `--agent claude` or `--agent codex` and `--scope user` or `--scope project`. The default includes both agents and scopes. Filters precede conflict detection. Identical Skill or server names within one agent and kind flag all affected entries. Inspect requires one match across the selected agents. If filters still leave duplicates, use the list to compare paths. No definition wins by precedence.

## Search locations

| Agent                    | User                                                | Project                                                                                           |
| ------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Claude Code Skills       | `~/.claude/skills`                                  | `.claude/skills` at root and nested directories                                                   |
| Codex Skills             | `~/.agents/skills` and legacy `~/.codex/skills`     | `.agents/skills` along the ancestor chain                                                         |
| Claude Code MCP          | `~/.claude.json` top-level `mcpServers`             | Root `.mcp.json` and the current root's exact `projects[path].mcpServers` record in the user JSON |
| Codex MCP                | `~/.codex/config.toml`                              | `.codex/config.toml` along the ancestor chain                                                     |
| Claude Code instructions | `~/.claude/CLAUDE.md`                               | `CLAUDE.md`, `CLAUDE.local.md` and `.claude/CLAUDE.md` at root and nested directories             |
| Codex instructions       | `~/.codex/AGENTS.md`, `~/.codex/AGENTS.override.md` | Both filenames along the ancestor chain                                                           |

An absolute local `CLAUDE_CONFIG_DIR` replaces the Claude user directory and moves the JSON lookup to `$CLAUDE_CONFIG_DIR/.claude.json`. An absolute local `CODEX_HOME` replaces the Codex user directory. The independent `~/.agents/skills` lookup remains active. Project files keep their normal names.

The nearest Git root (including worktree markers) bounds ancestor discovery. Outside Git, the working directory is the root. The chain includes the current directory. Claude local definitions count as project entries with `local: true`. The current project's `disabledMcpServers` list can explicitly disable a Claude server even when viewing only user definitions. Codex reads named `mcp_servers` TOML tables. Project trust, approvals, effective overrides and runtime loading are outside this report.

## JSON contract

`--json` writes one UTF-8 object followed by a newline. For example, `portharness mcp inspect docs --json` for a disabled user definition yields the following data.

```json
{
  "version": "0.1.0",
  "agents": [
    { "id": "claude", "name": "Claude Code" },
    { "id": "codex", "name": "OpenAI Codex CLI" }
  ],
  "complete": true,
  "warnings": [],
  "items": [
    {
      "agent": "codex",
      "scope": "user",
      "path": "~/.codex/config.toml",
      "kind": "mcp",
      "name": "docs",
      "transport": "http",
      "authConfigured": true,
      "valid": true,
      "enabled": false,
      "local": false,
      "conflict": false
    }
  ],
  "counts": { "user": 1, "project": 0, "conflicts": 0 }
}
```

- `version` is the PortHarness package version. `agents` lists supported agents after filtering. Use `agents` as a separate command for installation checks.
- `complete` is false for discovery warnings, including unreadable files, invalid data or exceeded limits. `warnings` contains sorted, deduplicated messages. An empty `items` array with `complete: true` means no matches in supported sources. Inspect returns a single-element array. Counts measure returned entries, including the number flagged as conflicting.
- Every item includes string `agent`, `scope`, `path`, `kind` and `name`, plus boolean `valid` and `conflict`. Paths use `~`, `<project>` or an override variable label. `--show-paths` reveals local absolute paths and may reveal usernames. Sensitive-looking and control-bearing segments remain masked.
- `skills` adds boolean `scripts` and `resources` for the presence of scripts and any assets, references or resources directory. Nullable booleans `modelInvocable` and `userInvocable` reflect explicit Claude frontmatter restrictions or Codex `agents/openai.yaml` implicit invocation policy. Null means unspecified or unavailable. Claude can use a directory name without frontmatter. Codex requires name and description. Descriptions stay private.
- `mcp` adds `transport` (stdio, http, sse, ws or unknown), boolean `local`, nullable boolean `enabled` and boolean `authConfigured`. The latter detects recognized authentication fields or key names. Null enabled state means no supported explicit setting. Validity covers basic transport and field types. Configured means a definition exists. Enabled is a configuration choice. Connected requires a live session and authenticated requires accepted credentials. Inventory checks neither runtime state.
- `instructions` records presence alone. Validity means a regular file was found. No body is read or evaluated.

Exit 0 includes partial reports and conflicts. Exit 1 indicates unexpected execution failure. Exit 2 covers invalid usage, unknown names and ambiguous matches. Errors go to stderr. No JSON is emitted for usage errors.

## Safety and limits

Only immediate non-hidden Skill directories containing `SKILL.md` qualify. The first 16 KiB bounds frontmatter parsing. Policy YAML is limited to 16 KiB. YAML tags, anchors and aliases are rejected. The document walk limits nodes to 512 and depth to 20. JSON and TOML files are limited to 1 MiB each and 256 definitions per table. TOML nesting is limited to 32. Standard JSON parsing retains the last value for repeated keys within one object.

At most 512 Skill candidates and 24 ancestor directories are considered. Nested Claude discovery covers up to five levels and 128 directories. Hidden subtrees, node_modules, vendor, dist, build, coverage and target are excluded from the nested walk. Directory enumeration stops above 1,024 entries (512 for Skill roots). Symbolic links are skipped and multiply linked configuration or metadata files are rejected. Avoid scanning trees being concurrently modified.

Inventory never runs commands, expands variables, connects to servers, reads authentication stores or changes files. Parsers process bounded configuration documents in memory. Only selected metadata reaches reports. Commands, arguments, URLs, environment values, header values, unrelated project data, bodies and parser errors are excluded. Names use a restricted character set and recognizable secret patterns are masked. Keep private information out of names and paths. Arbitrary text cannot reliably be classified as a secret.

Cloud, managed, bundled and plugin catalogs, custom instruction fallback names and imported instructions are outside discovery. See [Portable Profiles](profiles.md) for the subset available for export and approved restoration.

## References

- Claude Code [Skills](https://code.claude.com/docs/en/skills), [MCP](https://code.claude.com/docs/en/mcp) and [memory](https://code.claude.com/docs/en/memory)
- Codex [Skills](https://developers.openai.com/codex/skills/), [legacy roots](https://github.com/openai/codex/blob/main/codex-rs/ext/skills/src/host_roots.rs), [MCP](https://developers.openai.com/codex/mcp/) and [AGENTS.md](https://developers.openai.com/codex/guides/agents-md/)
