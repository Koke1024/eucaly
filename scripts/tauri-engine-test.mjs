import { spawn } from 'node:child_process';
import readline from 'node:readline';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const target = process.env.EUCALY_TAURI_TARGET || `${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-${process.platform === 'darwin' ? 'apple-darwin' : process.platform === 'win32' ? 'pc-windows-msvc' : 'unknown-linux-gnu'}`;
const node = path.resolve(process.argv[2] || `src-tauri/binaries/eucaly-node-${target}${process.platform === 'win32' ? '.exe' : ''}`);
const engine = path.resolve(process.argv[3] || 'src-tauri/engine/index.cjs');
const home = await fs.mkdtemp(path.join(os.tmpdir(), 'eucaly-tauri-engine-'));
const root = path.join(home, '日本語 project'); await fs.mkdir(root);
const env = { ...process.env, EUCALY_HOME: home, SHELL: '/bin/sh' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const child = spawn(node, [engine], { env, stdio: ['pipe', 'pipe', 'pipe'] });
let sequence = 0, fatal = '', stderr = ''; const pending = new Map(); const events = [];
const languages = [];
child.stderr.on('data', data => { stderr += data; });
const lines = readline.createInterface({ input: child.stdout });
lines.on('line', line => {
  const message = JSON.parse(line);
  if (message.language) languages.push(message.language);
  if (message.fatal) fatal = message.fatal;
  if (message.event) events.push(message.event);
  if (pending.has(message.id)) { const { resolve, reject, timer } = pending.get(message.id); clearTimeout(timer); pending.delete(message.id); message.error ? reject(new Error(message.error)) : resolve(message.result); }
});
const rpc = (method, args = {}) => new Promise((resolve, reject) => {
  const id = ++sequence;
  const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout: ${method}. ${fatal} ${stderr}`)); }, 15000);
  pending.set(id, { resolve, reject, timer }); child.stdin.write(JSON.stringify({ id, method, args }) + '\n');
});
const until = async (check, label) => { const deadline = Date.now() + 12000; while (Date.now() < deadline) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 40)); } throw new Error(`Timeout: ${label}`); };
const mcp = new Client({ name: 'tauri-engine-test', version: '1.0.0' });
const tool = async (name, args = {}) => { const result = await mcp.callTool({ name, arguments: args }); assert(!result.isError, JSON.stringify(result)); return result.structuredContent; };
const exited = new Promise(resolve => child.once('exit', resolve));
try {
  const state = await rpc('state'); assert.equal(state.desktop, 'tauri');
  await mcp.connect(new StdioClientTransport({ command: node, args: [path.join(path.dirname(engine), 'eucaly-mcp.cjs')], env, cwd: os.tmpdir() }));
  assert.equal((await mcp.listTools()).tools.length, 39);
  const project = await tool('eucaly_create_project', { root, workspaceId: state.workspaces[0].id });
  const manifest = path.join(root, 'package.json');
  await fs.writeFile(manifest, JSON.stringify({ scripts: { 'test:ui': 'echo test', 'unsafe & name': 'echo excluded' } }));
  assert.deepEqual(await rpc('commands.detect', { id: project.id }), [{ name: 'test:ui', command: 'npm run test:ui' }]);
  const launch = await rpc('launch.get', { id: project.id });
  await rpc('launch.save', { projectId: project.id, ...launch, environment: 'test', profiles: { test: { SAMPLE_VARIABLE: 'test-only-value' } } });
  assert.equal((await rpc('launch.get', { id: project.id })).environment, 'test');
  assert(!JSON.stringify(await rpc('state')).includes('test-only-value'));
  // Record the actual argument vector without starting the user's editor.
  const editor = path.join(home, 'test-editor.cjs');
  const argsFile = path.join(home, 'opened.json');
  await fs.writeFile(editor, "require('node:fs').writeFileSync(process.argv[2], JSON.stringify(process.argv.slice(3)))");
  await rpc('settings.update', { editor: node, editorArgs: [editor, argsFile, '{path}', '{line}'] });
  await rpc('file.open', { projectId: project.id, path: 'package.json', line: 37 });
  await until(() => fs.stat(argsFile).then(stat => stat.size > 0, () => false), 'editor arguments');
  assert.deepEqual(JSON.parse(await fs.readFile(argsFile, 'utf8')), [await fs.realpath(manifest), '37']);
  const commandText = process.platform === 'win32' ? 'echo TAURI_PTY_OK & ping -n 60 127.0.0.1 >NUL' : 'printf "TAURI_PTY_OK\\n"; sleep 60';
  const command = await tool('eucaly_create_command', { projectId: project.id, name: 'Worker', command: commandText, tags: ['アプリA', '本番環境'] });
  await assert.rejects(rpc('processes.start', { id: command.id }), /trust/);
  await tool('eucaly_trust_command', { id: command.id, hash: command.hash });
  await rpc('processes.start', { id: command.id });
  await until(async () => (await tool('eucaly_read_output', { id: command.id })).output.includes('TAURI_PTY_OK'), 'native PTY');
  await until(() => events.some(event => event.type === 'output' && event.data.includes('TAURI_PTY_OK')), 'streamed output');
  const pid = (await rpc('state')).runtimes.find(r => r.id === command.id).pid;
  assert.equal((await rpc('state')).runtimes.find(r => r.id === command.id).environment, 'test');
  await until(async () => (await rpc('resources.list'))[project.id]?.some(point => point.memory > 0 && point.cpu != null), 'CPU and memory');
  console.log('PASS: package scripts, launch profiles, file/line arguments, CPU and memory samples.');
  assert.equal(state.settings.language, 'system');
  assert.equal(languages[0], state.systemLanguage);
  for (const language of ['ja', 'en', 'system']) {
    await tool('eucaly_update_settings', { patch: { language } });
    const current = await rpc('state');
    assert.equal(current.settings.language, language);
    assert.equal(languages.at(-1), language === 'system' ? state.systemLanguage : language);
    assert.equal(current.runtimes.find(r => r.id === command.id).pid, pid);
    assert.equal(current.processes.find(p => p.id === command.id).command, commandText);
  }
  const scope = { projectId: project.id };
  const group = await rpc('groups.save', { ...scope, name: 'Development', ids: [command.id] });
  assert.deepEqual(group.ids, [command.id]);
  const log = await rpc('logs.list', scope);
  assert.ok(log.lines.some(line => line.source === command.id && line.text.includes('TAURI_PTY_OK')));
  assert.equal((await rpc('history.list', scope)).runs[0].pid, pid);
  await rpc('processes.resize', { id: command.id, cols: 83, rows: 21 });
  const snapshot = await rpc('processes.snapshot', { id: command.id }); assert.equal(snapshot.cols, 83); assert.equal(snapshot.rows, 21); assert(snapshot.data.includes('TAURI_PTY_OK'));
  const latest = await tool('eucaly_get_command', { id: command.id });
  await tool('eucaly_update_command', { id: command.id, expectedRevision: latest.revision, patch: { tags: ['アプリA', '開発環境'] } });
  assert.equal((await rpc('state')).runtimes.find(r => r.id === command.id).pid, pid);
  assert.equal((await tool('eucaly_list_commands', { tags: ['アプリA', '開発環境'] })).commands.length, 1);
  assert.equal((await tool('eucaly_list_commands', { tags: ['本番環境'] })).commands.length, 0);
  await tool('eucaly_update_settings', { patch: { fontSize: 18 } }); assert.equal((await rpc('state')).settings.fontSize, 18);
  await assert.rejects(rpc('file.open', { projectId: project.id, path: '../../' }), /outside/);
  await assert.rejects(rpc('engine.window', { workspaceId: 'not-a-uuid' }));
  const second = spawn(node, [engine], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  let secondOutput = ''; second.stdout.on('data', data => { secondOutput += data; });
  assert.equal(await new Promise(resolve => second.once('exit', resolve)), 1); assert.match(secondOutput, /Another Eucaly/);
  assert.equal((await rpc('state')).runtimes.find(r => r.id === command.id).pid, pid);
  const terminal = await rpc('terminals.add', { projectId: project.id });
  await rpc('processes.input', { id: terminal.id, data: `echo TAURI_INPUT_OK${process.platform === 'win32' ? '\r' : '\n'}` });
  await until(async () => (await rpc('processes.output', { id: terminal.id })).output.includes('TAURI_INPUT_OK\r\n'), 'interactive input');
  await rpc('commands.batch', { projectId: project.id, action: 'stop-all' });
  assert.equal((await rpc('state')).runtimes.find(r => r.id === terminal.id).status, 'running');
  const { runs } = await rpc('history.list', scope);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, 'stopped');
  assert.ok(runs[0].endedAt >= runs[0].startedAt);
  assert.ok((await rpc('logs.list', scope)).lines.every(line => line.source === command.id));
  await assert.rejects(rpc('groups.save', { ...scope, name: 'Interactive', ids: [terminal.id] }), /this project/);
  await rpc('groups.remove', { ...scope, id: group.id });
  // Exercise the public group path against real PTYs, not only the internal batch API.
  const db = await tool('eucaly_create_command', { ...scope, name: 'Database', command: commandText });
  await tool('eucaly_trust_command', { id: db.id, hash: db.hash });
  const current = await tool('eucaly_get_launch', scope);
  assert.deepEqual(current.profileKeys.test, ['SAMPLE_VARIABLE']);
  assert(!JSON.stringify(current).includes('test-only-value'));
  const service = await tool('eucaly_update_service', {
    ...scope, expectedRevision: current.revision, commandId: command.id, patch: { dependencies: [db.id] }
  });
  assert.deepEqual(service.order, [db.id, command.id]);
  const pair = await tool('eucaly_save_group', { ...scope, name: 'Pair', ids: [command.id, db.id] });
  const control = action => tool('eucaly_control_group', { ...scope, groupId: pair.id, action });
  const started = await control('start');
  assert.deepEqual(started.results.map(r => r.id), [db.id, command.id]);
  assert(started.results.every(r => r.result === 'ok'), JSON.stringify(started));
  const firstPid = (await tool('eucaly_run_history', { ...scope, commandId: db.id })).runs[0].pid;
  await until(async () => (await tool('eucaly_search_logs', { ...scope, commandId: db.id, query: 'TAURI_PTY_OK' })).matched > 0, 'group output');
  const restarted = await control('restart');
  assert(restarted.results.every(r => r.result === 'ok'), JSON.stringify(restarted));
  const latestRuns = await tool('eucaly_run_history', { ...scope, commandId: db.id });
  assert.notEqual(latestRuns.runs[0].pid, firstPid);
  const stopped = await control('stop');
  assert.deepEqual(stopped.results.map(r => r.id), [command.id, db.id]);
  assert(stopped.results.every(r => r.result === 'ok'), JSON.stringify(stopped));
  assert.equal((await rpc('state')).runtimes.find(r => r.id === terminal.id).status, 'running');
  await tool('eucaly_delete_group', { ...scope, id: pair.id });
  console.log('PASS: MCP group start/restart, reverse stop order, profile redaction, live log and history.');
  const terminalPid = (await rpc('state')).runtimes.find(r => r.id === terminal.id).pid;
  const saved = JSON.parse(await fs.readFile(path.join(home, 'state.json'), 'utf8')); assert.deepEqual(saved.processes.find(p => p.id === command.id).tags, ['アプリA', '開発環境']);
  // Closing the host's pipe must stop the owned shell even when the host crashes.
  child.stdin.end(); assert.equal(await exited, 0);
  assert.throws(() => process.kill(terminalPid, 0), { code: 'ESRCH' });
  await assert.rejects(fs.access(path.join(home, 'connection.json')));
  await assert.rejects(fs.access(path.join(home, 'tauri-engine.lock')));
  console.log('PASS: bundled Node/PTY, private stdio, 39 MCP tools, language sync, tags/settings, trust, live output/resize/snapshot/input, groups, logs, history, PID preservation, single-home guard, batch terminal exclusion, host EOF cleanup.');
} finally {
  await mcp.close(); if (child.exitCode === null) { child.stdin.end(); await exited; }
  lines.close(); for (const item of pending.values()) clearTimeout(item.timer);
  await fs.rm(home, { recursive: true, force: true });
}
