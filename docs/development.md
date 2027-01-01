# Development workflow

## Set up the checkout

Install npm and a supported Node.js release. The supported lines are 22.x from 22.13.0, 24.x
and 26.x. Node.js 24 LTS is the recommended baseline.

```sh
git clone https://github.com/mievvchuk/portharness.git
cd portharness
npm ci
npm run dev -- --help
npm run dev -- --version
npm run dev -- doctor
npm run dev -- info
npm run dev -- agents
npm run dev -- agents inspect codex
```

Use the compiled entry point for scripts. npm's development script prints its own heading
unless run with `npm run --silent dev -- doctor --json`.

## Test a local installation

Build with `npm run build` in the checkout. To try the npm executable without publishing or
installing globally, use a new sibling directory.

```sh
cd ..
mkdir portharness-demo
cd portharness-demo
npm install --no-save --install-links ../portharness
```

Run `./node_modules/.bin/portharness --version` on Linux or macOS. In Windows PowerShell 5.1,
run `.\node_modules\.bin\portharness.cmd --version`. The installation is a copy of the build.
Use `node dist/index.js` from the checkout to test subsequent builds.

## Checks

Run from the repository root before committing.

```sh
npm ci
npm run build
npm run lint
npm run format:check
npm run typecheck
npm test
npm run test:coverage
npm pack --dry-run
node dist/index.js --help
node dist/index.js --version
node dist/index.js info
node dist/index.js info --json
node dist/index.js doctor
node dist/index.js doctor --json
node dist/index.js agents
node dist/index.js agents --json
node dist/index.js agents inspect claude --json
node dist/index.js agents inspect codex --json
```

Use `npm run format` to apply formatting and `npm run test:watch` during development.
Vitest covers the core, adapter, renderer and command handling in process. Separate CLI tests
start Node.js with an empty or isolated search path. Agent tests use temporary homes, mock
launchers, package metadata and controlled version processes. No real agents or accounts are required.
Subprocess execution of the entry point does not contribute to in-process V8 coverage.

GitHub Actions runs the main checks on Node.js 22, 24 and 26 on Linux, macOS and Windows.
It runs compiled reports and checks JSON parsing in Windows PowerShell 5.1 and PowerShell 7.
Coverage measurement and package inspection are local checks. Inspect the dry run for
`dist/`, the manifest, README and license. Do not publish the package.

Review diffs and use Conventional Commits. Keep dependencies, build output, local credentials
and coverage out of version control. See the [CLI contract](cli.md) and [architecture](architecture.md).
