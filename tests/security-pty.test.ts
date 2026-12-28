import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, addCommand } from './helpers';
import { dispatch } from '../src/main/api';

test('production guard blocks unconfirmed environment switch, kill, process removal and project removal', async () => {
  const f = await fixture();
  const m = f.manager;
  try {
    m.updateSettings({ language: 'en' });
    fs.writeFileSync(path.join(f.root, 'prod.cjs'), 'setInterval(() => {}, 1000)');
    const p = await addCommand(f, 'node prod.cjs');
    const projectId = f.project.id;
    m.saveLaunch({ projectId, environment: 'production', profiles: {}, services: {} });

    const { revision } = m.launchSettings.info(projectId);
    await assert.rejects(
      dispatch(m, 'launch.select', { projectId, expectedRevision: revision, environment: 'development' }),
      /production/
    );

    await dispatch(m, 'processes.start', { id: p.id }, true);
    const pid = m.runtime(p.id).pid!;
    assert.ok(pid);

    await assert.rejects(dispatch(m, 'activity.kill', { pid }), /production/);
    await assert.rejects(dispatch(m, 'processes.remove', { id: p.id }), /production/);
    await assert.rejects(dispatch(m, 'projects.remove', { id: projectId }), /production/);
    assert.equal(m.runtime(p.id).pid, pid);

    await dispatch(m, 'activity.kill', { pid }, true);
    assert.equal(m.runtime(p.id).status, 'stopped');

    await dispatch(m, 'launch.select', { projectId, expectedRevision: revision, environment: 'development' }, true);
    assert.equal(m.launch(projectId).environment, 'development');
  } finally {
    await f.cleanup();
  }
});
