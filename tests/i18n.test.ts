import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture } from './helpers';
import { Store } from '../src/main/store';
import { resolveLanguage, systemLanguage, translator, diagnostic } from '../src/shared/i18n';
import type { AppEvent, Notice } from '../src/shared/types';

test('system language, explicit overrides and literal values in translations', () => {
  assert.equal(systemLanguage('ja-JP'), 'ja');
  assert.equal(systemLanguage('JA_jp'), 'ja');
  assert.equal(systemLanguage('ja'), 'ja');
  assert.equal(systemLanguage('fr-CA'), 'en');
  assert.equal(resolveLanguage(undefined, 'ja'), 'ja');
  assert.equal(resolveLanguage('system', 'en'), 'en');
  assert.equal(resolveLanguage('en', 'ja'), 'en');
  const ja = translator('ja'), en = translator('en');
  const name = '$& {count} <script> こんにちは';
  assert.equal(ja('Expand {name}', { name }), name + ' を展開');
  assert.equal(en('Expand {name}', { name }), 'Expand ' + name);
  assert.equal(ja('running'), '実行中');
  assert.equal(en('running'), 'running');
  assert.equal(diagnostic(ja, 'This directory is already a project.'), 'このフォルダーは登録済みです。');
  assert.equal(diagnostic(ja, 'EACCES: custom details'), 'EACCES: custom details');
});

test('settings persist across upgrades and language changes leave command and approval data intact', async () => {
  const f = await fixture();
  const { manager, project } = f;
  try {
    const p = await manager.saveProcess({ name: 'Start', projectId: project.id, command: 'echo Settings', tags: ['英語', 'Restart'] });
    const original = structuredClone(p);
    const previous = structuredClone(manager.store.state);
    delete previous.settings.language;
    fs.writeFileSync(path.join(manager.store.directory, 'state.json'), JSON.stringify(previous));
    assert.equal(new Store(manager.store.directory).state.settings.language, 'system');
    const shortcuts = manager.store.state.settings.shortcuts;
    manager.updateSettings({ language: 'ja' });
    manager.updateSettings({ fontSize: 15 });
    assert.equal(manager.language, 'ja');
    assert.equal(new Store(manager.store.directory).state.settings.language, 'ja');
    manager.updateSettings({ language: 'en' });
    assert.equal(new Store(manager.store.directory).state.settings.language, 'en');
    assert.throws(() => manager.updateSettings({ language: 'invalid' }));
    assert.equal(manager.language, 'en');
    assert.deepEqual(manager.view().settings.shortcuts, shortcuts);
    assert.deepEqual(manager.definition(p.id), original);
    assert.equal(manager.view().trusted[p.id], true);
    assert.equal(manager.runtime(p.id).status, 'stopped');
  } finally { await f.cleanup(); }
});

test('application notifications follow the selected language while custom notices stay verbatim', async () => {
  const f = await fixture();
  const { manager, project } = f;
  const notices: Notice[] = [];
  manager.on('event', (event: AppEvent) => { if (event.type === 'notice') notices.push(event); });
  try {
    manager.updateSettings({ language: 'ja', notifications: 'All' });
    fs.writeFileSync(path.join(f.root, 'eucaly.yml'), 'processes:\n  Settings:\n    command: echo example\n');
    await manager.syncConfig(project.id);
    assert.ok(notices.some(n => n.title === '設定を更新しました' && n.body.includes(project.name)));
    manager.notice('Settings', 'This directory is already a project.');
    assert.equal(notices.at(-1)?.title, 'Settings');
    assert.equal(notices.at(-1)?.body, 'This directory is already a project.');
    manager.updateSettings({ language: 'en' });
    fs.writeFileSync(path.join(f.root, 'eucaly.yml'), 'processes: {}\n');
    await manager.syncConfig(project.id);
    assert.ok(notices.some(n => n.title === 'Configuration updated'));
  } finally { await f.cleanup(); }
});
