import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { configSchema, executionHash, MAX_CONFIG_BYTES, readConfig, resolveWorkingDir, watchPattern } from '../src/main/config';
import { temporary } from './helpers';
test('YAML defaults, empty files, strict env and duplicate keys', () => {
  const root = temporary(); const file = path.join(root, 'eucaly.yml');
  try {
    for (const data of ['', '# Just comments\n']) { fs.writeFileSync(file, data); assert.deepEqual(readConfig(root).processes, {}); }
    fs.writeFileSync(file, 'name: Demo\nprocesses:\n  Dev:\n    command: echo hello\n    env:\n      PORT: "3000"\n');
    const p = readConfig(root).processes.Dev; assert.equal(p.auto_start, true); assert.equal(p.auto_restart, false); assert.equal(p.env.PORT, '3000');
    fs.writeFileSync(file, 'processes:\n  Dev:\n    command: hello\n    env:\n      PORT: 3000\n'); assert.throws(() => readConfig(root));
    fs.writeFileSync(file, 'name: one\nname: two\n'); assert.throws(() => readConfig(root), /unique/);
    fs.writeFileSync(file, '#'.repeat(MAX_CONFIG_BYTES + 1)); assert.throws(() => readConfig(root), /1 MiB/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test('working directory rejects traversal, outside absolute paths, and symlinks', () => {
  const root = temporary(); const outside = temporary(); fs.mkdirSync(path.join(root, 'src')); fs.symlinkSync(outside, path.join(root, 'escape'));
  try { assert.equal(resolveWorkingDir(root, 'src'), fs.realpathSync(path.join(root, 'src'))); assert.equal(resolveWorkingDir(root, path.join(root, 'src')), fs.realpathSync(path.join(root, 'src'))); assert.throws(() => resolveWorkingDir(root, '..')); assert.throws(() => resolveWorkingDir(root, outside)); assert.throws(() => resolveWorkingDir(root, 'escape')); }
  finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); }
});
test('safe globs support slash-spanning star and reject unsafe / missing roots', () => {
  const root = temporary(); const outside = temporary(); fs.mkdirSync(path.join(root, 'src')); fs.symlinkSync(outside, path.join(root, 'escape'));
  try { const p = watchPattern(root, 'src/*.ts')!; assert(p.regex.test('src/nested/file.ts')); assert(watchPattern(root, 'src/**/*.ts')!.regex.test('src/a.ts')); for (const pattern of ['/tmp/*', '../*', 'src/../*', 'C:\\tmp\\*', 'missing/**', 'escape/**']) assert.equal(watchPattern(root, pattern), null, pattern); }
  finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); }
});
test('trust hashes include execution settings and canonicalize env ordering', () => {
  const p = configSchema.parse({ command: 'echo hi', env: { B: '2', A: '1' } });
  assert.equal(executionHash(p), executionHash({ ...p, env: { A: '1', B: '2' } }));
  for (const patch of [{ command: 'echo changed' }, { working_dir: 'src' }, { auto_start: false }, { auto_restart: true }, { restart_when_changed: ['**'] }, { env: { A: 'other' } }]) assert.notEqual(executionHash(p), executionHash({ ...p, ...patch }));
});
