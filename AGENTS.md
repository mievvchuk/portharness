# PortHarness development conventions

- Use professional English for source, comments, documentation, CLI output, commits and reviews.
- Maintain strict TypeScript, ESM and NodeNext imports; target Node.js 22.13+ on supported LTS lines.
- Prefer native Node.js APIs and the existing small dependency set. Keep commands thin and logic
  in the appropriate core or adapter module when that functionality is authorized.
- Use cross-platform paths and npm scripts; validate Windows PowerShell 5.1, macOS and Linux
  compatibility. Do not assume Bash is available.
- Do not expose secrets, inspect unrelated credentials or add telemetry. Never commit local
  environment files, build output, dependencies or coverage.
- Write focused tests for behavior and run formatting, linting, type checking, tests and build
  before committing. Use meaningful Conventional Commits.
- Respect the current phase boundary. Do not implement features or publish to npm without
  explicit owner authorization.
- See [architecture](docs/architecture.md) and [development](docs/development.md).
