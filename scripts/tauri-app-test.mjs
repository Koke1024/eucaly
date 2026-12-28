import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
const { version } = JSON.parse(await fs.readFile('package.json', 'utf8'));
// macOS Tauri rejects executable paths containing symlinks (including /var).
const bundle = await fs.realpath(process.argv[2] || 'src-tauri/target/release/bundle/macos/Eucaly.app');
const appPath = path.join(bundle, 'Contents/MacOS/eucaly-tauri');
const node = path.join(bundle, 'Contents/MacOS/eucaly-node');
const engine = path.join(bundle, 'Contents/Resources/engine');
const home = await fs.mkdtemp(path.join(os.tmpdir(), 'eucaly-tauri-app-'));
const root = path.join(home, 'Tagged playground'); await fs.mkdir(root);
if (process.env.EUCALY_PROJECT_DRAG_TEST === '1') {
  for (const name of ['Reorder Beta', 'Reorder Gamma']) await fs.mkdir(path.join(root, name));
}
const report = path.resolve('artifacts/tauri-native-report.json');
await fs.mkdir('artifacts', { recursive: true });
if (process.env.EUCALY_NATIVE_UI_TEST === '1') await fs.rm(report, { force: true });
const env = { ...process.env, EUCALY_HOME: home, SHELL: '/bin/sh', ...(process.env.EUCALY_NATIVE_UI_TEST === '1' ? { EUCALY_SMOKE_REPORT: report } : {}) }; delete env.ELECTRON_RUN_AS_NODE;
const app = spawn(appPath, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let stderr = ''; app.stderr.on('data', data => { stderr += data; });
const closed = new Promise(resolve => app.once('exit', resolve));
const until = async (check, label, timeout = 15000) => { const end = Date.now() + timeout; while (Date.now() < end) { if (app.exitCode !== null) throw new Error(`App exited: ${stderr}`); if (await check()) return; await new Promise(resolve => setTimeout(resolve, 60)); } throw new Error(`Timeout: ${label}. ${stderr}`); };
const client = new Client({ name: 'tauri-native-smoke', version: '1.0.0' });
const call = async (name, args = {}) => { const response = await client.callTool({ name, arguments: args }); assert(!response.isError, JSON.stringify(response.content)); return response.structuredContent; };
try {
  await until(async () => { try { return (await fs.stat(path.join(home, 'connection.json'))).isFile(); } catch { return false; } }, 'native app startup');
  await client.connect(new StdioClientTransport({ command: node, args: [path.join(engine, 'eucaly-mcp.cjs')], env, cwd: os.tmpdir() }));
  assert.equal((await call('eucaly_doctor')).appVersion, version);
  const workspace = (await call('eucaly_list_workspaces')).workspaces[0];
  const project = await call('eucaly_create_project', { root, workspaceId: workspace.id, name: 'Tauri playground' });
  const command = await call('eucaly_create_command', { projectId: project.id, name: 'Application A', command: 'printf "\\033[32mTauri native terminal ready\\033[0m\\n"; sleep 600', tags: ['アプリA', '本番環境'] });
  await call('eucaly_create_command', { projectId: project.id, name: 'Development', command: 'echo development', tags: ['アプリA', '開発環境'] });
  await call('eucaly_trust_command', { id: command.id, hash: command.hash });
  await call('eucaly_control_command', { id: command.id, action: 'start' });
  await until(async () => (await call('eucaly_read_output', { id: command.id })).output.includes('Tauri native terminal ready'), 'bundled PTY');
  const pid = (await call('eucaly_list_commands')).commands.find(p => p.id === command.id).runtime.pid;
  await fs.mkdir('artifacts', { recursive: true });
  await fs.writeFile('artifacts/tauri-test-session.json', JSON.stringify({ appPid: app.pid, home, root, projectId: project.id, commandId: command.id, commandPid: pid }, null, 2));
  console.log(`READY: native Tauri app ${app.pid}; independent home ${home}. Complete UI checks, then quit the app normally.`);
  if (process.env.EUCALY_NATIVE_UI_TEST !== '1' && process.env.EUCALY_INTERACTIVE_TEST !== '1') {
    const latest = await call('eucaly_get_command', { id: command.id });
    await call('eucaly_update_command', { id: command.id, expectedRevision: latest.revision, patch: { tags: ['アプリA', '本番環境', 'Tauri'] } });
    assert.equal((await call('eucaly_list_commands', { tags: ['Tauri'] })).commands[0].runtime.pid, pid);
    app.kill('SIGTERM');
  }
  const exitCode = await Promise.race([closed, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('Native app smoke test timed out.')), process.env.EUCALY_INTERACTIVE_TEST === '1' ? 600000 : 90000); timer.unref(); })]);
  if (process.env.EUCALY_NATIVE_UI_TEST === '1') {
    const result = JSON.parse(await fs.readFile(report, 'utf8'));
    assert(result.ok, `${result.error || 'Native UI check failed'}; details: ${report}`); assert.equal(result.windowCount, 2);
    if (result.projectOrder) assert.deepEqual(JSON.parse(await fs.readFile(path.join(home, 'state.json'), 'utf8')).projects.map(p => p.id), result.projectOrder);
    if (result.terminalPid) assert.throws(() => process.kill(result.terminalPid, 0), { code: 'ESRCH' });
    console.log(`PASS: native ${process.env.EUCALY_PROJECT_DRAG_TEST ? 'project drag' : process.env.EUCALY_TRAY_TEST_ONLY ? 'tray lifecycle' : 'WebView'}: ${result.checks.length} checks. ${result.userAgent}`);
  }
  assert.equal(exitCode, 0);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  await assert.rejects(fs.access(path.join(home, 'connection.json')));
  assert(JSON.parse(await fs.readFile(path.join(home, 'state.json'), 'utf8')).processes.some(p => p.id === command.id));
  assert(!/panic|uncaught|fatal error/i.test(stderr), stderr);
  console.log('PASS: actual Tauri .app, bundled Node/native PTY, MCP, settings persistence, graceful exit cleans owned commands and API.');
} finally {
  await client.close(); if (app.exitCode === null) { app.kill('SIGTERM'); await closed; }
  await fs.writeFile('artifacts/tauri-app-stderr.log', stderr);
  await fs.rm(home, { recursive: true, force: true });
}
