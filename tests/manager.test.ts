import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fixture, addCommand, waitFor, nodeCommand, sleep } from './helpers';
import { executionHash } from '../src/main/config';
import { Manager } from '../src/main/manager';
import { Store, atomicJSON } from '../src/main/store';
import { systemProcesses } from '../src/main/activity';
process.env.SHELL = '/bin/sh';

test('untrusted YAML is blocked individually and in batches; external edits revoke approval', async () => {
  const f = await fixture('processes:\n  Shared:\n    command: echo original\n');
  try {
    const p = f.manager.store.state.processes[0]; await assert.rejects(f.manager.start(p.id), /trust/);
    assert.match((await f.manager.batch(f.project.id, 'start-all'))[0].result, /untrusted/);
    f.manager.trust(p.id, executionHash(p)); await f.manager.start(p.id); await waitFor(() => f.manager.runtime(p.id).status === 'exited');
    fs.writeFileSync(path.join(f.root, 'eucaly.yml'), 'processes:\n  Shared:\n    command: echo changed\n');
    await f.manager.syncConfig(f.project.id); assert.equal(f.manager.view().trusted[p.id], false);
    await assert.rejects(f.manager.restart(p.id), /trust/);
    assert.throws(() => f.manager.trust(p.id, '0'.repeat(64)), /changed/);
  } finally { await f.cleanup(); }
});
test('PTY supports input, resize, live output, snapshot, clear without stopping and latest-setting restart', async () => {
  const f = await fixture();
  try {
    fs.mkdirSync(path.join(f.root, 'src'));
    const p = await addCommand(f, nodeCommand('console.log("READY", process.env.MARK, process.cwd()); process.stdin.on("data", data => console.log("INPUT", data.toString().trim())); setInterval(() => {}, 1000)'), { env: { MARK: 'before' } });
    await f.manager.start(p.id); await waitFor(() => f.manager.runtime(p.id).output.raw().includes('READY before'));
    const pid = f.manager.runtime(p.id).pid; f.manager.resize(p.id, 113, 37); f.manager.input(p.id, 'hello\r');
    await waitFor(() => f.manager.runtime(p.id).output.raw().includes('INPUT hello'));
    const snapshot = await f.manager.snapshot(p.id); assert(snapshot.data.includes('READY')); assert.equal(snapshot.cols, 113); assert.equal(snapshot.rows, 37); assert.equal(f.manager.runtime(p.id).pid, pid);
    await f.manager.clear(p.id); assert.equal(f.manager.runtime(p.id).pid, pid); assert.equal(f.manager.runtime(p.id).output.raw(), '');
    await f.manager.saveProcess({ id: p.id, projectId: f.project.id, name: p.name, command: p.command, working_dir: 'src', env: { MARK: 'after' }, auto_start: false });
    await f.manager.restart(p.id); await waitFor(() => f.manager.runtime(p.id).output.raw().includes('READY after'));
    assert.notEqual(f.manager.runtime(p.id).pid, pid); assert.equal(f.manager.runtime(p.id).cols, 113); assert(f.manager.runtime(p.id).output.raw().includes('/src'));
    await f.manager.stop(p.id); assert.equal(f.manager.runtime(p.id).status, 'stopped');
  } finally { await f.cleanup(); }
});
test('auto-restart exhausts after ten restarts; explicit stop cancels crash loops', async () => {
  const f = await fixture(); const notices: string[] = []; f.manager.on('event', e => { if (e.type === 'notice') notices.push(e.title); });
  try {
    f.manager.updateSettings({ language: 'en' });
    const p = await addCommand(f, 'printf crash; exit 0', { auto_restart: true });
    await f.manager.start(p.id); await waitFor(() => f.manager.runtime(p.id).status === 'exhausted', 12000);
    assert.equal(f.manager.runtime(p.id).restarts, 10); assert(f.manager.runtime(p.id).output.raw().includes('Auto-restart 10')); assert(notices.includes('Auto-restart paused'));
    await f.manager.start(p.id); await waitFor(() => f.manager.runtime(p.id).status === 'restarting'); await f.manager.stop(p.id); await sleep(500); assert.equal(f.manager.runtime(p.id).status, 'stopped');
  } finally { await f.cleanup(); }
});
test('bulk operations never stop regular terminals; local state persists separately', async () => {
  const f = await fixture();
  try {
    const terminal = await f.manager.terminal(f.project.id); const pid = f.manager.runtime(terminal.id).pid;
    const command = await addCommand(f, 'sleep 30'); await f.manager.start(command.id);
    await f.manager.batch(f.project.id, 'stop-all'); assert.equal(f.manager.runtime(terminal.id).pid, pid); assert.equal(f.manager.runtime(terminal.id).status, 'running'); assert.equal(f.manager.runtime(command.id).status, 'stopped');
    assert(!fs.existsSync(path.join(f.root, 'eucaly.yml'))); const restored = new Store(f.manager.store.directory); assert(restored.state.processes.some(p => p.id === command.id));
  } finally { await f.cleanup(); }
});
test('file watch has fixed two-stage 500ms suppression and uses running registration', async () => {
  const f = await fixture();
  try {
    fs.mkdirSync(path.join(f.root, 'src')); const file = path.join(f.root, 'src', 'a.ts'); fs.writeFileSync(file, 'a');
    const p = await addCommand(f, 'sleep 60', { restart_when_changed: ['src/**/*.ts'] }); await f.manager.start(p.id); const pid = f.manager.runtime(p.id).pid;
    await sleep(350); const start = Date.now(); fs.writeFileSync(file, 'b'); await sleep(300); fs.writeFileSync(file, 'c'); await sleep(300); fs.writeFileSync(file, 'd');
    await waitFor(() => f.manager.runtime(p.id).status === 'running' && f.manager.runtime(p.id).pid !== pid, 6000); assert(Date.now() - start >= 950);
    assert.equal(f.manager.runtime(p.id).restarts, 0); await f.manager.stop(p.id); fs.writeFileSync(file, 'e'); await sleep(1150); assert.equal(f.manager.runtime(p.id).status, 'stopped');
  } finally { await f.cleanup(); }
});
test('stop terminates owned children, including a child that ignores SIGTERM', async () => {
  const f = await fixture();
  try {
    fs.writeFileSync(path.join(f.root, 'child.cjs'), 'process.on("SIGTERM",()=>{}); console.log("CHILD",process.pid); setInterval(()=>{},100);');
    fs.writeFileSync(path.join(f.root, 'parent.cjs'), 'require("child_process").spawn(process.execPath,["child.cjs"],{stdio:"inherit"}); setInterval(()=>{},100);');
    const p = await addCommand(f, `${JSON.stringify(process.execPath)} parent.cjs`); await f.manager.start(p.id); await waitFor(() => f.manager.runtime(p.id).output.raw().includes('CHILD'));
    const childPid = Number(f.manager.runtime(p.id).output.raw().match(/CHILD (\d+)/)![1]); await f.manager.stop(p.id);
    await waitFor(async () => !(await systemProcesses()).some(r => r.pid === childPid));
  } finally { await f.cleanup(); }
});
test('adopted process identity is checked and ordinary stop / restart is rejected', async () => {
  const f = await fixture(); let child: ReturnType<typeof spawn> | undefined; let recovered: Manager | undefined;
  try {
    const p = await addCommand(f, 'sleep 30'); child = spawn('/bin/sh', ['-c', 'sleep 30']);
    const row = (await systemProcesses()).find(r => r.pid === child!.pid)!;
    atomicJSON(path.join(f.manager.store.directory, 'sessions.json'), [{ id: p.id, pid: child.pid, identity: row.identity, startedAt: new Date().toISOString() }]);
    recovered = new Manager(new Store(f.manager.store.directory)); await recovered.init(); assert.equal(recovered.runtime(p.id).status, 'adopted');
    await assert.rejects(recovered.stop(p.id), /adopted/); await assert.rejects(recovered.restart(p.id), /adopted/);
  } finally { child?.kill('SIGKILL'); await recovered?.shutdown(); await f.cleanup(); }
});
test('YAML edits preserve comments and sorting/trust are kept out of the file', async () => {
  const f = await fixture('# shared config\nprocesses:\n  Old:\n    command: echo hi\n    auto_start: false\n');
  try { const p = f.manager.store.state.processes[0]; await f.manager.saveProcess({ id: p.id, projectId: p.projectId, name: 'New', command: 'echo saved', auto_start: false }); const text = fs.readFileSync(path.join(f.root, 'eucaly.yml'), 'utf8'); assert(text.includes('# shared config')); assert(text.includes('New:')); assert(!text.includes('Old:')); assert(!text.includes('approvedHash')); assert.equal(f.manager.view().trusted[p.id], true); }
  finally { await f.cleanup(); }
});
test('notifications obey Important, All and None levels', async () => { const f = await fixture(); try { let count = 0; f.manager.on('event', e => { if (e.type === 'notice') count++; }); f.manager.notice('a','b'); assert.equal(count, 0); f.manager.notice('a','b','important'); assert.equal(count, 1); f.manager.store.state.settings.notifications = 'None'; f.manager.notice('a','b','important'); assert.equal(count, 1); f.manager.store.state.settings.notifications = 'All'; f.manager.notice('a','b'); assert.equal(count, 2); } finally { await f.cleanup(); } });

test('concurrent starts obey the process limit and do not duplicate a PTY', async () => {
  const f = await fixture();
  try {
    f.manager.store.state.settings.maxConcurrent = 1;
    const a = await addCommand(f, 'sleep 30'); const b = await addCommand(f, 'sleep 30');
    const results = await Promise.allSettled([f.manager.start(a.id), f.manager.start(b.id)]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal([...f.manager.runtimes.values()].filter(r => r.owned).length, 1);
    const started = [...f.manager.runtimes.values()].find(r => r.owned)!; const pid = started.pid;
    await Promise.all([f.manager.start(started.id), f.manager.start(started.id)]); assert.equal(started.pid, pid);
  } finally { await f.cleanup(); }
});
test('trust is rechecked after an asynchronous startup preparation', async () => {
  const f = await fixture();
  try {
    const p = await addCommand(f, 'echo approved'); const output = f.manager.runtime(p.id).output;
    const clear = output.clear.bind(output); output.clear = async () => { await clear(); p.env = { INJECTED: 'new configuration' }; };
    await assert.rejects(f.manager.start(p.id), /changed during startup/);
    assert.equal(f.manager.runtime(p.id).owned, false);
  } finally { await f.cleanup(); }
});
test('application startup auto-starts approved commands only', async () => {
  const f = await fixture('processes:\n  Untrusted:\n    command: sleep 30\n'); let restored: Manager | undefined;
  try {
    const yes = await addCommand(f, 'sleep 30', { auto_start: true }); const no = await addCommand(f, 'sleep 30', { auto_start: false });
    await f.manager.shutdown(); restored = new Manager(new Store(f.manager.store.directory)); await restored.init();
    assert.equal(restored.runtime(yes.id).status, 'running'); assert.equal(restored.runtime(no.id).status, 'stopped');
    assert.equal(restored.runtime(restored.store.state.processes.find(p => p.source === 'yaml')!.id).status, 'stopped');
  } finally { await restored?.shutdown(); await f.cleanup(); }
});
