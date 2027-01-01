# PortHarness

**Your AI development environment. Anywhere.**

PortHarness is an independent CLI for checking the runtime and development tools on a machine.
Run `info` to see which Node.js versions the CLI supports. Run `doctor` to find missing tools and
get suggestions for fixing problems.

Phase 03 provides read-only diagnostics. Managing Claude Code and Codex environments, skills, MCP,
backups and restoration remains planned work. The package is private and unpublished.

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
macOS Terminal and Windows PowerShell 5.1. For a local executable in another directory, see
[local installation](docs/development.md#test-a-local-installation).

## Commands

| Command                     | Result                                                                       |
| --------------------------- | ---------------------------------------------------------------------------- |
| `portharness --help`        | List commands and options. Use `doctor --help` or `info --help` for details. |
| `portharness --version`     | Print the package version.                                                   |
| `portharness doctor`        | Check the OS, architecture, Node.js, npm, Git and Python.                    |
| `portharness doctor --json` | Return all six checks and counts by status.                                  |
| `portharness info`          | Show the CLI version, OS, architecture and Node.js compatibility.            |
| `portharness info --json`   | Return runtime details without launching external tools.                     |

Example from `portharness doctor` in a plain terminal

```text
PortHarness  0.1.0  /  Doctor

[PASS]  Operating system  Linux
[PASS]  Architecture      x86_64
[PASS]  Node.js           24.22.3     Compatible
[PASS]  npm               11.19.1     Available
[PASS]  Git               2.56.1      Available
[PASS]  Python            3.12.14     Available

6 passed  /  0 warnings  /  0 failed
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

See the [JSON examples and field reference](docs/cli.md) for both reports and how to process failures.

## Exit codes

| Code | Meaning                                                        |
| ---- | -------------------------------------------------------------- |
| `0`  | Command completed. Optional warnings are allowed.              |
| `1`  | A required diagnostic failed or execution failed unexpectedly. |
| `2`  | Invalid command, option or argument.                           |

## Scope and safety

Node.js compatibility is required by `doctor`. The OS and architecture are informational.
npm, Git and Python are recommended. Their version checks use the local `PATH`, so run diagnostics
with trusted tool installations. Some aliases and custom wrappers cannot be detected. PortHarness
does not install tools, change configuration, collect credentials or send telemetry.

See the [architecture](docs/architecture.md) and [development workflow](docs/development.md).

## License

Licensed under the [MIT License](LICENSE).
