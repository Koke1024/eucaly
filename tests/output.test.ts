import test from 'node:test';
import assert from 'node:assert/strict';
import { OutputBuffer, MAX_OUTPUT, TRIM_OUTPUT } from '../src/main/output';
test('snapshot retains colors, alternate screen, cursor and sequence without restarting', async () => {
  const output = new OutputBuffer(80, 24);
  try { output.append('\x1b[31mred\x1b[0m\r\nmain\x1b[?1049h\x1b[2J\x1b[5;3Halternate'); const snapshot = await output.snapshot(); assert(snapshot.data.includes('alternate')); assert(snapshot.data.includes('red')); assert(snapshot.data.includes('\x1b[31m')); assert(snapshot.data.includes('1049h')); assert.equal(snapshot.seq, 1); assert.equal(snapshot.cols, 80); }
  finally { output.dispose(); }
});
test('raw output shrinks to 7.5 MiB and headless scrollback stays within 10000 lines', async () => {
  const output = new OutputBuffer();
  try {
    output.append('a'.repeat(MAX_OUTPUT + 400)); await output.flush(); assert(output.bytes <= TRIM_OUTPUT); assert.equal(output.bytes, TRIM_OUTPUT);
    await output.clear(); output.append(Array.from({ length: 11000 }, (_, i) => `line ${i}\r\n`).join('')); await output.flush();
    assert(output.raw().split('\n').length <= 10001); assert(!output.raw().includes('line 0\r')); assert(output.terminal.buffer.normal.length <= 10000);
    await output.clear(); assert.equal(output.raw(), ''); assert.equal((await output.snapshot()).data, '');
  } finally { output.dispose(); }
});
test('UTF-8 trimming does not split multibyte characters', async () => { const output = new OutputBuffer(); try { output.append('あ'.repeat(Math.ceil(MAX_OUTPUT / 3) + 1)); await output.flush(); assert(!output.raw().includes('\ufffd')); assert(output.bytes <= TRIM_OUTPUT); } finally { output.dispose(); } });
