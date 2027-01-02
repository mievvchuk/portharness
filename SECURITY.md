# Security policy

## Supported versions

PortHarness is pre-release. Security work targets the current main branch on the Node.js versions declared in package.json. There is no published npm release or maintained backport line. Check the commit and CI results before testing.

## Report privately

Use [GitHub private vulnerability reporting](https://github.com/mievvchuk/portharness/security/advisories/new) if available. If GitHub does not offer the form, contact [the maintainer](https://github.com/mievvchuk) through a verified private contact listed on their profile. If neither channel is available, request a reporting channel without disclosing the issue.

Do not post vulnerabilities, exploit details, credentials or personal files in public issues, discussions, pull requests or CI logs. Include the affected commit, operating system, Node version, expected behavior, impact and a minimal synthetic reproduction. Keep disclosure coordinated with the maintainer. Never attach private backups. Revoke exposed credentials through the issuing service.

## Contributing security changes

- Use a temporary home and repository. Do not test against a user's real configuration or live service.
- Preserve read-only previews, explicit approval, redaction and fail-closed write checks. Include negative and cross-platform regression tests.
- Explain dependency, lifecycle script, lockfile and GitHub Actions changes. Pin actions to full commit IDs and minimize token permissions. Never run untrusted contributions with privileged credentials.
- Run the checks in [development](docs/development.md), review staged changes for sensitive data and update the [threat model](docs/threat-model.md) when a trust boundary changes.
