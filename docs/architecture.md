# Architecture

PortHarness is an ESM, strict TypeScript CLI for reproducible AI development environments. The
initialization phase establishes build and test tooling only; no environment-management operations
are implemented.

## Runtime and boundaries

- **Runtime:** Node.js 22.13 or a supported Node.js 24/26 LTS release, with npm. Node.js 24 LTS is the
  recommended development baseline.
- **Entry point:** `src/index.ts` loads the package version and starts the Commander CLI.
- **Commands:** `src/commands/program.ts` creates the CLI and its built-in help/version options.
  Future commands should delegate business logic to the core rather than implement it.
- **Core:** `src/core/` is reserved for runtime-independent environment-management logic.
- **Adapters:** `src/adapters/` is reserved for Claude Code and Codex integrations.
- **Utilities:** `src/utils/` is reserved for genuinely shared, platform-aware helpers.
- **Tests:** `tests/` contains a small CLI smoke test suite; it checks both program configuration and
  execution of the TypeScript entry point.
- **Documentation:** `docs/` contains architecture and development conventions.

Reserved directories are tracked with empty `.gitkeep` files rather than placeholder TypeScript
modules. Introduce interfaces only when a real need arises. Keep filesystem operations, paths and
process execution portable using native Node.js APIs and avoid shell-specific assumptions.

## Build and dependency choices

TypeScript uses NodeNext module resolution and ESM imports with emitted `.js` extensions.
`tsconfig.json` type-checks the source and tests; `tsconfig.build.json` emits only source into
`dist/`, including source maps. The public package name is prepared but the package is marked
private to prevent accidental publication.

Commander and Chalk are the only runtime dependencies. TypeScript 6.0.3 is used because the
installed typescript-eslint release supports TypeScript versions below 6.1.0; the newer TypeScript
7 release is not a compatible replacement for its parser. The Node types are kept on version 22
to avoid relying on newer APIs. Other tools are pinned to compatible stable versions and a
committed npm lockfile.

## Security boundaries

Do not read, export, store or print credentials, private configuration or session history. Future
operations that affect existing files must be explicit and safe by default. Do not add
telemetry, shell-command execution from untrusted inputs, or implicit network requests to the CLI.
The initial CLI only reads its own manifest to report the version.

## References

- [Node.js release schedule](https://nodejs.org/en/about/previous-releases)
- [TypeScript ESLint dependency compatibility](https://typescript-eslint.io/users/dependency-versions/)
- [Commander.js documentation](https://github.com/tj/commander.js)
