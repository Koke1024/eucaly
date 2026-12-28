import { useState } from 'react';
import type { AppState, ProcessDefinition, Project } from '../shared/types';
import type { Translate } from '../shared/i18n';
import { Icon } from './icons';
import { ScriptPicker } from './LaunchEditor';
import { TagEditor } from './Tags';
import { call } from './api';
import { useT } from './language';
import { ModalFrame } from './ModalFrame';
import { parseJson, Toggle, type Run } from './DialogFields';

export function ProjectDialog({
  project,
  state,
  workspaceId,
  close,
  busy,
  run,
  select,
  remove
}: {
  project?: Project;
  state: AppState;
  workspaceId: string;
  close: () => void;
  busy: boolean;
  run: Run;
  select: (id: string) => void;
  remove: (project: Project) => void;
}) {
  const t = useT();
  const [root, setRoot] = useState(project?.root || '');
  const [name, setName] = useState(project?.name || '');
  const [workspace, setWorkspace] = useState(project?.workspaceId || workspaceId);
  return (
    <ModalFrame title={project ? t('Project settings') : t('Add a project')} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            if (project) await call('projects.update', { id: project.id, name, workspaceId: workspace });
            else {
              const p = await call<Project>('projects.add', {
                root,
                workspaceId: workspace,
                ...(name ? { name } : {})
              });
              select(p.id);
            }
          }, true);
        }}
      >
        <div className="dialog-body">
          <p className="dialog-intro">
            {t('Choose the root of your project. An existing eucaly.yml is imported automatically.')}
          </p>
          <label>
            {t('Project folder')}
            <div className="input-with-button">
              <input
                required
                value={root}
                disabled={!!project}
                onChange={(e) => setRoot(e.target.value)}
                placeholder="/path/to/your/project"
              />
              {!project && (
                <button
                  type="button"
                  className="button"
                  onClick={() =>
                    void run(async () => {
                      const path = await call<string | null>('dialog.directory');
                      if (path) setRoot(path);
                    })
                  }
                >
                  {t('Browse…')}
                </button>
              )}
            </div>
          </label>
          <label>
            {t('Project name')}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('Defaults to the folder name')}
              required={!!project}
            />
          </label>
          <label>
            {t('Workspace')}
            <select value={workspace} onChange={(e) => setWorkspace(e.target.value)}>
              {state.workspaces.map((w) => (
                <option value={w.id} key={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          {project && (
            <div className="tool-links">
              <button
                className="button"
                type="button"
                onClick={() => void run(() => call('project.reveal', { id: project.id }))}
              >
                <Icon name="folder" size={15} />
                {t('Show folder')}
              </button>
              <button
                type="button"
                className="button"
                onClick={() => void run(() => call('project.external', { id: project.id }))}
              >
                <Icon name="external" size={15} />
                {t('External terminal')}
              </button>
            </div>
          )}
        </div>
        <div className="dialog-footer">
          {project && (
            <button type="button" className="text-button danger-text" onClick={() => remove(project)}>
              {t('Remove project')}
            </button>
          )}
          <div className="spacer" />
          <button type="button" className="button" onClick={close}>
            {t('Cancel')}
          </button>
          <button className="button primary" disabled={busy}>
            {project ? t('Save changes') : t('Add project')}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
export function CommandDialog({
  process: p,
  copy,
  projectId,
  close,
  busy,
  run,
  select,
  remove,
  suggestions
}: {
  suggestions: string[];
  process?: ProcessDefinition;
  copy?: ProcessDefinition;
  projectId: string;
  close: () => void;
  busy: boolean;
  run: Run;
  select: (id: string) => void;
  remove: (p: ProcessDefinition) => void;
}) {
  const t = useT();
  const seed = p ?? copy;
  const [name, setName] = useState(copy ? copy.name.slice(0, 113) + ' ' + t('(copy)') : p?.name || '');
  const [command, setCommand] = useState(seed?.command || '');
  const [cwd, setCwd] = useState(seed?.working_dir || '');
  const [autoStart, setAutoStart] = useState(p?.auto_start || false);
  const [autoRestart, setAutoRestart] = useState(seed?.auto_restart || false);
  const [lesser, setLesser] = useState(seed?.lesser || false);
  const [favorite, setFavorite] = useState(seed?.favorite || false);
  const [order, setOrder] = useState(seed?.order || 0);
  const [tags, setTags] = useState(seed?.tags || []);
  const [tagDraft, setTagDraft] = useState('');
  const [env, setEnv] = useState(JSON.stringify(seed?.env || {}, null, 2));
  const [watch, setWatch] = useState(seed?.restart_when_changed.join('\n') || '');
  return (
    <ModalFrame title={p ? t('Edit command') : copy ? t('Duplicate command') : t('New command')} close={close} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const nextTags = [...new Set([...tags, ...(tagDraft.trim() ? [tagDraft.trim()] : [])])];
            const values = {
              name,
              command,
              working_dir: cwd || null,
              auto_start: autoStart,
              auto_restart: autoRestart,
              restart_when_changed: watch
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean),
              env: parseEnvironment(env, t),
              favorite,
              lesser,
              ...(p ? { order } : {}),
              tags: nextTags
            };
            // Send only organization changes when execution fields were left untouched.
            const changed = Object.fromEntries(
              Object.entries(values).filter(
                ([key, value]) => !p || JSON.stringify(value) !== JSON.stringify(p[key as keyof ProcessDefinition])
              )
            );
            if (p && Object.keys(changed).every((key) => ['tags', 'favorite', 'lesser', 'order'].includes(key))) {
              if (Object.keys(changed).length) await call('processes.organize', { id: p.id, ...changed });
              select(p.id);
            } else {
              const saved = await call<ProcessDefinition>('processes.save', {
                ...(p ? { id: p.id } : {}),
                projectId,
                ...values,
                ...(p && !('tags' in changed) ? { tags: undefined } : {})
              });
              select(saved.id);
            }
          }, true);
        }}
      >
        <div className="dialog-body">
          {!seed && (
            <ScriptPicker
              projectId={projectId}
              pick={(script, value) => {
                setName(script);
                setCommand(value);
              }}
            />
          )}
          <div className="form-grid">
            <label>
              {t('Name')}
              <input required placeholder={t('Frontend')} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              {t('Working directory')}
              <input
                placeholder={t('Project root (or ./frontend)')}
                value={cwd}
                onChange={(e) => setCwd(e.target.value)}
              />
            </label>
          </div>
          <label>
            {t('Shell command')}
            <textarea
              required
              className="code-input"
              rows={3}
              placeholder="npm run dev"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
            />
          </label>
          <TagEditor tags={tags} change={setTags} draft={tagDraft} setDraft={setTagDraft} suggestions={suggestions} />
          <div className="toggle-grid">
            <Toggle
              label={t('Auto-start')}
              detail={t('Start when the app loads this trusted project')}
              value={autoStart}
              change={setAutoStart}
            />
            <Toggle
              label={t('Auto-restart')}
              detail={t('Restart after any exit, including exit code 0')}
              value={autoRestart}
              change={setAutoRestart}
            />
            <Toggle
              label={t('Favorite')}
              detail={t('Keep this command at the top')}
              value={favorite}
              change={setFavorite}
            />
            <Toggle
              label={t('Lesser used')}
              detail={t('Organize under a separate section')}
              value={lesser}
              change={setLesser}
            />
          </div>
          {p && (
            <label>
              {t('Sort order')}
              <input type="number" value={order} onChange={(e) => setOrder(+e.target.value)} />
            </label>
          )}
          <details className="advanced-fields">
            <summary>
              {t('Advanced settings')}
              {env.trim() !== '{}' && <small>{t('Environment variables')}</small>}
              {watch.trim() && (
                <small>{t('{count} patterns', { count: watch.split('\n').filter(Boolean).length })}</small>
              )}
            </summary>
            <div className="form-grid">
              <label>
                {t('Environment')} <span className="label-hint">{t('JSON · string values')}</span>
                <textarea className="code-input" rows={5} value={env} onChange={(e) => setEnv(e.target.value)} />
              </label>
              <label>
                {t('Restart on file changes')} <span className="label-hint">{t('One glob per line')}</span>
                <textarea
                  className="code-input"
                  rows={5}
                  placeholder={'src/**/*.ts\nconfig/**'}
                  value={watch}
                  onChange={(e) => setWatch(e.target.value)}
                />
              </label>
            </div>
          </details>
          <p className="hint">
            {p?.source === 'yaml'
              ? t('Saves to eucaly.yml. Running processes use the new settings on their next restart.')
              : t('Saved locally on this device. Running processes use the new settings on their next restart.')}{' '}
            {t(
              'Execution changes explicitly approve the new settings. Tags and organization stay local and preserve approval.'
            )}
          </p>
        </div>
        <div className="dialog-footer">
          {p && (
            <button type="button" className="text-button danger-text" onClick={() => remove(p)}>
              {t('Delete command')}
            </button>
          )}
          <div className="spacer" />
          <button type="button" className="button" onClick={close}>
            {t('Cancel')}
          </button>
          <button className="button primary" disabled={busy}>
            {t('Save command')}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
function parseEnvironment(text: string, t: Translate) {
  const env = parseJson(text, t('Environment variables'), t);
  if (
    !env ||
    typeof env !== 'object' ||
    Array.isArray(env) ||
    Object.values(env).some((v) => typeof v !== 'string')
  ) {
    throw new Error(t('Environment values must be strings.'));
  }
  const invalid = Object.keys(env).find((key) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key));
  if (invalid !== undefined) throw new Error(t('Invalid environment variable name: {name}', { name: invalid }));
  return env as Record<string, string>;
}
export function WorkspaceDialog({
  state,
  workspaceId,
  setWorkspace,
  close,
  run,
  busy
}: {
  state: AppState;
  workspaceId: string;
  setWorkspace: (id: string) => void;
  close: () => void;
  run: Run;
  busy: boolean;
}) {
  const t = useT();
  const [name, setName] = useState('');
  const [rename, setRename] = useState(state.workspaces.find((w) => w.id === workspaceId)?.name || '');
  return (
    <ModalFrame title={t('Workspaces')} close={close}>
      <div className="dialog-body">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => call('workspaces.update', { id: workspaceId, name: rename }));
          }}
        >
          <label>
            {t('Current workspace')}
            <div className="input-with-button">
              <input required value={rename} onChange={(e) => setRename(e.target.value)} />
              <button className="button" disabled={busy}>
                {t('Rename')}
              </button>
            </div>
          </label>
        </form>
        <div className="tool-links">
          <button className="button" onClick={() => void run(() => call('window.open', { workspaceId }))}>
            <Icon name="external" size={15} />
            {t('Open in new window')}
          </button>
          <button
            className="button danger"
            disabled={
              busy || state.workspaces.length === 1 || state.projects.some((p) => p.workspaceId === workspaceId)
            }
            onClick={() => void run(() => call('workspaces.remove', { id: workspaceId }), true)}
          >
            {t('Remove empty workspace')}
          </button>
        </div>
        <hr />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const w = await call<{ id: string }>('workspaces.add', { name });
              setWorkspace(w.id);
            }, true);
          }}
        >
          <label>
            {t('New workspace name')}
            <input required placeholder={t('Side projects')} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="button primary" disabled={busy}>
            <Icon name="plus" size={15} />
            {t('Create workspace')}
          </button>
        </form>
        <p className="hint">{t('Switching workspaces leaves your running processes active.')}</p>
      </div>
    </ModalFrame>
  );
}
export function TerminalDialog({
  process: p,
  close,
  run,
  busy,
  remove
}: {
  process: ProcessDefinition;
  close: () => void;
  run: Run;
  busy: boolean;
  remove: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(p.name);
  return (
    <ModalFrame title={t('Terminal settings')} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => call('processes.organize', { id: p.id, name }), true);
        }}
      >
        <div className="dialog-body">
          <label>
            {t('Session name')}
            <input required value={name} onChange={(e) => setName(e.target.value)} />
          </label>
        </div>
        <div className="dialog-footer">
          <button type="button" className="text-button danger-text" onClick={remove}>
            {t('Close terminal')}
          </button>
          <div className="spacer" />
          <button type="button" className="button" onClick={close}>
            {t('Cancel')}
          </button>
          <button className="button primary" disabled={busy}>
            {t('Save changes')}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
