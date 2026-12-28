import test from 'node:test';
import assert from 'node:assert/strict';
import { ProjectLogs } from '../src/main/logs';
import { sampleCpu } from '../src/main/activity';
import { Store } from '../src/main/store';
import { fixture } from './helpers';

test('error counts track bounded lines and acknowledge only the displayed revision', () => {
  const logs = new ProjectLogs();
  logs.append('db', 'ERROR test\ninfo\n');
  const first = logs.unread('db')!;
  assert.equal(first.unreadErrors, 1);
  logs.append('web', 'WARN web\nエラー\n');
  logs.append('db', 'fatal server error\n');
  assert.equal(logs.unread('db')?.unreadErrors, 2);
  assert.ok(logs.acknowledge('db', first.errorCursor));
  assert.equal(logs.unread('db')?.unreadErrors, 1);
  assert.equal(logs.unread('web')?.unreadErrors, 1);
  logs.clear('web');
  assert.equal(logs.unread('web'), undefined);
  logs.append('web', 'hello\n'.repeat(1500));
  assert.equal(logs.unread('db'), undefined);
});

test('CPU delta is per core, ignores short intervals and separates PID lifetimes', () => {
  assert.equal(sampleCpu('1/a', 12000000, 1000), undefined);
  assert.equal(sampleCpu('1/a', 12200000, 1010), undefined);
  assert.equal(sampleCpu('1/a', 17000000, 2000), 50);
  assert.equal(sampleCpu('1/a', 32000000, 3000), 150);
  assert.equal(sampleCpu('1/b', 100, 4000), undefined);
});

test('theme preferences are persisted, invalid palettes rejected', async () => {
  const f = await fixture();
  try {
    f.manager.updateSettings({ theme: 'light', accent: 'blue' });
    const store = new Store(f.manager.store.directory);
    assert.equal(store.state.settings.theme, 'light');
    assert.equal(store.state.settings.accent, 'blue');
    assert.throws(() => f.manager.updateSettings({ accent: 'unknown' }));
  } finally { await f.cleanup(); }
});
