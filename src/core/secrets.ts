// No matched text leaves these predicates.
const token =
  /(?:sk-(?:proj-|ant-)?[a-z0-9_-]{8,}|gh[pousr]_|github_pat_|xox[baprs]-|AKIA[A-Z0-9]{16}|eyJ[a-z0-9_-]{6,}\.|glpat-|npm_[a-z0-9]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY)/i;
export const sensitiveKey =
  /(?:auth(?:orization)?|token|pass(?:word|wd)|secret|cookie|api[-_]?key|access[-_]?key|private[-_]?key)/i;
export function placeholder(value: string) {
  return /^(?:(?:Bearer|Basic)\s+)?(?:\$\{[a-z_]\w*\}|\$[a-z_]\w*|%[a-z_]\w*%)$/i.test(
    value.trim(),
  );
}
export function containsSecret(text: string) {
  if (
    token.test(text) ||
    /\b(?:bearer|basic)\s+[a-z0-9+/_.-]{6,}|https?:\/\/[^\s/]{1,256}@/i.test(text)
  )
    return true;
  for (const match of text.matchAll(
    /(?:access[_-]?key|api[_-]?key|token|password|passwd|secret|authorization|cookie)\s*["']?\s*[:=]\s*["']?([^\s"',;]+)/gi,
  )) {
    if (!placeholder(match[1] ?? '')) return true;
  }
  return false;
}
export function unsafeLabel(text: string) {
  return (
    token.test(text) ||
    /(?:^|[-_.])(?:sk-|AKIA|eyJ|bearer|password|secret|token|api[-_]?key)|[A-Za-z0-9]{32,}|[\p{C}\p{Zl}\p{Zp}]/iu.test(
      text,
    )
  );
}
export function safePath(path: string) {
  return path
    .split(/([\\/])/)
    .map((part) => (unsafeLabel(part) || containsSecret(part) ? '[redacted]' : part))
    .join('');
}
