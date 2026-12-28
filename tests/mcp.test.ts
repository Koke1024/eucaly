import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { connect } from './mcp-client';
import { fixture, addCommand } from './helpers';
import { mergeLayout } from '../src/renderer/managed-ui';
import type { TabLayout } from '../src/shared/managed-ui';
import type { AppEvent } from '../src/shared/types';
import http from 'node:http';
import { once } from 'node:events';
import { startApi } from '../src/main/api';
import { DesktopClient } from '../src/shared/desktop-client';
import { VERSION } from '../src/shared/types';

test('real MCP stdio handshake, typed tools, partial settings, validation and UI event propagation', async () => {
  const f = await fixture();
  const api = await startApi(f.manager);
  const mcp = await connect(f.manager.store.directory);
  try {
    assert.equal(mcp.client.getServerVersion()?.version, VERSION);
    const { tools } = await mcp.client.listTools();
    assert(tools.some((t) => t.name === 'eucaly_update_settings'));
    assert.equal(tools.find((t) => t.name === 'eucaly_get_settings')?.annotations?.readOnlyHint, true);
    assert.equal(tools.find((t) => t.name === 'eucaly_update_settings')?.inputSchema.additionalProperties, false);
    const before = structuredClone(f.manager.store.state.settings);
    let changes = 0;
    f.manager.on('event', (event) => {
      if (event.type === 'state') changes++;
    });
    const updated = await mcp.tool('eucaly_update_settings', {
      patch: { fontSize: 17, notifications: 'All', shortcuts: { palette: 'Mod+Shift+k' } }
    });
    assert(!updated.error, updated.text);
    assert.equal(updated.data?.fontSize, 17);
    assert.equal(updated.data?.shortcuts.focus, before.shortcuts.focus);
    assert.equal(f.manager.store.state.settings.maxConcurrent, before.maxConcurrent);
    assert.equal(changes, 1);
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(f.manager.store.directory, 'state.json'), 'utf8')).settings.fontSize,
      17
    );
    const invalid = await mcp.tool('eucaly_update_settings', { patch: { maxConcurrent: 0 } });
    assert(invalid.error);
    assert.equal(f.manager.store.state.settings.maxConcurrent, before.maxConcurrent);
    assert((await mcp.tool('eucaly_update_settings', { patch: { misspelled: true } })).error);
    assert((await mcp.tool('eucaly_update_settings', { patch: {} })).error);
    assert.equal(mcp.stderr(), '');
  } finally {
    await mcp.client.close();
    await api.close();
    await f.cleanup();
  }
});

test('MCP creates, replaces, clears and filters tags using exact all/any semantics', async () => {
  const f = await fixture();
  const api = await startApi(f.manager);
  const mcp = await connect(f.manager.store.directory);
  try {
    const created = [];
    for (const [name, tags] of [
      ['A prod', ['アプリA', '本番環境']],
      ['A dev', ['アプリA', '開発環境']],
      ['B prod', ['アプリB', '本番環境']],
      ['No tags', []]
    ] as const) {
      const result = await mcp.tool('eucaly_create_command', {
        projectId: f.project.id,
        name,
        command: 'echo test',
        tags
      });
      assert(!result.error, result.text);
      created.push(result.data!);
    }
    const list = async (args: Record<string, unknown> = {}) => {
      const result = await mcp.tool('eucaly_list_commands', args);
      assert(!result.error, result.text);
      return result.data!.commands.map((command: { name: string }) => command.name);
    };
    assert.deepEqual(await list({ tags: ['アプリA', '本番環境'] }), ['A prod']);
    assert.deepEqual(await list({ tags: ['アプリA', '本番環境'], tagMatch: 'any' }), ['A prod', 'A dev', 'B prod']);
    assert.equal((await list({ tags: [] })).length, 4);
    assert.deepEqual(await list({ tags: ['アプリa'] }), []);
    assert.deepEqual(await list({ tags: ['missing'], tagMatch: 'any' }), []);
    const edited = await mcp.tool('eucaly_update_command', {
      id: created[0].id,
      expectedRevision: created[0].revision,
      patch: { tags: [' QA / A,B ', 'QA / A,B'] }
    });
    assert(!edited.error, edited.text);
    assert.deepEqual(edited.data!.tags, ['QA / A,B']);
    assert.equal(edited.data!.trusted, false);
    assert.equal(edited.data!.hash, created[0].hash);
    const cleared = await mcp.tool('eucaly_update_command', {
      id: created[0].id,
      expectedRevision: edited.data!.revision,
      patch: { tags: [] }
    });
    assert(!cleared.error, cleared.text);
    assert.deepEqual(cleared.data!.tags, []);
    assert((await mcp.tool('eucaly_list_commands', { tagMatch: 'typo' })).error);
    assert(
      (
        await mcp.tool('eucaly_update_command', {
          id: created[0].id,
          expectedRevision: cleared.data!.revision,
          patch: { tags: [''] }
        })
      ).error
    );
  } finally {
    await mcp.client.close();
    await api.close();
    await f.cleanup();
  }
});

test('MCP YAML updates detect unsynchronized external edits and preserve comments', async () => {
  const f = await fixture('# keep comment\nprocesses:\n  Dev:\n    command: echo original\n    auto_start: false\n');
  const api = await startApi(f.manager);
  const mcp = await connect(f.manager.store.directory);
  try {
    const p = f.manager.store.state.processes[0];
    const original = await mcp.tool('eucaly_get_command', { id: p.id });
    fs.writeFileSync(
      path.join(f.root, 'eucaly.yml'),
      '# keep comment\nprocesses:\n  Dev:\n    command: echo external\n    auto_start: false\n'
    );
    const rejected = await mcp.tool('eucaly_update_command', {
      id: p.id,
      expectedRevision: original.data!.revision,
      patch: { name: 'Renamed' }
    });
    assert(rejected.error);
    assert.match(rejected.text, /changed since/);
    const fresh = await mcp.tool('eucaly_get_command', { id: p.id });
    const saved = await mcp.tool('eucaly_update_command', {
      id: p.id,
      expectedRevision: fresh.data!.revision,
      patch: { auto_restart: true }
    });
    assert(!saved.error, saved.text);
    const yaml = fs.readFileSync(path.join(f.root, 'eucaly.yml'), 'utf8');
    assert(yaml.includes('# keep comment'));
    assert(yaml.includes('echo external'));
    assert(yaml.includes('auto_restart: true'));
    assert.equal(f.manager.view().trusted[p.id], false);
  } finally {
    await mcp.client.close();
    await api.close();
    await f.cleanup();
  }
});

test('read-only MCP exposes no mutations and cannot call hidden tools', async () => {
  const f = await fixture();
  const api = await startApi(f.manager);
  const mcp = await connect(f.manager.store.directory, true);
  try {
    const { tools } = await mcp.client.listTools();
    assert.equal(tools.length, 16);
    assert(tools.every((t) => t.annotations?.readOnlyHint));
    const before = f.manager.store.state.settings.fontSize;
    assert((await mcp.tool('eucaly_update_settings', { patch: { fontSize: 20 } })).error);
    for (const name of [
      'eucaly_update_profile',
      'eucaly_update_service',
      'eucaly_control_group',
      'eucaly_restore_backup',
      'eucaly_update_layout',
      'eucaly_update_desktop'
    ]) {
      const denied = await mcp.tool(name);
      assert(denied.error);
      assert.match(denied.text, /disabled/);
    }
    assert(tools.some((t) => t.name === 'eucaly_search_logs'));
    assert(tools.some((t) => t.name === 'eucaly_get_layout'));
    assert.equal(f.manager.store.state.settings.fontSize, before);
  } finally {
    await mcp.client.close();
    await api.close();
    await f.cleanup();
  }
});

test('MCP remains discoverable offline and reconnects after desktop credential rotation', async () => {
  const f = await fixture();
  const mcp = await connect(f.manager.store.directory);
  let api: Awaited<ReturnType<typeof startApi>> | undefined;
  try {
    assert((await mcp.client.listTools()).tools.length > 0);
    const offline = await mcp.tool('eucaly_get_settings');
    assert(offline.error);
    assert.match(offline.text, /not running/);
    api = await startApi(f.manager);
    assert(!(await mcp.tool('eucaly_get_settings')).error);
    await api.close();
    api = await startApi(f.manager);
    assert(!(await mcp.tool('eucaly_update_settings', { patch: { bell: true } })).error);
    assert.equal(f.manager.store.state.settings.bell, true);
  } finally {
    await mcp.client.close();
    await api?.close();
    await f.cleanup();
  }
});

test('MCP prints usable JSON/TOML config without credentials, and rejects invalid discovery', async () => {
  const f = await fixture();
  const api = await startApi(f.manager);
  try {
    const env = { ...process.env, EUCALY_HOME: f.manager.store.directory };
    const exec = promisify(execFile);
    const { stdout } = await exec(process.execPath, ['bin/eucaly-mcp.cjs', '--config', 'json'], { env });
    const config = JSON.parse(stdout).mcpServers.eucaly;
    assert(path.isAbsolute(config.command));
    assert(fs.existsSync(config.args[0]));
    assert.equal(config.env.EUCALY_HOME, f.manager.store.directory);
    const token = JSON.parse(fs.readFileSync(path.join(f.manager.store.directory, 'connection.json'), 'utf8')).token;
    assert(!stdout.includes(token));
    const toml = await exec(process.execPath, ['bin/eucaly-mcp.cjs', '--config', 'codex', '--read-only'], { env });
    assert(toml.stdout.includes('[mcp_servers.eucaly]'));
    assert(toml.stdout.includes('--read-only'));
    const standalone = path.join(f.manager.store.directory, 'eucaly-mcp.cjs');
    fs.copyFileSync('dist/mcp/index.cjs', standalone);
    const portable = await exec(process.execPath, [standalone, '--config', 'json'], { env, cwd: os.tmpdir() });
    assert.equal(JSON.parse(portable.stdout).mcpServers.eucaly.args[0], fs.realpathSync(standalone));
    fs.writeFileSync(
      path.join(f.manager.store.directory, 'connection.json'),
      JSON.stringify({ port: '80/remote', token, apiVersion: 1, pid: 1 })
    );
    await assert.rejects(new DesktopClient(f.manager.store.directory).call('doctor'), /Invalid Eucaly connection/);
  } finally {
    await api.close();
    await f.cleanup();
  }
});

async function managedFixture() {
  const f = await fixture();
  const api = await startApi(f.manager);
  const mcp = await connect(f.manager.store.directory);
  const tool = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await mcp.tool('eucaly_' + name, args);
    assert(!result.error, result.text);
    return result.data!;
  };
  const rejects = async (name: string, args: Record<string, unknown>, pattern?: RegExp) => {
    const result = await mcp.tool('eucaly_' + name, args);
    assert(result.error, result.text);
    if (pattern) assert.match(result.text, pattern);
  };
  const close = async () => {
    await mcp.client.close();
    await api.close();
    await f.cleanup();
  };
  return { f, m: f.manager, mcp, projectId: f.project.id, tool, rejects, close };
}

test('MCP diagnoses port conflicts, filters bounded logs and returns history and resource samples', async () => {
  const { f, m, mcp, projectId, tool, rejects, close } = await managedFixture();
  const listener = http.createServer();
  try {
    assert.equal((await mcp.client.listTools()).tools.length, 39);
    listener.listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const port = (listener.address() as { port: number }).port;
    const p = await addCommand(f, 'echo test --port ' + port);
    const logs = m.projectLogs(projectId);
    logs.append(p.id, 'WARN abc\nERROR abc\nERROR ABC skip\nERROR 日本語\n');
    m.history.start(p, 'start', 123);
    m.resources.set(projectId, [{ time: 456, cpu: 22, memory: 123 }]);
    const diag = await tool('diagnose_command', { id: p.id });
    assert.equal(diag.check.busy, true);
    assert.equal(diag.check.port, port);
    assert.match(diag.hint, /port/);
    assert.equal((await tool('check_port', { port })).busy, true);
    await rejects('check_port', { port: 0 });
    const result = await tool('search_logs', {
      projectId,
      level: 'error',
      query: '^ERROR (abc|日本語)',
      regex: true,
      exclude: 'skip'
    });
    assert.deepEqual(
      result.lines.map((l: any) => l.text),
      ['ERROR abc', 'ERROR 日本語']
    );
    assert.equal((await tool('search_logs', { projectId, after: result.cursor })).lines.length, 0);
    assert.equal((await tool('search_logs', { projectId, query: 'ABC', caseSensitive: true })).matched, 1);
    assert.equal((await tool('search_logs', { projectId, limit: 1 })).truncated, true);
    await rejects('search_logs', { projectId, query: '[', regex: true }, /Invalid regular/);
    logs.append(p.id, 'a'.repeat(1000) + '!\n');
    await rejects('search_logs', { projectId, query: '^(a+)+$', regex: true }, /timed out/);
    assert.equal((await tool('get_resources', { projectId })).projects[0].samples[0].cpu, 22);
    assert.equal((await tool('run_history', { projectId, commandId: p.id })).runs[0].startedAt, 123);
  } finally {
    listener.close();
    await close();
  }
});

test('MCP group execution respects trust, dependencies and production. Profile changes preserve unseen keys', async () => {
  const { f, m, projectId, tool, rejects, close } = await managedFixture();
  try {
    m.updateSettings({ language: 'en' });
    const web = await addCommand(f, 'echo web'),
      db = await addCommand(f, 'echo db');
    const group = await tool('save_group', { projectId, name: 'dev', ids: [web.id, db.id] });
    await tool('save_group', { projectId, id: group.id, name: 'new', ids: group.ids });
    const { revision, groups } = await tool('get_launch', { projectId });
    assert.equal(groups[0].name, 'new');
    const config = await tool('update_service', {
      projectId,
      commandId: web.id,
      expectedRevision: revision,
      patch: { dependencies: [db.id], check: 'http', port: 4321, path: '/ready' }
    });
    assert.deepEqual(config.order, [db.id, web.id]);
    await rejects(
      'update_service',
      { projectId, commandId: db.id, expectedRevision: config.revision, patch: { dependencies: [web.id] } },
      /Circular/
    );
    await rejects(
      'update_service',
      { projectId, commandId: web.id, expectedRevision: config.revision, patch: { port: null } },
      /port/
    );
    await rejects('switch_environment', { projectId, expectedRevision: revision, environment: 'test' }, /changed/);
    const updated = await tool('update_profile', {
      projectId,
      expectedRevision: config.revision,
      profile: 'test',
      patch: { FLAG: 'hidden-value', MODE: 'test' }
    });
    assert(!JSON.stringify(updated).includes('hidden-value'));
    const next = await tool('update_profile', {
      projectId,
      expectedRevision: updated.revision,
      profile: 'test',
      patch: { MODE: null }
    });
    assert.deepEqual(next.profileKeys.test, ['FLAG']);
    assert.deepEqual(m.launch(projectId).profiles.test, { FLAG: 'hidden-value' });
    const prod = await tool('switch_environment', {
      projectId,
      expectedRevision: next.revision,
      environment: 'production'
    });
    const action = { projectId, groupId: group.id, action: 'start' };
    await rejects('control_group', action, /production/);
    await rejects('control_group', { ...action, confirmed: true });
    assert.equal(m.runtime(db.id).pid, undefined);
    await rejects(
      'switch_environment',
      { projectId, expectedRevision: prod.revision, environment: 'test' },
      /production/
    );
    m.launchSettings.selectEnvironment({ projectId, expectedRevision: prod.revision, environment: 'test' }, true);
    m.definition(db.id).approvedHash = undefined;
    const batch = await tool('control_group', action);
    assert.equal(batch.results[0].id, db.id);
    assert.match(batch.results[0].result, /untrusted/);
    assert.match(batch.results[1].result, /Dependency/);
    await tool('delete_group', { projectId, id: group.id });
    await rejects('control_group', action);
    assert.equal(m.store.state.processes.length, 2);
  } finally {
    await close();
  }
});

test('MCP templates omit credentials and manual backup restores only preferences after explicit confirmation', async () => {
  const { f, m, projectId, tool, rejects, close } = await managedFixture();
  try {
    const p = await addCommand(f, 'echo demo', { auto_start: true, env: { SECRET: 'never-reveal' } });
    m.store.state.secrets = { [p.id]: { TOKEN: 'credential-reference' } };
    const template = await tool('create_template', { projectId, name: 'Shared' });
    const backup = await tool('create_backup');
    const { commandIds } = await tool('apply_template', { projectId, id: template.id });
    const copy = m.getCommand(commandIds[0]);
    assert(!copy.trusted && !copy.auto_start);
    assert.deepEqual(copy.env, {});
    await tool('delete_template', { id: template.id });
    await rejects('restore_backup', { id: backup.id });
    assert.equal((await tool('list_library')).templates.length, 0);
    await tool('restore_backup', { id: backup.id, confirm: true });
    const library = await tool('list_library');
    assert.equal(library.templates[0].id, template.id);
    assert.equal(m.store.state.processes.length, 2);
    assert(!JSON.stringify([library, m.library.snapshot()]).match(/never-reveal|credential-reference/));
  } finally {
    await close();
  }
});

test('MCP layout, workspace boundaries, desktop confirmation and private reply route', async () => {
  const { f, m, projectId, tool, rejects, close } = await managedFixture();
  const workspaceId = f.project.workspaceId;
  let stored: TabLayout = { open: [], pinned: [], closed: [], ratio: 50, selected: null };
  let desktopWrites = 0;
  m.on('event', (e: AppEvent) => {
    if (e.type !== 'uiRequest') return;
    const { request, requestId } = e;
    try {
      if (request.target === 'layout') {
        stored = mergeLayout(stored, request);
        m.ui.reply({ requestId, result: stored });
      } else {
        if (request.patch) desktopWrites++;
        m.ui.reply({
          requestId,
          result: {
            login: false,
            showShortcut: request.patch?.showShortcut ?? '',
            paletteShortcut: '',
            failed: false
          }
        });
      }
    } catch (error) {
      m.ui.reply({ requestId, result: null, error: String(error) });
    }
  });
  try {
    const a = await addCommand(f, 'echo A'),
      b = await addCommand(f, 'echo B');
    await tool('update_project', { id: projectId, pinned: true });
    assert.equal(m.project(projectId).pinned, true);
    const update = (patch: object) => tool('update_layout', { workspaceId, patch });
    const first = await update({ split: { ids: [a.id, b.id], direction: 'right' }, pinned: [b.id], ratio: 65 });
    assert.deepEqual(first.open, [b.id, a.id]);
    assert.equal(first.selected, a.id);
    assert.equal((await tool('get_layout', { workspaceId })).ratio, 65);
    await rejects('update_layout', { workspaceId, patch: { open: [projectId] } });
    await rejects('update_layout', { workspaceId, patch: { split: { ids: [a.id, a.id], direction: 'down' } } });
    await rejects('update_layout', { workspaceId, patch: { ratio: 100 } });
    assert.equal((await update({ open: [b.id] })).split, undefined);
    assert.equal((await update({ reopen: true })).selected, a.id);
    await rejects('update_desktop', { login: true });
    await rejects('update_desktop', { confirm: true, method: 'file.open' });
    assert.equal(desktopWrites, 0);
    assert.equal((await tool('get_desktop')).login, false);
    assert.equal((await tool('update_desktop', { confirm: true, showShortcut: 'Alt+Q' })).showShortcut, 'Alt+Q');
    assert.equal(desktopWrites, 1);
    const client = new DesktopClient(m.store.directory);
    await assert.rejects(client.call('ui.reply', {}), /Unsupported/);
    await assert.rejects(client.call('production.confirm', {}), /Unsupported/);
  } finally {
    await close();
  }
});
