import { shortcutLabels } from './shortcuts';
import { useState, useEffect } from 'react';
import type { Settings } from '../shared/types';
import type { Translate } from '../shared/i18n';
import { call } from './api';
import { useT } from './language';
import { ModalFrame } from './ModalFrame';
import { parseJson, Toggle, type Run } from './DialogFields';

function parseArgs(text: string, field: string, t: Translate) {
  const args = parseJson(text, field, t);
  if (!Array.isArray(args) || args.some((v) => typeof v !== 'string')) {
    throw new Error(t('Use an array of strings for {field}.', { field }));
  }
  return args;
}
export function SettingsDialog({
  settings,
  version,
  close,
  run,
  busy,
  manage
}: {
  manage: () => void;
  settings: Settings;
  version: string;
  close: () => void;
  run: Run;
  busy: boolean;
}) {
  const t = useT();
  const sections = ['General', 'Appearance', 'Notifications', 'External tools', 'Shortcuts', 'Desktop'] as const;
  const [section, setSection] = useState<(typeof sections)[number]>('General');
  type Desktop = { login: boolean; shortcuts: string[]; failed?: boolean };
  const [desktop, setDesktop] = useState<Desktop>();
  const [desktopError, setDesktopError] = useState('');
  const [dirtyDesktop, editDesktop] = useState(false);
  useEffect(
    () =>
      window.eucaly.onEvent((event) => {
        if (event.type !== 'desktopChanged' || dirtyDesktop) return;
        const { login, showShortcut, paletteShortcut, failed } = event.settings;
        setDesktop({ login, shortcuts: [showShortcut, paletteShortcut], failed });
        setDesktopError('');
      }),
    [dirtyDesktop]
  );
  useEffect(() => {
    if (section === 'Desktop' && !desktop)
      void call<Desktop>('desktop.get')
        .then(setDesktop)
        .catch((e) => setDesktopError(e.message));
  }, [section]);
  const setKey = (index: number, text: string) => {
    setDesktop((prev) => prev && { ...prev, shortcuts: prev.shortcuts.map((s, i) => (i === index ? text : s)) });
    editDesktop(true);
  };
  // Keep only user edits as a draft so MCP changes remain visible in untouched fields.
  const [patch, setPatch] = useState<Partial<Settings>>({});
  const [editorArgs, setEditorArgs] = useState<string>();
  const [terminalArgs, setTerminalArgs] = useState<string>();
  const value = { ...settings, ...patch, shortcuts: { ...settings.shortcuts, ...patch.shortcuts } };
  const update = <K extends keyof Settings>(key: K, next: Settings[K]) => setPatch((p) => ({ ...p, [key]: next }));
  const updateShortcut = (key: string, binding: string) =>
    setPatch((p) => ({ ...p, shortcuts: { ...p.shortcuts, [key]: binding } }));
  const save = async () => {
    const changes = {
      ...patch,
      ...(editorArgs === undefined ? {} : { editorArgs: parseArgs(editorArgs, t('Editor arguments'), t) }),
      ...(terminalArgs === undefined
        ? {}
        : { externalTerminalArgs: parseArgs(terminalArgs, t('Terminal arguments'), t) })
    };
    if (dirtyDesktop && desktop)
      await call('desktop.save', { login: desktop.login, shortcuts: desktop.shortcuts.map((s) => s.trim()) });
    if (Object.keys(changes).length) await call('settings.update', changes);
  };
  return (
    <ModalFrame title={t('Settings')} close={close} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(save, true);
        }}
      >
        <div className="dialog-body settings-body">
          <p className="hint" data-testid="app-version">
            Eucaly {version}
          </p>
          <nav className="scope-switch settings-tabs" aria-label={t('Settings')}>
            {sections.map((item) => (
              <button type="button" key={item} aria-pressed={section === item} onClick={() => setSection(item)}>
                {t(item)}
              </button>
            ))}
          </nav>
          {section === 'General' && (
            <>
              <label>
                {t('Language / 表示言語')}
                <select
                  data-testid="language"
                  value={value.language ?? 'system'}
                  onChange={(e) => update('language', e.target.value as Settings['language'])}
                >
                  <option value="system">{t('System default')}</option>
                  <option value="ja" lang="ja">
                    日本語
                  </option>
                  <option value="en" lang="en">
                    English
                  </option>
                </select>
              </label>
              <div className="form-grid">
                <label>
                  {t('Font size')}
                  <input
                    type="number"
                    min="10"
                    max="28"
                    value={value.fontSize}
                    onChange={(e) => update('fontSize', +e.target.value)}
                  />
                </label>
                <label>
                  {t('Concurrent process limit')}
                  <input
                    type="number"
                    min="1"
                    max="256"
                    value={value.maxConcurrent}
                    onChange={(e) => update('maxConcurrent', +e.target.value)}
                  />
                </label>
              </div>
              <button type="button" className="button" onClick={manage}>
                {t('Data management')}
              </button>
            </>
          )}
          {section === 'Appearance' && (
            <>
              <label>
                {t('Display density')}
                <select
                  aria-label={t('Display density')}
                  value={value.density ?? 'normal'}
                  onChange={(e) => update('density', e.target.value as Settings['density'])}
                >
                  <option value="compact">{t('Compact')}</option>
                  <option value="normal">{t('Standard')}</option>
                  <option value="roomy">{t('Spacious')}</option>
                </select>
              </label>
              <label>
                {t('Theme')}
                <select
                  aria-label={t('Theme')}
                  value={value.theme ?? 'dark'}
                  onChange={(e) => update('theme', e.target.value as Settings['theme'])}
                >
                  {(['dark', 'light'] as const).map((key) => (
                    <option key={key} value={key}>
                      {t(key)}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className="accent-options">
                <legend>{t('Accent color')}</legend>
                {(['mint', 'blue', 'violet', 'amber'] as const).map((key) => (
                  <button
                    type="button"
                    data-accent={key}
                    key={key}
                    aria-pressed={(value.accent ?? 'mint') === key}
                    onClick={() => update('accent', key)}
                  >
                    <i />
                    {t(key)}
                    {(value.accent ?? 'mint') === key && ' ✓'}
                  </button>
                ))}
              </fieldset>
            </>
          )}
          {section === 'Notifications' && (
            <>
              <label>
                {t('Notification level')}
                <select
                  value={value.notifications}
                  onChange={(e) => update('notifications', e.target.value as Settings['notifications'])}
                >
                  <option value="Important">{t('Important')}</option>
                  <option value="All">{t('All')}</option>
                  <option value="None">{t('None')}</option>
                </select>
              </label>
              <Toggle
                label={t('Desktop notifications')}
                detail={t('Notify when Eucaly is in the background')}
                value={value.desktopNotifications}
                change={(v) => update('desktopNotifications', v)}
              />
              <Toggle
                label={t('Terminal bell')}
                detail={t('Play a short sound on BEL')}
                value={value.bell}
                change={(v) => update('bell', v)}
              />
            </>
          )}
          {section === 'External tools' && (
            <>
              <p className="hint">
                {t('Executable paths and JSON argument arrays. Placeholders:')} {'{path}'}, {'{line}'}, {'{root}'} ·{' '}
                {t('No shell evaluation.')}
              </p>
              <div className="form-grid">
                <label>
                  {t('Editor executable')}
                  <input
                    placeholder="/usr/local/bin/code"
                    value={value.editor}
                    onChange={(e) => update('editor', e.target.value)}
                  />
                </label>
                <label>
                  {t('Editor arguments')}
                  <input
                    value={editorArgs ?? JSON.stringify(value.editorArgs)}
                    onChange={(e) => setEditorArgs(e.target.value)}
                  />
                </label>
                <label>
                  {t('Terminal executable')}
                  <input
                    placeholder="/usr/bin/open"
                    value={value.externalTerminal}
                    onChange={(e) => update('externalTerminal', e.target.value)}
                  />
                </label>
                <label>
                  {t('Terminal arguments')}
                  <input
                    value={terminalArgs ?? JSON.stringify(value.externalTerminalArgs)}
                    onChange={(e) => setTerminalArgs(e.target.value)}
                  />
                </label>
              </div>
            </>
          )}
          {section === 'Desktop' && (
            <>
              {desktopError && (
                <p role="alert" className="danger-text">
                  {desktopError}
                </p>
              )}
              {desktop && (
                <>
                  <Toggle
                    label={t('Start Eucaly at login')}
                    value={desktop.login}
                    change={(login) => {
                      editDesktop(true);
                      setDesktop({ ...desktop, login });
                    }}
                    detail={t('This device only')}
                  />
                  <h3>{t('Global shortcuts')}</h3>
                  <p className="hint">{t('Leave blank to disable. Example: Ctrl+Alt+E')}</p>
                  {desktop.failed && <p className="danger-text">{t('Could not register saved shortcuts.')}</p>}
                  <div className="form-grid">
                    {desktop.shortcuts.map((key, i) => (
                      <label key={i}>
                        {t(i ? 'Command palette' : 'Show Eucaly')}
                        <input value={key} maxLength={64} onChange={(e) => setKey(i, e.target.value)} />
                      </label>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
          {section === 'Shortcuts' && (
            <>
              <p className="hint">
                {t('Mod means Cmd on macOS, Ctrl elsewhere. Single-key actions apply only in the sidebar.')}
              </p>
              <div className="form-grid">
                {Object.entries(value.shortcuts).map(([key, binding]) => (
                  <label key={key}>
                    {Object.hasOwn(shortcutLabels, key) ? t(shortcutLabels[key]) : key}
                    <input value={binding} onChange={(e) => updateShortcut(key, e.target.value)} />
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="dialog-footer">
          <button type="button" className="button" onClick={close}>
            {t('Cancel')}
          </button>
          <button className="button primary" disabled={busy}>
            {t('Save settings')}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
