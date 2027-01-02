# CLI contract

See the [offline audit contract](security.md) for severity filters, strict mode and audit exit codes.

Use `portharness --help` for the command list and `portharness --version` for the package version.
The checkout equivalent of `portharness` is `node dist/index.js` after a build.

`info` and `doctor` accept `--json` after the command name. They take no positional arguments.
A completed JSON report is a single UTF-8 object followed by a newline on stdout. The examples
below are formatted for readability. Use field names and status values for automation. Display
names, messages and resolutions are intended for people and may change.

For `list`, `skills`, `mcp` and `instructions`, see the [inventory contract](inventory.md).

For `agents` and `agents inspect`, see the [discovery states, metadata and JSON examples](agents.md).
Both forms support `--json`. Only `inspect` supports `--show-paths`.

## Runtime information

`portharness info` shows the package version, operating system, machine architecture and Node.js
compatibility. It starts no subprocesses. Use `portharness info --json` for the same information
in structured form.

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

The top-level `version` is the PortHarness version. `os` is a platform name and `architecture`
is the machine type reported by Node.js. Both are strings. The `node` object contains the
running version and the required range as strings. The boolean `compatible` indicates whether
the running release matches the package's `engines.node` range. It does not assess installed tools.

## System diagnostics

`portharness doctor` prints eight aligned checks, suggested fixes where needed and a summary.
`portharness doctor --json` returns the package `version`, a `checks` array and a `summary`
object. This example found a project instruction file but no Claude Code launcher. The command exits with code 0.

```json
{
  "version": "0.1.0",
  "checks": [
    {
      "id": "os",
      "name": "Operating system",
      "category": "informational",
      "status": "passed",
      "message": "Linux"
    },
    {
      "id": "architecture",
      "name": "Architecture",
      "category": "informational",
      "status": "passed",
      "message": "x86_64"
    },
    {
      "id": "node",
      "name": "Node.js",
      "category": "required",
      "version": "24.22.3",
      "status": "passed",
      "message": "Compatible"
    },
    {
      "id": "npm",
      "name": "npm",
      "category": "recommended",
      "status": "passed",
      "version": "11.19.1",
      "message": "Available"
    },
    {
      "id": "git",
      "name": "Git",
      "category": "recommended",
      "status": "passed",
      "version": "2.56.1",
      "message": "Available"
    },
    {
      "id": "python",
      "name": "Python",
      "category": "recommended",
      "status": "passed",
      "version": "3.12.14",
      "message": "Available"
    },
    {
      "id": "claude",
      "name": "Claude Code",
      "category": "recommended",
      "status": "warning",
      "message": "Configuration only",
      "resolution": "Run \"portharness agents inspect claude\" for details."
    },
    {
      "id": "codex",
      "name": "OpenAI Codex CLI",
      "category": "recommended",
      "status": "passed",
      "version": "0.172.0-alpha.2",
      "message": "Available"
    }
  ],
  "summary": {
    "passed": 7,
    "warning": 1,
    "failed": 0
  }
}
```

| Check field  | Type and meaning                                                                                                 |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `id`         | Stable identifier. The current order is `os`, `architecture`, `node`, `npm`, `git`, `python`, `claude`, `codex`. |
| `name`       | Display string.                                                                                                  |
| `category`   | `informational`, `required` or `recommended`.                                                                    |
| `status`     | `passed`, `warning` or `failed`.                                                                                 |
| `version`    | Optional string with the detected version. Omitted for unversioned checks and unavailable tools.                 |
| `message`    | Result string, including the detected value for the OS and architecture.                                         |
| `resolution` | Suggested action string for warnings and failures. Omitted on success.                                           |

Each summary field is an integer count of checks with the matching status. OS and architecture
are informational. Node.js is required. An incompatible version produces a failed check and a
suggested range. Missing, inaccessible, unresponsive or unrecognized recommended tools produce
warnings. The recommended checks `claude` and `codex` reuse the discovery reports. Only
`detected` maps to `passed`. Every other state maps to a warning with an inspection hint.
Use `id` for lookups and tolerate new fields and checks in future versions.

## Exit codes and streams

| Code | Behavior                                                                                                                   |
| ---- | -------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Success, including a doctor report with warnings. An `info` report can describe an incompatible runtime and still succeed. |
| `1`  | A required check failed, an agent command reported a discovery error, or execution failed unexpectedly.                    |
| `2`  | Invalid usage. Read stderr for a usage hint.                                                                               |

A required failure still produces the full doctor report on stdout. Errors that prevent a
report go to stderr without a partial JSON document. CLI output contains no ANSI formatting
in JSON mode. Use the compiled command directly to keep package manager output out of pipelines.

For example, inspect warnings in Windows PowerShell 5.1 after building locally.

```powershell
$report = node dist/index.js doctor --json | ConvertFrom-Json
$code = $LASTEXITCODE
$report.checks | Where-Object { $_.status -eq 'warning' } | Select-Object name, resolution
if ($code -ne 0) { exit $code }
```

## Limitations

- Very old Node.js releases may fail to load the CLI or its dependencies before checks can run.
  Current validation targets Linux, macOS and Windows. Other systems use Node.js platform names.
- Tool detection checks version responses only. It does not test project configuration or tool
  features. Agent versions can include a prerelease suffix. Nonstandard output can cause a warning.
- Shell-only aliases, nonstandard Windows shims and Store launchers may be skipped. Each executable
  has three seconds to respond. Use a trusted `PATH` as described in the [architecture](architecture.md).
- Diagnostics are read-only. See [Portable Profiles](profiles.md) for export, validation, diff, restore, backup and rollback behavior.
