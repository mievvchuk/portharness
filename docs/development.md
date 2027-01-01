# Development workflow

Install a compatible Node.js LTS release and npm, then clone the repository:

```sh
git clone https://github.com/mievvchuk/portharness.git
cd portharness
npm ci
```

Run the CLI directly in development:

```sh
npm run dev -- --help
npm run dev -- --version
```

The only supported CLI behavior in this phase is help and version reporting.

## Checks

Run the same commands used in continuous integration before committing:

```sh
npm ci
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
node dist/index.js --version
```

Use `npm run format` to apply formatting, `npm run test:watch` during development, and
`npm run test:coverage` to inspect V8 coverage. Coverage is for the code executed inside Vitest;
the separate spawned CLI smoke checks may not contribute to those percentages.

The CI workflow tests Node.js 22, 24 and 26 on Linux, macOS and Windows. Scripts rely on npm and
native Node.js entry points rather than Bash-specific commands, so the same commands work in
Windows PowerShell 5.1.

Use small, meaningful Conventional Commits. Review diffs and do not commit build output, dependency
directories, local credentials or test coverage. Keep the npm package private until an explicitly
authorized release.
