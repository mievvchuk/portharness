# PortHarness

**Your AI development environment. Anywhere.**

PortHarness checks your development environment and discovers Claude Code and OpenAI Codex CLI.
Use `agents` to see which CLIs respond to a version check. Use `agents inspect` to locate settings
and instruction files without opening them.

Phase 07 adds offline security checks and recovery safeguards to portable profiles. The npm package is private and unpublished.

## Run locally

Use Node.js 22.x from 22.13.0, 24.x or 26.x. Node.js 24 LTS is the recommended
development baseline. Building from source requires npm. Git is used to clone the repository.

```sh
git clone https://github.com/mievvchuk/portharness.git
cd portharness
npm ci
npm run build
node dist/index.js --help
node dist/index.js doctor
```

Use `node dist/index.js` in place of `portharness` in the checkout. This works in Linux shells,
macOS Terminal, Windows PowerShell 5.1 and PowerShell 7. For a local executable in another directory, see
[local installation](docs/development.md#test-a-local-installation).

## Commands

| Command                             | Result                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------- |
| `portharness --help`                | List commands and options. Use `doctor --help` or `info --help` for details. |
| `portharness --version`             | Print the package version.                                                   |
| `portharness doctor`                | Check the system, tools and both optional agents.                            |
| `portharness doctor --json`         | Return all eight checks and counts by status.                                |
| `portharness info`                  | Show the CLI version, OS, architecture and Node.js compatibility.            |
| `portharness info --json`           | Return runtime details without launching external tools.                     |
| `portharness agents`                | Summarize both agents, versions and configuration presence.                  |
| `portharness agents --json`         | Return both summaries and counts by discovery state.                         |
| `portharness agents inspect claude` | Locate Claude Code, settings and instructions.                               |
| `portharness agents inspect codex`  | Locate Codex CLI, settings and instructions.                                 |
| `portharness list`                  | Summarize both agents, local components, warnings and conflicts.             |
| `portharness skills list`           | Find Skills and check metadata.                                              |
| `portharness skills inspect <name>` | Show one Skill and its invocation restrictions.                              |
| `portharness mcp list`              | List configured MCP servers.                                                 |
| `portharness mcp inspect <name>`    | Show safe transport and authentication indicators.                           |
| `portharness instructions list`     | Locate instruction files without reading their contents.                     |

## Security

```sh
portharness audit
portharness audit --agent codex --scope project --strict --json
portharness audit --profile reviewed.json --severity medium
portharness audit --backups
```

Audit checks local Skills and MCP settings, a profile or private backups without executing the inspected content. Confirmed high and critical findings fail by default. Strict mode also blocks medium and higher warnings and incomplete checks. Always check `complete` and inspect active content before approving changes. Reports never include matched text. Pattern checks can miss sensitive data.

See the [audit guide](docs/security.md), [threat model](docs/threat-model.md), [recovery procedure](docs/recovery.md) and [private reporting policy](SECURITY.md).

## Portable Profiles

Export the supported parts of an environment from one project and preview the changes in another. Use a separate filename for each export. Existing profiles are never overwritten.

```sh
portharness export
portharness export --include-instructions --include-skills --output reviewed.json
portharness profile validate reviewed.json
portharness diff reviewed.json --json
portharness restore reviewed.json --dry-run
portharness restore reviewed.json --apply --approve PLAN_ID --approve-active
portharness backup
portharness backup list
portharness rollback BACKUP_ID
portharness rollback BACKUP_ID --apply --approve PLAN_ID --approve-active
```

Replace the placeholders with IDs from your own preview or backup list. Restore and rollback default to a read-only plan. Review every proposed change before applying. Skills and MCP changes require separate active approval. Automatic snapshots protect affected files. Conflicting changes block application.

Default exports include metadata and supported declarative MCP settings. Review free text before opting in. Even reviewed text can contain secrets. Set required environment variables separately. Never share local backups. See the [migration, security and recovery guide](docs/profiles.md), [JSON Schema](src/profile/profile.schema.json) and [synthetic example](examples/profile.v1.json).

### Inspect a local project

Run from inside a checkout. Each inventory command accepts `--agent claude|codex`, `--scope user|project`, `--json` and `--show-paths`. Omit filters to include both agents and scopes. Substitute a name from the list when inspecting.

```sh
portharness list --json
portharness skills list --agent claude
portharness skills inspect review --scope project
portharness mcp list --scope user
portharness mcp inspect docs --agent codex --json
portharness instructions list --show-paths
```

Discovery covers Claude Code's `~/.claude`, `~/.claude.json`, project `.claude` and `.mcp.json`, and Codex's user and project `.agents/skills` and `.codex` locations. Absolute `CLAUDE_CONFIG_DIR` and `CODEX_HOME` overrides are supported. Inventory reads bounded metadata without running agents, scripts or servers. Configured servers may be disabled, disconnected or unauthenticated. Review `complete` before treating zero entries as an empty environment. Absolute paths may identify you.

See [inventory locations, JSON example, limits and unsupported sources](docs/inventory.md).

### Discover agents

```text
PortHarness  0.1.0  /  Agents

        Agent             Status              Version          Configuration
[WARN]  Claude Code       Configuration only  -                Found
[PASS]  OpenAI Codex CLI  Detected            0.172.0-alpha.2  Found

1 of 2 detected  /  1 configuration only
Run "portharness agents inspect <agent>" with claude or codex for details.
```

```sh
portharness agents inspect claude --json
portharness agents inspect codex --json
portharness agents inspect codex --show-paths
```

PortHarness checks native, global npm, Homebrew and custom installations on `PATH`. It also
recognizes WinGet installations of Claude Code. Installation methods are inferred from layout.
A successful version check does not establish authenticity or authentication.

Inspection respects `CLAUDE_CONFIG_DIR` and `CODEX_HOME`. By default, paths use placeholders
such as `<home>` and `<project>`. Only use `--show-paths` on a private terminal. It can reveal
usernames in both text and JSON. See [agent discovery](docs/agents.md) for the exact search
locations, supported wrappers and privacy limitations.

### Check the environment

```text
PortHarness  0.1.0  /  Doctor

[PASS]  Operating system  Linux
[PASS]  Architecture      x86_64
[PASS]  Node.js           24.22.3          Compatible
[PASS]  npm               11.19.1          Available
[PASS]  Git               2.56.1           Available
[PASS]  Python            3.12.14          Available
[WARN]  Claude Code       Configuration only
        Run "portharness agents inspect claude" for details.
[PASS]  OpenAI Codex CLI  0.172.0-alpha.2  Available

7 passed  /  1 warning  /  0 failed
```

Set `NO_COLOR` to disable color. Redirected output uses plain ASCII. Use `--json` for scripts.
For example, `portharness info --json` produces a single object, formatted here for readability.

```json
{
  "version": "0.1.0",
  "os": "Linux",
  "architecture": "x86_64",
  "node": {
    "version": "24.22.3",
    "required": "^22.13.0 || ^24.0.0 || ^26.0.0",
    "compatible": true
  }
}
```

See the [JSON examples and field reference](docs/cli.md) for diagnostics and how to process failures.

## Exit codes

| Code | Meaning                                                             |
| ---- | ------------------------------------------------------------------- |
| `0`  | Command completed. Optional warnings are allowed.                   |
| `1`  | A required diagnostic, agent discovery operation or command failed. |
| `2`  | Invalid command, option or argument.                                |

## Scope and safety

Node.js compatibility is required by `doctor`. The OS and architecture are informational.
npm, Git, Python and both agents are optional. Their version checks use the local `PATH`, so run diagnostics
with trusted tool installations. Some aliases and custom wrappers cannot be detected. PortHarness
does not install tools or send telemetry. Restore and rollback require explicit approval before changing configuration. Private backups may contain existing credentials.

See the [architecture](docs/architecture.md) and [development workflow](docs/development.md).

## License

Licensed under the [MIT License](LICENSE).
