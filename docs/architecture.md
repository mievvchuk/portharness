# Architecture

PortHarness is a strict TypeScript CLI compiled to Node.js ESM. Phase 06 adds portable profiles and local recovery to diagnostics and inventory.

## Command flow

1. `src/index.ts` passes user arguments to `runCli` and assigns the returned exit code. Returning
   normally lets Node.js flush both output streams.
2. `src/commands/program.ts` registers Commander commands, translates usage errors into exit
   code 2 and selects JSON or terminal output. Raw arguments and exception details stay out of
   diagnostics. Help and version requests finish before any probe runs.
3. `src/core/runtime.ts` reads the package manifest relative to the module, independently of the
   working directory. Both source and compiled modules share the same layout. It gets the OS
   from `process.platform`, the system architecture from `os.machine()` and the Node.js version
   from `process.versions.node`. The version matcher supports the manifest's current union of
   positive-major caret ranges. Revisit the matcher and its tests if the range syntax changes.
4. `src/core/agents.ts` defines the typed registry, report shapes and overview. Each adapter
   declares supported version syntax, package names, entry points and known filenames.
   `src/adapters/agents.ts` checks metadata and formats portable paths. Its executable resolver
   in `src/adapters/agent-executable.ts` checks launcher and npm layouts.
5. `src/core/doctor.ts` collects the three tool results and both agent reports concurrently.
   One discovery per agent supplies both status and version. Only a required check can produce
   `failed`. `info` remains independent of discovery.
6. `src/adapters/paths.ts` and `src/adapters/version.ts` share path checks and process limits
   between the system tool adapter and agent discovery. Each command builds a fresh report.
7. `src/ui/terminal.ts` renders the wordmark, aligned rows, resolutions and totals with Chalk.
   Color depends on terminal capabilities and `NO_COLOR`. A UTF-8 locale or Windows Terminal
   enables Unicode indicators on interactive terminals. Redirected output, CI and dumb terminals
   use ASCII. JSON serialization bypasses all terminal rendering.

8. `src/commands/inventory.ts` registers the six inventory commands. `src/inventory/index.ts` combines typed records from project traversal, instruction presence checks, Skill metadata and MCP definitions. The filesystem adapter checks links and bounds reads. Only allowlisted fields enter the shared [inventory model](inventory.md). This path does not call version probes.

9. `src/commands/profiles.ts` registers profile commands. `src/profile/export.ts` converts inventory items to a separate portable model. Ajv validates the bundled schema in `validate.ts`. Semantic validation and `paths.ts` constrain destinations. `config.ts` normalizes JSON and TOML. `plan.ts` separates public rows from private writes. `backup.ts` stores recovery data and `storage.ts` publishes changes. See [Portable Profiles](profiles.md).

See the [CLI contract](cli.md) for examples, fields, limitations and exit semantics.

## Build and dependencies

NodeNext resolution and explicit `.js` import extensions work in development and compiled output.
`tsconfig.json` checks source and tests. `tsconfig.build.json` emits only source modules and maps
into `dist/`. The npm executable points at `dist/index.js`. The package remains private.

Commander and Chalk provide CLI parsing and rendering. Inventory uses yaml for frontmatter and smol-toml for Codex tables. TypeScript 6.0.3 is used because the
installed typescript-eslint release supports TypeScript versions below 6.1.0. The Node types stay
on version 22 to avoid relying on newer APIs. Tools are pinned in the committed npm lockfile.

## Process and data boundaries

- Only the installed tools on a trusted search path should be used. The adapter skips relative
  and empty entries, the project tree, local `node_modules/.bin` directories and Windows
  Store aliases in `WindowsApps`. It never accepts an executable or command string from CLI arguments.
- On Unix the candidates are `npm`, `git`, `python3` and `python`. Windows checks `npm.exe`,
  `git.exe`, `python.exe`, `python3.exe` and `py.exe`. For a standard Windows `npm.cmd` installation,
  Node.js runs the adjacent `node_modules/npm/bin/npm-cli.js` directly. No batch file is executed.
- `execFile` uses absolute paths, fixed arguments, no shell, a three-second timeout and a 4 KiB
  limit per output stream. Probes run from the filesystem root with a restricted environment.
  npm runs offline with update notifications and logging disabled and its user config redirected
  to the null device.
- Only recognized version strings enter reports. The adapter discards raw output and
  exception details. [Agent discovery](agents.md) redacts paths by default. Diagnostics and inventory remain read-only. Approved restore and rollback operations can write supported files. Private backups remain local.

## References

- [Node.js release schedule](https://nodejs.org/en/about/previous-releases)
- [TypeScript ESLint dependency compatibility](https://typescript-eslint.io/users/dependency-versions/)
- [Commander.js documentation](https://github.com/tj/commander.js)
