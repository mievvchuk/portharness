import { execFileSync } from 'node:child_process';
import { readFileSync, lstatSync } from 'node:fs';

// Only inspect the checked-out, tracked tree. Never log matched content or filenames.
const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
const credentials =
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{50,}|\bAKIA[A-Z0-9]{16}\b|\b(?:sk-(?:proj-|ant-)?|npm_)[A-Za-z0-9_-]{30,}/;
for (const file of files) {
  const stat = lstatSync(file);
  if (
    !stat.isFile() ||
    stat.size > 4194304 ||
    /(^|\/)(\.portharness|\.env|portharness\.json)(\/|$)/i.test(file)
  )
    throw Error('Review unsupported tracked files or private artifacts.');
  if (credentials.test(readFileSync(file, 'utf8')))
    throw Error('Potential credential in tracked files. Inspect privately.');
}

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path) continue;
  if (
    !/^https:\/\/registry\.npmjs\.org\//.test(entry.resolved) ||
    !/^sha512-[a-zA-Z0-9+/]{86}==$/.test(entry.integrity)
  )
    throw Error('Review dependency origin and SHA-512 integrity.');
  if (entry.hasInstallScript && !['node_modules/esbuild', 'node_modules/fsevents'].includes(path))
    throw Error('Review a new lifecycle script before installation.');
}
