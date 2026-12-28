import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, waitFor } from './helpers';
import { dispatch } from '../src/main/api';
import { ProjectLogs } from '../src/main/logs';
import { RunHistory } from '../src/main/history';
import { mergeLogs, severity } from '../src/shared/monitor';

test('log deltas preserve arrival order across interleaved chunks, ANSI and CR updates', () => {
  const logs = new ProjectLogs();
  logs.append('a', '\x1b]0;hidden title');
  logs.append('a', '\x07\x1b[3');
  logs.append('a', '1mERR');
  logs.append('b', 'WARN test\r\n30%');
  const first = logs.read();
  logs.append('a', 'OR\x1b[0m request\r');
  logs.append('a', '\nnext');
  logs.append('b', '\r80%\r100%\r\n');
  const delta = logs.read(first.cursor);
  assert.deepEqual(first.lines.map(l => l.text), ['ERR', 'WARN test', '30%']);
  const merged = mergeLogs(first.lines, delta);
  assert.deepEqual(merged, logs.read().lines);
  assert.deepEqual(merged.map(l => l.text), ['ERROR request', 'WARN test', '100%', 'next']);
  assert.deepEqual(merged.map(l => severity(l.text)), ['error', 'warn', 'info', 'info']);
  assert.equal(severity('warning: sample'), 'warn');
  assert.equal(severity('警告：空き容量が不足しています'), 'warn');
  assert.equal(severity('起動に失敗しました。'), 'error');
  assert.equal(severity('接続エラー'), 'error');
  assert.equal(severity('failed assertion'), 'error');
  assert.equal(severity('noerrors'), 'info');
  logs.clear('a');
  const cleared = logs.read(delta.cursor);
  assert.equal(cleared.reset, true);
  assert.deepEqual(mergeLogs(merged, cleared).map(l => l.source), ['b', 'b']);
  assert.deepEqual(logs.read(cleared.cursor).lines, []);
});

test('ConPTY screen repaints after resizing do not duplicate old logs or mask actual repeats', () => {
  const logs = new ProjectLogs();
  logs.append('a', 'ERROR problem\r\n');
  logs.expectRepaint('a');
  logs.append('a', '\x1b[25l\x1b[32m\x1b[HERROR problem\x1b[K\r\n\x1b[K');
  logs.append('a', '\x1b[2;1H\x1b[?25hERROR problem\r\n');
  assert.deepEqual(logs.read().lines.map(l => l.text), ['ERROR problem', 'ERROR problem']);
});

test('bounded stream drops expired rows from renderer deltas and caps individual lines', () => {
  const logs = new ProjectLogs();
  logs.append('a', 'previous\n');
  const before = logs.read();
  logs.append('a', 'foo\n'.repeat(1800));
  logs.append('a', 'x'.repeat(1000000));
  const after = mergeLogs(before.lines, logs.read(before.cursor));
  assert.equal(after.length, 1500);
  assert.equal(after.at(-1)?.text.length, 4097);
  assert.ok(!after.some(l => l.text === 'previous'));
});

test('live project logs and history track process runs, restart, clearing and exit without storing output', async () => {
  const f = await fixture();
  const { manager, project } = f;
  try {
    const projectId = project.id;
    fs.writeFileSync(path.join(f.root, 'hold.cjs'), "console.log('WARN transient data');setInterval(()=>{},1000);");
    const p = await manager.saveProcess({ projectId, name: 'API', command: 'node hold.cjs', env: { EXAMPLE: 'private-value' } });
    const history = () => manager.history.read(projectId).runs;
    const logs = manager.projectLogs(projectId);
    await manager.start(p.id);
    await waitFor(() => logs.read().lines.some(l => l.text.includes('transient data')));
    const first = history()[0];
    assert.equal(first.status, 'running');
    assert.equal(first.pid, manager.runtime(p.id).pid);
    const recovered = new RunHistory(manager.store.directory);
    assert.equal(recovered.read(projectId).runs[0].status, 'interrupted');
    recovered.recover(p.id, first.pid!, new Date(first.startedAt).toISOString());
    assert.equal(recovered.read(projectId).runs[0].status, 'adopted');
    await manager.restart(p.id);
    assert.equal(history()[0].restarts, 1);
    assert.equal(history()[1].status, 'stopped');
    assert.ok(history()[1].endedAt! >= first.startedAt);
    await manager.stop(p.id);
    await manager.clear(p.id);
    assert.equal(logs.read().lines.length, 0);
    fs.writeFileSync(path.join(f.root, 'fail.cjs'), 'process.exit(7)');
    const fail = await manager.saveProcess({ projectId, name: 'Fail', command: 'node fail.cjs' });
    await manager.start(fail.id);
    await waitFor(() => manager.runtime(fail.id).status === 'failed');
    assert.equal(history()[0].exitCode, 7);
    assert.equal(history()[0].restarts, 0);
    assert.deepEqual(await dispatch(manager, 'history.list', { projectId }), new RunHistory(manager.store.directory).read(projectId));
    const file = fs.readFileSync(path.join(manager.store.directory, 'history.json'), 'utf8');
    assert.doesNotMatch(file, /private-value|transient data|hold\.cjs/);
    await assert.rejects(dispatch(manager, 'logs.list', { projectId: p.id }), /Project not found/);
    await manager.removeProject(projectId);
    assert.deepEqual(history(), []);
  } finally { await f.cleanup(); }
});
