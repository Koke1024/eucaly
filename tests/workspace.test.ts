import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture } from './helpers';
import { dispatch } from '../src/main/api';
import { OutputBuffer } from '../src/main/output';
import { canBatch } from '../src/shared/batch';
import { emptyFilters, hasFilters, matchesProcess } from '../src/renderer/filters';

test('filtered batches only control explicit project commands and never fall back to all', async () => {
  const f = await fixture();
  const { manager, project } = f;
  try {
    fs.writeFileSync(path.join(f.root, 'hold.cjs'), 'setInterval(() => {}, 1000)');
    const create = (name: string) => manager.saveProcess({ projectId: project.id, name, command: 'node hold.cjs', auto_start: false });
    const a = await create('Web');
    const b = await create('Worker');
    const terminal = await manager.terminal(project.id);
    const terminalPid = manager.runtime(terminal.id).pid;
    const batch = (ids: string[], action = 'start-all') => dispatch(manager, 'commands.batch', { projectId: project.id, ids, action });
    assert.deepEqual(await batch([]), []);
    await assert.rejects(batch([a.id, terminal.id]), /selection changed/);
    const other = await manager.addProject({ root: f.directory, workspaceId: project.workspaceId });
    const outside = await manager.saveProcess({ projectId: other.id, name: 'Other', command: 'echo other' });
    await assert.rejects(batch([a.id, outside.id]), /selection changed/);
    assert.equal(manager.runtime(a.id).status, 'stopped');
    await batch([a.id, a.id]);
    assert.equal(manager.runtime(a.id).status, 'running');
    assert.equal(manager.runtime(b.id).status, 'stopped');
    await batch([b.id]);
    const activePid = manager.runtime(b.id).pid;
    assert.ok(activePid);
    await batch([a.id], 'restart-running');
    await batch([a.id], 'stop-all');
    assert.equal(manager.runtime(a.id).status, 'stopped');
    assert.equal(manager.runtime(b.id).pid, activePid);
    assert.equal(manager.runtime(terminal.id).pid, terminalPid);
    await manager.removeProcess(a.id);
    await assert.rejects(batch([b.id, a.id], 'stop-all'), /selection changed/);
    assert.equal(manager.runtime(b.id).pid, activePid);
  } finally { await f.cleanup(); }
});

test('batch counts exclude unapproved starts, read-only processes and terminals', async () => {
  const f = await fixture('processes:\n  Worker:\n    command: echo ready\n');
  try {
    const command = f.manager.store.state.processes[0];
    const runtime = f.manager.view().runtimes[0];
    assert.equal(canBatch('start-all', command, runtime, false), false);
    assert.equal(canBatch('start-auto', { ...command, auto_start: false }, runtime, true), false);
    assert.equal(canBatch('start-auto', { ...command, auto_start: true }, runtime, true), true);
    assert.equal(canBatch('start-all', { ...command, kind: 'terminal' }, runtime, true), false);
    assert.equal(canBatch('restart-running', command, runtime, true), false);
    assert.equal(canBatch('restart-all', command, { ...runtime, status: 'adopted' }, true), false);
    assert.equal(canBatch('stop-all', command, { ...runtime, status: 'adopted' }, true), false);
    assert.equal(canBatch('stop-all', command, { ...runtime, status: 'running', owned: true }, false), true);
    assert.match((await f.manager.batch(f.project.id, 'start-all', [command.id]))[0].result, /untrusted/);
  } finally { await f.cleanup(); }
});

test('combined filters match text, status, favorites and exact tags', async () => {
  const f = await fixture('processes:\n  Worker:\n    command: echo ready\n');
  try {
    const p = { ...f.manager.store.state.processes[0], tags: ['QA', 'Web'], favorite: true };
    const runtime = f.manager.view().runtimes[0];
    const filters = { ...emptyFilters, status: 'errors' as const, favorites: true, text: 'READY', tags: ['Web', 'QA'] };
    assert.equal(hasFilters(emptyFilters), false);
    assert.equal(hasFilters(filters), true);
    assert.equal(matchesProcess(p, 'Alpha', runtime, filters), false);
    const failed = { ...runtime, status: 'failed' as const };
    assert.equal(matchesProcess(p, 'Alpha', failed, filters), true);
    assert.equal(matchesProcess({ ...p, favorite: false }, 'Alpha', failed, filters), false);
    assert.equal(matchesProcess({ ...p, tags: ['Web'] }, 'Alpha', failed, filters), false);
    assert.equal(matchesProcess({ ...p, tags: ['Web'] }, 'Alpha', failed, { ...filters, match: 'any' }), true);
  } finally { await f.cleanup(); }
});

test('terminal header URL uses a local origin from the current run without tokens', async () => {
  const buffer = new OutputBuffer();
  try {
    buffer.append('https://other.local:8000/ http://localhost:8080@other.local/ http://localhost:99999/\n');
    assert.equal(buffer.localUrl, undefined);
    buffer.append('Local: \x1b[32mhttp://local');
    buffer.append('host:\x1b[1m51');
    buffer.append('73\x1b[0m/?token=x\r\n');
    assert.equal(buffer.localUrl, 'http://localhost:5173');
    buffer.resetLocalUrl();
    buffer.append('https://0.0.0.0:4178/ready\n');
    assert.equal(buffer.localUrl, 'https://127.0.0.1:4178');
    await buffer.clear();
    assert.equal(buffer.localUrl, undefined);
  } finally { await buffer.flush(); buffer.dispose(); }
});
