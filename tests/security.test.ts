import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, temporary } from './helpers';
import { startApi } from '../src/main/api';
import { readConfig, watchPattern } from '../src/main/config';
import { DesktopClient } from '../src/shared/desktop-client';
import { connect } from './mcp-client';

test('project profiles reject unsafe execution-control variables while allowing ordinary keys and deletion', async () => {
  const f = await fixture();
  const api = await startApi(f.manager);
  const mcp = await connect(f.manager.store.directory);
  try {
    const projectId = f.project.id;
    let info = (await mcp.tool('eucaly_get_launch', { projectId })).data!;
    for (const key of ['NODE_OPTIONS', 'node_options', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES', 'PATH', 'BASH_ENV', 'COMSPEC']) {
      const denied = await mcp.tool('eucaly_update_profile', {
        projectId,
        expectedRevision: info.revision,
        profile: 'development',
        patch: { [key]: 'malicious' }
      });
      assert.equal(denied.error, true, `expected ${key} to be rejected`);
      assert.match(denied.text, /Unsafe execution variable/);
    }
    assert.throws(
      () => f.manager.saveLaunch({ projectId, environment: 'development', profiles: { development: { NODE_OPTIONS: '--inspect' } }, services: {} }),
      /Unsafe execution variable/
    );
    const ok = await mcp.tool('eucaly_update_profile', {
      projectId,
      expectedRevision: info.revision,
      profile: 'development',
      patch: { PORT: '4000', LOG_LEVEL: 'debug' }
    });
    assert.equal(ok.error, false, ok.text);
    // Pre-existing legacy unsafe keys can still be removed with null.
    (f.manager.store.state.profiles ??= {})[projectId] = { development: { PORT: '4000', NODE_OPTIONS: '--legacy' } };
    info = (await mcp.tool('eucaly_get_launch', { projectId })).data!;
    const cleaned = await mcp.tool('eucaly_update_profile', {
      projectId,
      expectedRevision: info.revision,
      profile: 'development',
      patch: { NODE_OPTIONS: null }
    });
    assert.equal(cleaned.error, false, cleaned.text);
    assert.deepEqual(f.manager.launch(projectId).profiles.development, { PORT: '4000' });
  } finally {
    await mcp.client.close();
    await api.close();
    await f.cleanup();
  }
});

test('MCP settings update rejects external editor and terminal fields while allowing UI settings', async () => {
  const f = await fixture();
  const api = await startApi(f.manager);
  const mcp = await connect(f.manager.store.directory);
  try {
    for (const patch of [
      { editor: 'cmd.exe' },
      { editorArgs: ['/c', 'calc'] },
      { externalTerminal: '/bin/sh' },
      { externalTerminalArgs: ['-c', 'id'] }
    ]) {
      const denied = await mcp.tool('eucaly_update_settings', { patch });
      assert.equal(denied.error, true);
    }
    assert.equal(f.manager.store.state.settings.editor, '');
    assert.equal(f.manager.store.state.settings.externalTerminal, '');
    const ok = await mcp.tool('eucaly_update_settings', { patch: { fontSize: 15 } });
    assert.equal(ok.error, false, ok.text);
    assert.equal(f.manager.store.state.settings.fontSize, 15);
  } finally {
    await mcp.client.close();
    await api.close();
    await f.cleanup();
  }
});

test('loopback API enforces server-side read-only token scope', async () => {
  const f = await fixture();
  const api = await startApi(f.manager);
  try {
    const roClient = new DesktopClient(f.manager.store.directory, { readOnly: true });
    const doctor = await roClient.call<{ connected: boolean }>('doctor');
    assert.equal(doctor.connected, true);
    await assert.rejects(roClient.call('settings.update', { fontSize: 20 }), /authentication|Read-only|Forbidden/);
    await assert.rejects(roClient.call('terminals.add', { projectId: f.project.id }), /authentication|Read-only|Forbidden/);
    await assert.rejects(
      roClient.call('processes.save', { projectId: f.project.id, name: 'x', command: 'echo x' }),
      /authentication|Read-only|Forbidden/
    );
  } finally {
    await api.close();
    await f.cleanup();
  }
});

test('watchPattern handles pathological globs in linear time and readConfig rejects external symlinks', () => {
  const root = temporary();
  const outside = temporary();
  try {
    fs.mkdirSync(path.join(root, 'src'));
    const pathological = 'src/' + 'a*'.repeat(25) + 'b';
    const matcher = watchPattern(root, pathological)!;
    assert.ok(matcher);
    const start = Date.now();
    assert.equal(matcher.regex.test('src/' + 'a'.repeat(60) + 'c'), false);
    assert.ok(Date.now() - start < 200, 'glob matching should finish in linear time');
    assert.equal(watchPattern(root, 'src/?.ts')!.regex.test('src/a.ts'), true);
    assert.equal(watchPattern(root, 'src/?.ts')!.regex.test('src/ab.ts'), false);
    assert.equal(watchPattern(root, 'src/**/*.ts')!.regex.test('src/deep/nested/a.ts'), true);
    assert.equal(watchPattern(root, 'src/' + 'a'.repeat(600)), null);

    const secret = path.join(outside, 'secret.txt');
    fs.writeFileSync(secret, 'not: [valid: yaml');
    fs.symlinkSync(secret, path.join(root, 'eucaly.yml'));
    assert.throws(() => readConfig(root), /inside the project/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});
