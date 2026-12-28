import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture } from './helpers';
import { Store } from '../src/main/store';
import { tagsSchema } from '../src/shared/settings-schema';

test('legacy state migrates tags without losing settings, commands or approval', async () => {
  const f = await fixture();
  try {
    const command = await f.manager.saveProcess({ projectId: f.project.id, name: 'Legacy', command: 'echo legacy', tags: ['アプリA'], auto_start: false });
    const stateFile = path.join(f.manager.store.directory, 'state.json');
    const legacy = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    delete legacy.processes[0].tags;
    fs.writeFileSync(stateFile, JSON.stringify(legacy));
    const restored = new Store(f.manager.store.directory);
    assert.deepEqual(restored.state.processes[0], { ...command, tags: [] });
    assert.deepEqual(restored.state.settings, f.manager.store.state.settings);
    restored.save();
    assert.deepEqual(new Store(f.manager.store.directory).state.processes[0].tags, []);
  } finally { await f.cleanup(); }
});

test('freeform tags trim and deduplicate, allow Japanese/spaces/punctuation, and reject invalid input', () => {
  assert.deepEqual(tagsSchema.parse([' アプリA ', '本番環境', 'アプリA', 'QA / A,B', 'App', 'app']), ['アプリA', '本番環境', 'QA / A,B', 'App', 'app']);
  for (const input of [[''], ['   '], ['a\nb'], ['x'.repeat(81)], Array(101).fill('tag'), [42], 'tag']) assert.equal(tagsSchema.safeParse(input).success, false);
  assert.deepEqual(tagsSchema.parse([]), []);
});

test('tag edits preserve YAML bytes, execution approval, PID, sync and persistence', async () => {
  const yaml = '# Team configuration\nprocesses:\n  Worker:\n    command: sleep 30\n    auto_start: false\n';
  const f = await fixture(yaml);
  try {
    const before = f.manager.getCommand(f.manager.store.state.processes[0].id);
    const untrusted = await f.manager.updateCommand({ id: before.id, expectedRevision: before.revision, patch: { tags: ['アプリA', '本番環境'] } });
    assert.equal(untrusted.trusted, false);
    assert.equal(untrusted.hash, before.hash);
    assert.notEqual(untrusted.revision, before.revision);
    await assert.rejects(f.manager.updateCommand({ id: before.id, expectedRevision: before.revision, patch: { tags: ['stale'] } }), /changed since/);
    // Saving the full UI payload with only metadata changes must not approve execution either.
    await f.manager.saveProcess({ id: before.id, projectId: before.projectId, name: before.name, command: before.command, auto_start: false, tags: ['アプリA'] });
    assert.equal(f.manager.getCommand(before.id).trusted, false);
    f.manager.trust(before.id, before.hash); await f.manager.start(before.id);
    const pid = f.manager.runtime(before.id).pid;
    const trusted = f.manager.getCommand(before.id);
    await f.manager.updateCommand({ id: before.id, expectedRevision: trusted.revision, patch: { tags: ['アプリA', '検証環境'] } });
    assert.equal(f.manager.runtime(before.id).pid, pid);
    assert.equal(f.manager.getCommand(before.id).trusted, true);
    assert.equal(fs.readFileSync(path.join(f.root, 'eucaly.yml'), 'utf8'), yaml);
    await f.manager.syncConfig(f.project.id);
    assert.deepEqual(f.manager.getCommand(before.id).tags, ['アプリA', '検証環境']);
    // A normal definition edit omitting tags must retain them.
    await f.manager.saveProcess({ id: before.id, projectId: before.projectId, name: 'Renamed', command: before.command, auto_start: false, tags: undefined });
    assert.deepEqual(new Store(f.manager.store.directory).state.processes[0].tags, ['アプリA', '検証環境']);
    const renamed = f.manager.getCommand(before.id);
    await f.manager.updateCommand({ id: before.id, expectedRevision: renamed.revision, patch: { tags: [] } });
    assert.deepEqual(new Store(f.manager.store.directory).state.processes[0].tags, []);
  } finally { await f.cleanup(); }
});
