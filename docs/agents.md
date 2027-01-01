# Agent discovery

## Commands

```sh
portharness agents
portharness agents --json
portharness agents inspect claude
portharness agents inspect claude --json
portharness agents inspect codex
portharness agents inspect codex --json
portharness agents inspect codex --show-paths --json
```

The overview checks both agents. Inspection checks only the requested agent. In a checkout,
replace `portharness` with `node dist/index.js` after building. Use `agents inspect --help`
to see the available options.

## Discovery states

| Status               | Meaning                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `detected`           | A launcher returned a recognized version successfully.                                     |
| `unverified`         | A launcher exists but could not be probed safely or its version could not be verified.     |
| `not_installed`      | No supported launcher or known configuration was found in the searched locations.          |
| `configuration_only` | A known directory, settings file or instruction file exists without a discovered launcher. |
| `error`              | An unexpected discovery failure prevented a reliable result.                               |

A shared `AGENTS.md` or `CLAUDE.md` can account for `configuration_only` on a fresh machine.
Configuration is optional for detection. Discovery does not determine authentication, validate
settings, establish project trust or verify executable authenticity.

The first four states return exit code 0. An `error` report returns 1 and retains available
results. Invalid arguments or identifiers return 2 with a hint on stderr. Both agents are
optional in [doctor](cli.md#system-diagnostics), where even discovery errors are warnings.

## Search locations

PortHarness searches absolute `PATH` directories in order, followed by known user installation
directories. It checks fixed names only. The first matching file is reported even when its
version check fails. A launcher outside these locations can go undetected.

| Method     | Evidence and limits                                                                                                                                                                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `native`   | Standard `~/.local/bin` launcher or known release layout. Claude Code uses `~/.local/share/claude/versions`. Codex uses `packages/standalone/releases`, can use `CODEX_INSTALL_DIR` and on Windows defaults to `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin`. |
| `npm`      | A matching scoped package name and allowlisted `bin` entry. Unix global links and Windows npm wrappers are supported.                                                                                                                                      |
| `homebrew` | A link on `PATH` resolves under a matching Caskroom or Cellar location for `claude-code`, `claude-code@latest` or `codex`.                                                                                                                                 |
| `winget`   | Claude Code in a WinGet Links or matching Anthropic.ClaudeCode package layout. Windows discovery also checks `%LOCALAPPDATA%\Microsoft\WinGet\Links`.                                                                                                      |
| `unknown`  | No reliable layout evidence, including many custom executables on `PATH`. A version can still be detected.                                                                                                                                                 |

On Unix the command names are `claude` and `codex`. Windows checks `.exe` first and recognizes
script wrappers as markers. It also checks `%APPDATA%\npm`. A matching `.cmd` requires package
metadata under the adjacent `node_modules` directory. Only `@anthropic-ai/claude-code` with
`cli.js` or `bin/claude.exe` and `@openai/codex` with `bin/codex.js` are recognized. JavaScript
entry points run directly through Node.js. No batch file or PowerShell script is executed.
Shell aliases, other wrappers and redirected package entries may be skipped or unverified.
Native Windows discovery does not search WSL distributions. Run PortHarness inside WSL for
the Linux environment.

## Metadata and privacy

The project is the nearest ancestor with a `.git` marker, including the working directory,
or the working directory if none is found. Discovery checks that root only. It does not simulate
configuration merging, nested instruction precedence or the agent's trust policy.

| Agent            | User locations                                                                           | Project locations                                                   |
| ---------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Claude Code      | `~/.claude/`, `~/.claude/settings.json`, `~/.claude/CLAUDE.md`, `~/.claude.json`         | `CLAUDE.md`, `.claude/settings.json`, `.claude/settings.local.json` |
| OpenAI Codex CLI | `~/.codex/`, `~/.codex/config.toml`, `~/.codex/AGENTS.md`, `~/.codex/AGENTS.override.md` | `AGENTS.md`, `AGENTS.override.md`, `.codex/config.toml`             |

On Windows the user home normally comes from `USERPROFILE`. `CLAUDE_CONFIG_DIR` redirects
Claude Code's user files, including `.claude.json`, into that directory. `CODEX_HOME` replaces
`~/.codex`. Use absolute paths. Relative overrides resolve from the working directory.
Overrides do not change project locations.

PortHarness checks file and directory metadata only for these settings and instructions. It
does not read credentials, authentication records or session histories. The npm validation step
reads only the expected package manifest, limited to 64 KiB. Default paths use `<home>`,
`<project>`, `<path>`, `<CLAUDE_CONFIG_DIR>` or `<CODEX_HOME>`. The inspection flag
`--show-paths` reveals absolute paths and may expose usernames. Avoid it in shared logs.

Use a trusted search path and trusted installation directories. The resolver excludes the
project tree, local package shims and links resolving into those locations. A version check
still runs third-party code with your OS permissions. The three-second timeout, 4 KiB output
limits and filtered environment do not sandbox a malicious executable. Agent probes use only
`--version` from the filesystem root. They redirect profile paths to the null device, disable
nonessential Claude Code traffic and updates, and discard raw output. Launchers that depend
on a writable profile, extra environment variables or a nonstandard version format may be
unverified. PortHarness makes no network requests, starts no interactive sessions and does
not install or update agents.

## JSON contract

Reports are single JSON objects on stdout, formatted below for readability. The outer
`version` is the PortHarness version. Use stable `id` and `status` values for automation.
Agent `version` is a string or `null`. `installationMethod` is one of the values above.
`configurationFound` indicates at least one known location exists. `warnings` contains safe
display strings. The overview returns `agents` and integer counts by state in `summary`.

### agents --json

```json
{
  "version": "0.1.0",
  "agents": [
    {
      "id": "claude",
      "name": "Claude Code",
      "status": "configuration_only",
      "version": null,
      "installationMethod": "unknown",
      "configurationFound": true,
      "warnings": []
    },
    {
      "id": "codex",
      "name": "OpenAI Codex CLI",
      "status": "detected",
      "version": "0.172.0-alpha.2",
      "installationMethod": "unknown",
      "configurationFound": true,
      "warnings": []
    }
  ],
  "summary": {
    "detected": 1,
    "unverified": 0,
    "not_installed": 0,
    "configuration_only": 1,
    "error": 0
  }
}
```

### agents inspect claude --json

The `agent` object adds `executable` (launcher path or `null`), `configurationDirectory`,
`configurationFiles` and `instructionFiles`. Each location records its `scope`, `path` and
`exists`. A null existence value means metadata could not be checked.

```json
{
  "version": "0.1.0",
  "agent": {
    "id": "claude",
    "name": "Claude Code",
    "status": "configuration_only",
    "version": null,
    "installationMethod": "unknown",
    "executable": null,
    "configurationFound": true,
    "configurationDirectory": {
      "scope": "user",
      "path": "<home>/.claude",
      "exists": false
    },
    "configurationFiles": [
      {
        "scope": "user",
        "path": "<home>/.claude/settings.json",
        "exists": false
      },
      {
        "scope": "user",
        "path": "<home>/.claude.json",
        "exists": false
      },
      {
        "scope": "project",
        "path": "<project>/.claude/settings.json",
        "exists": false
      },
      {
        "scope": "project",
        "path": "<project>/.claude/settings.local.json",
        "exists": false
      }
    ],
    "instructionFiles": [
      {
        "scope": "user",
        "path": "<home>/.claude/CLAUDE.md",
        "exists": false
      },
      {
        "scope": "project",
        "path": "<project>/CLAUDE.md",
        "exists": true
      }
    ],
    "warnings": []
  }
}
```

## Official references

- Anthropic [installation](https://code.claude.com/docs/en/setup), [user directory](https://code.claude.com/docs/en/claude-directory), [settings](https://code.claude.com/docs/en/settings), [memory](https://code.claude.com/docs/en/memory) and [environment variables](https://code.claude.com/docs/en/env-vars)
- OpenAI [Codex CLI](https://developers.openai.com/codex/cli/), [installation methods](https://github.com/openai/codex#installing-and-running-codex), [configuration](https://developers.openai.com/codex/config-basic/) and [instruction files](https://developers.openai.com/codex/guides/agents-md/)
