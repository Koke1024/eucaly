import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseDocument } from 'yaml';
import { z } from 'zod';
import type { CommandConfig, ProcessDefinition } from '../shared/types';

export const MAX_CONFIG_BYTES = 1024 * 1024;
export const MAX_WATCH_PATTERNS = 100;
export const MAX_WATCH_PATTERN_LENGTH = 512;
export const configSchema = z.object({
  command: z.string().trim().min(1).max(65536), working_dir: z.string().nullable().default(null),
  auto_start: z.boolean().default(true), auto_restart: z.boolean().default(false),
  restart_when_changed: z.array(z.string().max(MAX_WATCH_PATTERN_LENGTH)).max(MAX_WATCH_PATTERNS).default([]),
  env: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string()).default({})
}).strict();
const yamlSchema = z.object({ name: z.string().optional(), icon: z.string().optional(), icon_initials: z.string().max(8).optional(), processes: z.record(z.string().min(1), configSchema).default({}) }).strict();
export function readConfig(root: string) {
  const file = path.join(root, 'eucaly.yml');
  if (!fs.existsSync(file)) return yamlSchema.parse({});
  const realRoot = fs.realpathSync(root);
  const realFile = fs.realpathSync(file);
  if (!isWithin(realRoot, realFile)) throw new Error('eucaly.yml must resolve to a file inside the project.');
  const stat = fs.statSync(realFile);
  if (!stat.isFile() || stat.size > MAX_CONFIG_BYTES) throw new Error('eucaly.yml must be a file no larger than 1 MiB.');
  const data = fs.readFileSync(file);
  if (data.length > MAX_CONFIG_BYTES) throw new Error('eucaly.yml exceeds 1 MiB.');
  const doc = parseDocument(data.toString('utf8'), { uniqueKeys: true });
  if (doc.errors.length) throw new Error(doc.errors[0].message);
  const config = yamlSchema.parse(doc.toJS({ maxAliasCount: 50 }) ?? {});
  for (const entry of Object.values(config.processes)) resolveWorkingDir(root, entry.working_dir);
  return config;
}
export function isWithin(root: string, target: string) { const rel = path.relative(root, target); return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel)); }
export function resolveWorkingDir(root: string, input: string | null) {
  const realRoot = fs.realpathSync(root);
  if (/^\\\\(?:wsl\$|wsl.localhost)\\/i.test(root) && input && path.win32.isAbsolute(input)) throw new Error('WSL projects require a relative working directory.');
  const candidate = path.resolve(realRoot, input || '.');
  if (!path.isAbsolute(input || '') && !isWithin(realRoot, candidate)) throw new Error('Working directory must be inside the project.');
  const real = fs.realpathSync(candidate);
  if (!isWithin(realRoot, real) || !fs.statSync(real).isDirectory()) throw new Error('Working directory must resolve to a directory inside the project.');
  return real;
}
export function executionHash(p: CommandConfig) {
  return crypto.createHash('sha256').update(JSON.stringify({ command: p.command, working_dir: p.working_dir, env: Object.fromEntries(Object.entries(p.env).sort(([a], [b]) => a.localeCompare(b))), auto_start: p.auto_start, auto_restart: p.auto_restart, restart_when_changed: p.restart_when_changed })).digest('hex');
}
export function isTrusted(p: ProcessDefinition) { return !p.removedFromConfig && p.approvedHash === executionHash(p); }
export function commandRevision(p: ProcessDefinition) {
  return crypto.createHash('sha256').update(JSON.stringify({
    id: p.id, projectId: p.projectId, name: p.name, kind: p.kind,
    execution: executionHash(p), source: p.source, yamlKey: p.yamlKey,
    approvedHash: p.approvedHash, favorite: p.favorite, lesser: p.lesser,
    tags: p.tags, order: p.order, removedFromConfig: p.removedFromConfig || false
  })).digest('hex');
}
type GlobToken = { kind: 'dirStar' } | { kind: 'star' } | { kind: 'any' } | { kind: 'lit'; char: string };
function tokenizeGlob(pattern: string): GlobToken[] {
  const tokens: GlobToken[] = [];
  for (let i = 0; i < pattern.length; i++) {
    if (pattern.slice(i, i + 3) === '**/') {
      const prev = tokens.at(-1);
      if (prev?.kind !== 'dirStar') tokens.push({ kind: 'dirStar' });
      i += 2;
    } else if (pattern[i] === '*') {
      if (tokens.at(-1)?.kind !== 'star') tokens.push({ kind: 'star' });
    } else if (pattern[i] === '?') {
      tokens.push({ kind: 'any' });
    } else {
      tokens.push({ kind: 'lit', char: pattern[i] });
    }
  }
  return tokens;
}
function matchGlob(tokens: GlobToken[], text: string): boolean {
  const n = text.length;
  let prev = new Uint8Array(n + 1);
  let next = new Uint8Array(n + 1);
  prev[0] = 1;
  for (const token of tokens) {
    next.fill(0);
    if (token.kind === 'star') {
      let seen = 0;
      for (let j = 0; j <= n; j++) {
        if (prev[j]) seen = 1;
        if (seen) next[j] = 1;
      }
    } else if (token.kind === 'dirStar') {
      let seen = 0;
      for (let j = 0; j <= n; j++) {
        if (prev[j]) {
          next[j] = 1;
          seen = 1;
        }
        if (seen && j < n && text[j] === '/') next[j + 1] = 1;
      }
    } else if (token.kind === 'any') {
      for (let j = 0; j < n; j++) {
        if (prev[j]) next[j + 1] = 1;
      }
    } else {
      const ch = token.char;
      for (let j = 0; j < n; j++) {
        if (prev[j] && text[j] === ch) next[j + 1] = 1;
      }
    }
    const swap = prev;
    prev = next;
    next = swap;
  }
  return prev[n] === 1;
}
export function watchPattern(root: string, pattern: string): { root: string; regex: { test(value: string): boolean } } | null {
  if (!pattern || pattern.length > MAX_WATCH_PATTERN_LENGTH || path.posix.isAbsolute(pattern) || path.win32.isAbsolute(pattern) || pattern.includes('\\') || pattern.split('/').includes('..')) return null;
  const prefix = pattern.split('/'); const firstWildcard = prefix.findIndex(p => /[*?]/.test(p));
  const base = firstWildcard === -1 ? path.dirname(pattern) : prefix.slice(0, firstWildcard).join('/') || '.';
  const candidate = path.resolve(root, base);
  try { if (!isWithin(fs.realpathSync(root), fs.realpathSync(candidate)) || !fs.statSync(candidate).isDirectory()) return null; } catch { return null; }
  const tokens = tokenizeGlob(pattern);
  return { root: candidate, regex: { test: (value: string) => matchGlob(tokens, value) } };
}
