import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { dispatch } from '../src/main/api';
import { Store } from '../src/main/store';
import { addCommand, fixture, nodeCommand, waitFor } from './helpers';

test('project moves persist and preserve other workspaces, commands, trust, PTYs and YAML', async () => {
  const f = await fixture('# Project config\nname: Alpha\nprocesses: {}\n');
  try {
    const { manager } = f; const workspaceId = f.project.workspaceId;
    const add = async (name: string, workspace = workspaceId) => {
      const root = path.join(f.directory, name); fs.mkdirSync(root);
      return manager.addProject({ root, name, workspaceId: workspace });
    };
    const otherWorkspace = manager.workspace('add', { name: 'Other' })!;
    const other = await add('Other project', otherWorkspace.id);
    const beta = await add('Beta'); const gamma = await add('Gamma');
    const command = await addCommand(f, nodeCommand('setInterval(() => {}, 1000)'));
    manager.trust(command.id, manager.review(command.id).hash); await manager.start(command.id);
    await waitFor(() => Boolean(manager.runtime(command.id).pid));
    const terminal = await manager.terminal(f.project.id);
    const pid = manager.runtime(command.id).pid; const terminalPid = manager.runtime(terminal.id).pid;
    const definitions = structuredClone(manager.store.state.processes);
    const yaml = fs.readFileSync(path.join(f.root, 'eucaly.yml'), 'utf8');
    const order = () => manager.view().projects.filter(p => p.workspaceId === workspaceId).map(p => p.name);
    await dispatch(manager, 'projects.move', { id: gamma.id, workspaceId, targetId: f.project.id, position: 'before' });
    assert.deepEqual(order(), ['Gamma', 'Alpha', 'Beta']);
    await dispatch(manager, 'projects.move', { id: gamma.id, workspaceId, targetId: beta.id, position: 'after' });
    assert.deepEqual(order(), ['Alpha', 'Beta', 'Gamma']);
    await dispatch(manager, 'projects.move', { id: f.project.id, workspaceId, targetId: gamma.id, position: 'after' });
    assert.deepEqual(order(), ['Beta', 'Gamma', 'Alpha']);
    assert.deepEqual(new Store(manager.store.directory).state.projects.filter(p => p.workspaceId === workspaceId).map(p => p.name), order());
    assert.deepEqual(manager.view().projects.filter(p => p.workspaceId === otherWorkspace.id), [other]);
    assert.deepEqual(manager.store.state.processes, definitions);
    assert.equal(manager.runtime(command.id).pid, pid); assert.equal(manager.runtime(terminal.id).pid, terminalPid);
    assert.equal(manager.view().trusted[command.id], true);
    assert.equal(fs.readFileSync(path.join(f.root, 'eucaly.yml'), 'utf8'), yaml);
    await manager.syncConfig(f.project.id); assert.deepEqual(order(), ['Beta', 'Gamma', 'Alpha']);
  } finally { await f.cleanup(); }
});

test('project moves reject stale or foreign targets and roll back failed saves without losing projects', async () => {
  const f = await fixture();
  try {
    const { manager } = f; const workspaceId = f.project.workspaceId;
    const root = path.join(f.directory, 'Beta'); fs.mkdirSync(root);
    const beta = await manager.addProject({ root, workspaceId });
    const args = { id: beta.id, workspaceId, targetId: f.project.id, position: 'before' };
    const before = structuredClone(manager.store.state.projects);
    for (const invalid of [{ ...args, targetId: randomUUID() }, { ...args, workspaceId: randomUUID() }, { ...args, position: 'invalid' }, { ...args, id: 'not-an-id' }]) {
      await assert.rejects(dispatch(manager, 'projects.move', invalid));
      assert.deepEqual(manager.store.state.projects, before);
    }
    const originalSave = manager.store.save.bind(manager.store); let notices = 0;
    manager.on('event', () => notices++);
    manager.store.save = () => { throw new Error('Disk is full'); };
    await assert.rejects(dispatch(manager, 'projects.move', args), /Disk is full/);
    manager.store.save = originalSave;
    assert.deepEqual(manager.store.state.projects, before); assert.equal(notices, 0);
    await dispatch(manager, 'projects.move', { ...args, targetId: beta.id });
    assert.equal(notices, 0, 'dropping on itself does not write or broadcast');
    const otherWorkspace = manager.workspace('add', { name: 'Other' })!;
    await manager.updateProject({ id: beta.id, workspaceId: otherWorkspace.id });
    await assert.rejects(dispatch(manager, 'projects.move', args), /current workspace/);
    await manager.updateProject({ id: beta.id, workspaceId });
    const thirdRoot = path.join(f.directory, 'Added while dragging'); fs.mkdirSync(thirdRoot);
    const added = await manager.addProject({ root: thirdRoot, workspaceId });
    await dispatch(manager, 'projects.move', args);
    assert.deepEqual(manager.view().projects.map(p => p.id), [beta.id, f.project.id, added.id]);
    await manager.removeProject(f.project.id);
    await assert.rejects(dispatch(manager, 'projects.move', args), /Project not found/);
    assert.deepEqual(new Store(manager.store.directory).state.projects.map(p => p.id), [beta.id, added.id]);
  } finally { await f.cleanup(); }
});
