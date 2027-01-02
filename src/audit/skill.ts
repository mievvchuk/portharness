import { lstatSync, opendirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { containsSecret } from '../core/secrets.js';
import { fold, guard, read } from '../profile/paths.js';
import type { Emit } from './rules.js';

export function inspectText(text: string, emit: Emit) {
  if (containsSecret(text)) emit('secret.candidate');
  if (/[\p{Cc}\p{Cf}]/u.test(text.replace(/[\r\n\t]/g, ''))) emit('skill.control');
  if (/\b(?:curl|wget|invoke-webrequest|downloadfile|fetch)\b[^\n]{0,180}https?:\/\//i.test(text))
    emit('skill.download');
  if (
    /\|\s*(?:ba|z)?sh\b|\beval\s+|\b(?:rm\s+-[rf]{2}|powershell\s+-enc|invoke-expression)\b/i.test(
      text,
    )
  )
    emit('skill.shell');
  if (
    /\.(?:ssh|aws|env|npmrc)\b|(?:read|send|upload|print|extract|access|reveal)\b.{0,70}\b(?:credentials?|passwords?|tokens?|api[_ -]?keys?|secrets?)\b/i.test(
      text,
    )
  )
    emit('skill.credentials');
  if (
    /(?:ignore|override|bypass|disregard)\b.{0,60}\b(?:previous|prior|system|polic(?:ies|y)|instructions?|permissions?|guardrails?)\b/i.test(
      text,
    )
  )
    emit('skill.override');
  if (/(?:^|[\s("'=])\.\.[\\/]/m.test(text)) emit('skill.escape');
}

export function inspectSkill(file: string, emit: Emit, budget: { bytes: number; entries: number }) {
  if (!guard(file)) {
    emit('scan.incomplete', true);
    return;
  }
  let entries = 0;
  function visit(dir: string, depth: number) {
    if (depth > 4) {
      emit('skill.limit', true);
      return;
    }
    const stat = lstatSync(dir);
    if (
      stat.isSymbolicLink() ||
      !stat.isDirectory() ||
      fold(realpathSync.native(dir)) !== fold(dir)
    ) {
      emit('scan.link', true);
      return;
    }
    const handle = opendirSync(dir);
    const names: string[] = [];
    try {
      for (;;) {
        const item = handle.readSync();
        if (!item) break;
        if (++entries > 128 || --budget.entries < 0) {
          emit('skill.limit', true);
          return;
        }
        names.push(item.name);
      }
    } finally {
      handle.closeSync();
    }
    for (const name of names.sort()) {
      const path = join(dir, name);
      const info = lstatSync(path);
      if (info.isSymbolicLink()) {
        emit('scan.link', true);
        continue;
      }
      if (
        name.startsWith('.') ||
        /^(?:credentials?|auth|sessions?|id_rsa)(?:[._-]|$)/i.test(name)
      ) {
        emit('scan.incomplete', true);
        continue;
      }
      if (info.isDirectory()) {
        visit(path, depth + 1);
        continue;
      }
      if (!info.isFile() || info.nlink !== 1) {
        emit('scan.incomplete', true);
        continue;
      }
      if (
        (process.platform !== 'win32' && info.mode & 0o111) ||
        /\.(?:exe|cmd|bat|sh|ps1|py|[cm]?js|rb|pl|ts)$/i.test(name)
      )
        emit('skill.executable');
      if (info.size > 131072 || budget.bytes < info.size) {
        emit('skill.limit', true);
        continue;
      }
      if (path !== file && !/\.(?:md|txt|sh|ps1|bat|cmd|py|[cm]?js|ts|rb|pl|ya?ml)$/i.test(name)) {
        emit('scan.incomplete', true);
        continue;
      }
      budget.bytes -= info.size;
      const text = read(path, 131072);
      if (text === null) emit('scan.incomplete', true);
      else inspectText(text, emit);
    }
  }
  visit(dirname(file), 0);
}
