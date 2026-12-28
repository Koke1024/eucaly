import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const { version } = JSON.parse(await fs.readFile('package.json', 'utf8'));
const folder = path.resolve('release/tauri', version, 'Eucaly-win32-x64');
const home = await fs.mkdtemp(path.join(os.tmpdir(), 'eucaly-mcp-windows-'));
const root = path.join(home, 'project');
await fs.mkdir(root);
const env = { ...process.env, EUCALY_HOME: home, WEBVIEW2_USER_DATA_FOLDER: path.join(home, 'webview') };
delete env.EUCALY_MCP_READ_ONLY;
const mcp = new Client({ name: 'eucaly-windows-test', version });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tool = async (name, args = {}) => {
  const result = await mcp.callTool({ name: 'eucaly_' + name, arguments: args });
  assert(!result.isError, JSON.stringify(result.content));
  return result.structuredContent;
};

let app;
async function open() {
  app = spawn(path.join(folder, 'Eucaly.exe'), [], { env, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    assert.equal(app.exitCode, null);
    if (await fs.stat(path.join(home, 'connection.json')).catch(() => null)) {
      assert.equal((await tool('doctor')).appVersion, version);
      return;
    }
    await pause(120);
  }
  throw new Error('Application startup timed out.');
}
async function close() {
  // This test app contains only untrusted commands and an isolated WebView profile.
  if (app?.exitCode === null) app.kill();
  for (let i = 0; i < 100; i++) {
    if (!(await fs.stat(path.join(home, 'connection.json')).catch(() => null))) return;
    await pause(100);
  }
  throw new Error('Test engine did not exit.');
}
try {
  await mcp.connect(
    new StdioClientTransport({
      command: path.join(folder, 'eucaly-node.exe'),
      args: [path.join(folder, 'engine/eucaly-mcp.cjs')],
      env
    })
  );
  assert.equal(mcp.getServerVersion().version, version);
  assert.equal((await mcp.listTools()).tools.length, 39);
  await open();
  const {
    workspaces: [{ id: workspaceId }]
  } = await tool('list_workspaces');
  const { id: projectId } = await tool('create_project', { workspaceId, root });
  const create = (name) => tool('create_command', { projectId, name, command: 'echo test' });
  const a = await create('API'),
    b = await create('DB');
  const { revision } = await tool('get_launch', { projectId });
  const config = await tool('update_service', {
    projectId,
    commandId: a.id,
    expectedRevision: revision,
    patch: { dependencies: [b.id] }
  });
  assert.deepEqual(config.order, [b.id, a.id]);
  await tool('switch_environment', { projectId, expectedRevision: config.revision, environment: 'test' });
  assert.equal((await tool('diagnose_command', { id: a.id })).dependencies.length, 2);
  assert.equal((await tool('search_logs', { projectId, regex: true, query: 'WARN' })).matched, 0);
  assert.ok((await tool('create_backup')).id);
  await pause(2000);
  const desktop = await tool('get_desktop');
  assert.equal(typeof desktop.login, 'boolean');
  // Re-submit the current value. Never toggle startup or take a user's shortcut.
  assert.deepEqual(await tool('update_desktop', { confirm: true, login: desktop.login }), desktop);
  const patch = {
    open: [a.id, b.id],
    pinned: [b.id],
    selected: a.id,
    split: { ids: [a.id, b.id], direction: 'down' },
    ratio: 62
  };
  const next = await tool('update_layout', { workspaceId, patch });
  assert.deepEqual(next.open, [b.id, a.id]);
  await pause(500);
  assert.deepEqual((await tool('get_layout', { workspaceId })).split, patch.split);
  await close();
  await pause(1500);
  await open();
  await pause(2000);
  const layout = await tool('get_layout', { workspaceId });
  assert.equal(layout.ratio, 62);
  assert.deepEqual(layout.split, patch.split);
  assert.equal(layout.selected, a.id);
  assert.deepEqual(layout.pinned, [b.id]);
  console.log(
    'PASS: isolated Windows release, MCP server and desktop, launch, diagnostics, search, backup, desktop round trip and layout persistence.'
  );
} finally {
  await mcp.close();
  await close();
  await fs.rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
