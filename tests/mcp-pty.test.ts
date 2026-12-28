import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, waitFor } from './helpers';
import { connect } from './mcp-client';
import { startApi } from '../src/main/api';

test('MCP command patch preserves fields, rejects stale revisions and keeps execution approval explicit', async () => {
  const f = await fixture();
  const api = await startApi(f.manager);
  const mcp = await connect(f.manager.store.directory);
  try {
    const created = await mcp.tool('eucaly_create_command', {
      projectId: f.project.id,
      name: 'Worker',
      command: 'printf MCP_OK',
      env: { TOKEN: 'private-value', MODE: 'development' },
      auto_restart: true
    });
    assert(!created.error, created.text);
    assert.equal(created.data?.trusted, false);
    assert.equal(created.data?.auto_start, false);
    assert(!created.text.includes('private-value'));
    assert.deepEqual(created.data?.envKeys, ['TOKEN', 'MODE']);
    const id = created.data!.id;
    assert.equal(f.manager.runtime(id).status, 'stopped');
    assert((await mcp.tool('eucaly_control_command', { id, action: 'start' })).error);
    const trusted = await mcp.tool('eucaly_trust_command', { id, hash: created.data!.hash });
    assert(!trusted.error, trusted.text);
    assert.equal(trusted.data?.trusted, true);
    const renamed = await mcp.tool('eucaly_update_command', {
      id,
      expectedRevision: trusted.data!.revision,
      patch: { name: 'Background Worker', favorite: true }
    });
    assert(!renamed.error, renamed.text);
    assert.equal(renamed.data?.auto_restart, true);
    assert.equal(renamed.data?.trusted, true);
    assert.equal(f.manager.definition(id).env.TOKEN, 'private-value');
    const stale = await mcp.tool('eucaly_update_command', {
      id,
      expectedRevision: trusted.data!.revision,
      patch: { command: 'echo stale' }
    });
    assert(stale.error);
    assert.match(stale.text, /changed since/);
    const changed = await mcp.tool('eucaly_update_command', {
      id,
      expectedRevision: renamed.data!.revision,
      patch: {
        auto_restart: false,
        command: process.platform === 'win32' ? 'echo MCP_UPDATED' : 'printf MCP_UPDATED'
      }
    });
    assert(!changed.error, changed.text);
    assert.equal(changed.data?.trusted, false);
    assert.equal(f.manager.definition(id).env.MODE, 'development');
    const inspected = await mcp.tool('eucaly_get_command', { id, includeEnv: true });
    assert.equal(inspected.data?.env.TOKEN, 'private-value');
    await mcp.tool('eucaly_trust_command', { id, hash: changed.data!.hash });
    assert(!(await mcp.tool('eucaly_control_command', { id, action: 'start' })).error);
    await waitFor(() => f.manager.runtime(id).status === 'exited');
    // ConPTY can append CRLF and terminal control sequences after the text.
    const raw = f.manager.runtime(id).output.raw();
    assert.match(raw, /MCP_UPDATED/);
    const output = await mcp.tool('eucaly_read_output', { id, maxChars: 7 });
    assert.equal(output.data?.output, raw.slice(-7));
    assert.equal(output.data?.truncated, true);
    const listed = await mcp.tool('eucaly_list_commands');
    assert(!listed.text.includes('private-value'));
    assert(!listed.text.includes('approvedHash'));
    assert(
      (
        await mcp.tool('eucaly_update_command', {
          id,
          expectedRevision: changed.data!.revision,
          patch: { env: { PORT: 3000 } }
        })
      ).error
    );
  } finally {
    await mcp.client.close();
    await api.close();
    await f.cleanup();
  }
});

test('MCP manages workspace/project settings without stopping a running process', async () => {
  const f = await fixture();
  const api = await startApi(f.manager);
  const mcp = await connect(f.manager.store.directory);
  try {
    const p = await f.manager.saveProcess({
      projectId: f.project.id,
      name: 'Running',
      command: process.platform === 'win32' ? 'node -e "setTimeout(() => {},30000)"' : 'sleep 30',
      auto_start: false
    });
    await f.manager.start(p.id);
    const pid = f.manager.runtime(p.id).pid;
    const workspace = await mcp.tool('eucaly_create_workspace', { name: 'AI workspace' });
    const moved = await mcp.tool('eucaly_update_project', {
      id: f.project.id,
      name: 'Renamed project',
      workspaceId: workspace.data!.id
    });
    assert(!moved.error, moved.text);
    const projects = await mcp.tool('eucaly_list_projects', { workspaceId: workspace.data!.id });
    assert.equal(projects.data?.projects[0].name, 'Renamed project');
    assert(!(await mcp.tool('eucaly_update_workspace', { id: workspace.data!.id, name: 'Renamed workspace' })).error);
    assert.equal(f.manager.runtime(p.id).pid, pid);
  } finally {
    await mcp.client.close();
    await api.close();
    await f.cleanup();
  }
});
