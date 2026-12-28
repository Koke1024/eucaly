import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture } from './helpers';
import { dispatch } from '../src/main/api';
import { Store } from '../src/main/store';
import { portUrl } from '../src/renderer/ports';

test('groups persist project command IDs and prune deleted local and YAML commands', async () => {
  const f = await fixture('processes:\n  Web:\n    command: echo web\n');
  const { manager, project } = f;
  try {
    const web = manager.store.state.processes[0];
    const api = await manager.saveProcess({ projectId: project.id, name: 'API', command: 'echo API' });
    const save = (ids: string[], name = 'Servers', id?: string) => manager.saveGroup({ projectId: project.id, ids, name, id });
    const group = save([web.id, api.id, api.id]);
    assert.equal(manager.view().trusted[web.id], false);
    assert.deepEqual(new Store(manager.store.directory).state.projects[0].groups?.[0].ids, [web.id, api.id]);
    assert.throws(() => save([api.id], ' servers '), /already in use/);
    assert.throws(() => save([]));
    const other = await manager.addProject({ root: f.directory, workspaceId: project.workspaceId });
    const outside = await manager.saveProcess({ projectId: other.id, name: 'Other', command: 'echo test' });
    assert.throws(() => save([outside.id], 'Other'), /this project/);
    save(group.ids, 'Development', group.id);
    await manager.removeProcess(api.id);
    assert.deepEqual(project.groups?.[0].ids, [web.id]);
    fs.writeFileSync(path.join(f.root, 'eucaly.yml'), 'processes: {}\n');
    await manager.syncConfig(project.id);
    assert.deepEqual(project.groups?.[0].ids, []);
    await dispatch(manager, 'groups.remove', { id: group.id, projectId: project.id });
    assert.deepEqual(project.groups, []);
  } finally { await f.cleanup(); }
});

test('listener URLs respect the bound host, IPv6 and protocol without trusting output paths', () => {
  assert.equal(portUrl('0.0.0.0:5173'), 'http://127.0.0.1:5173');
  assert.equal(portUrl('*:3000', 'https://localhost:3000/login?token=1'), 'https://localhost:3000');
  assert.equal(portUrl('[::]:3000'), 'http://[::1]:3000');
  assert.equal(portUrl('[::1]:443'), 'https://[::1]');
  assert.equal(portUrl('127.0.0.1:8080', 'http://somewhere:8080'), 'http://127.0.0.1:8080');
  for (const address of ['fake:8080', '0.0.0.0:65536', '*:0', 'bad', 'evil.com:123']) assert.equal(portUrl(address), undefined);
});
