import { CommandDialog, ProjectDialog, TerminalDialog, WorkspaceDialog } from './ProjectDialogs';
import { SettingsDialog } from './SettingsDialog';
import { DataDialog, ProtectedDialog } from './Library';
import { DiagnosticsDialog } from './Diagnostics';
import { LaunchEditor } from './LaunchEditor';
import { ModalFrame } from './ModalFrame';
import { GroupEditor } from './RunGroups';
import { call } from './api';
import { Icon } from './icons';
import { QuickTags } from './Tags';
import type { WorkspaceModel } from './useWorkspaceModel';
export function WorkspaceDialogs({
  selected,
  state,
  t,
  workspaceId,
  setWorkspace,
  setView,
  filterModel,
  colors,
  modal,
  setModal,
  busy,
  run,
  projects,
  workspaceProcesses,
  runtimes,
  availableTags,
  tabs,
  select,
  launch,
  operation,
  executeBatch,
  edit,
  batches
}: WorkspaceModel['dialogs']) {
  return (
    <>
      {modal?.type === 'data' && (
        <DataDialog state={state} projectId={modal.projectId} close={() => setModal(null)} />
      )}
      {modal?.type === 'protected' && (
        <ProtectedDialog
          process={modal.process}
          names={runtimes.get(modal.process.id)?.secretNames ?? []}
          close={() => setModal(null)}
        />
      )}
      {modal?.type === 'diagnostics' && (
        <DiagnosticsDialog
          key={modal.process.id}
          state={state}
          process={modal.process}
          close={() => setModal(null)}
          inspect={(process) => setModal({ type: 'diagnostics', process })}
        />
      )}
      {modal?.type === 'launch' && (
        <LaunchEditor
          project={modal.project}
          initial={modal.config}
          selected={modal.selected}
          commands={state.processes.filter((p) => p.kind === 'command' && p.projectId === modal.project.id)}
          close={() => setModal(null)}
          busy={busy}
          save={(config) => void run(() => call('launch.save', { projectId: modal.project.id, ...config }), true)}
        />
      )}
      {modal?.type === 'ordered' && (
        <ModalFrame title={t('Start with dependencies?')} close={() => setModal(null)}>
          <div className="dialog-body">
            {modal.project.environment && modal.project.environment !== 'default' && (
              <strong>
                {t('Active environment')} · {t(modal.project.environment)}
              </strong>
            )}
            <p>{modal.commands.map((p) => p.name).join(' → ')}</p>
            {!!modal.blocked.length && (
              <p className="danger-text">
                {t('Review these commands first: {names}', { names: modal.blocked.join(', ') })}
              </p>
            )}
          </div>
          <div className="dialog-footer">
            <button className="button" onClick={() => setModal(null)}>
              {t('Cancel')}
            </button>
            <button
              className="button primary"
              disabled={busy || !!modal.blocked.length}
              onClick={() =>
                executeBatch(
                  modal.project.id,
                  'start-all',
                  modal.commands.map((p) => p.id)
                )
              }
            >
              {t('Start in order')}
            </button>
          </div>
        </ModalFrame>
      )}
      {modal?.type === 'project' && (
        <ProjectDialog
          project={modal.project}
          state={state}
          workspaceId={workspaceId}
          close={() => setModal(null)}
          busy={busy}
          run={run}
          select={select}
          remove={(p) =>
            setModal({
              type: 'confirm',
              title: t('Remove project?'),
              text: t('Stop owned processes and remove “{name}” from Eucaly. Files on disk stay in place.', {
                name: p.name
              }),
              action: () => call('production.confirm', { method: 'projects.remove', args: { id: p.id } })
            })
          }
        />
      )}
      {modal?.type === 'split' && (
        <ModalFrame title={t(modal.direction === 'down' ? 'Split down' : 'Split right')} close={() => setModal(null)}>
          <div className="dialog-body split-choices">
            {workspaceProcesses
              .filter((p) => p.id !== selected)
              .map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    tabs.divide(p.id, modal.direction);
                    setModal(null);
                  }}
                >
                  <span className={'status-dot ' + runtimes.get(p.id)?.status} />
                  <span className="truncate">{p.name}</span>
                  <small>
                    {projects.find((pr) => pr.id === p.projectId)?.name} ·{' '}
                    {t(runtimes.get(p.id)?.status || 'stopped')}
                  </small>
                </button>
              ))}
          </div>
        </ModalFrame>
      )}
      {modal?.type === 'group' && (
        <ModalFrame title={modal.group ? t('Edit group') : t('New group')} close={() => setModal(null)}>
          <GroupEditor
            projectId={modal.projectId}
            group={modal.group}
            state={state}
            busy={busy}
            close={() => setModal(null)}
            save={(name, ids) =>
              void run(
                () => call('groups.save', { projectId: modal.projectId, id: modal.group?.id, name, ids }),
                true
              )
            }
            remove={() =>
              setModal({
                type: 'confirm',
                title: t('Delete group?'),
                text: t('Delete “{name}”? Commands and running processes are kept.', {
                  name: modal.group?.name || ''
                }),
                action: () => call('groups.remove', { projectId: modal.projectId, id: modal.group?.id })
              })
            }
          />
        </ModalFrame>
      )}
      {modal?.type === 'batch' && (
        <ModalFrame title={modal.project.name + ' · ' + t('Batch actions')} close={() => setModal(null)} wide>
          <div className="dialog-body">{batches(modal.project, modal.action)}</div>
        </ModalFrame>
      )}
      {modal?.type === 'actions' && (
        <ModalFrame position={modal} title={modal.process.name} close={() => setModal(null)}>
          <div className="row-menu">
            {state.trusted[modal.process.id] && runtimes.get(modal.process.id)?.status !== 'adopted' && (
              <button
                onClick={() => {
                  setModal(null);
                  operation(modal.process.id, 'restart');
                }}
              >
                <Icon name="restart" />
                {t('Restart')}
              </button>
            )}
            {modal.process.kind === 'command' && (
              <button
                onClick={() => {
                  setModal(null);
                  select(modal.process.id);
                  setView('logs');
                }}
              >
                <Icon name="logs" />
                {t('Combined logs')}
              </button>
            )}
            <button onClick={() => edit(modal.process)}>
              <Icon name="edit" />
              {t(modal.process.kind === 'command' ? 'Edit command' : 'Terminal settings')}
            </button>
            {modal.process.kind === 'command' && (
              <>
                <button onClick={() => setModal({ type: 'protected', process: modal.process })}>
                  <Icon name="shield" />
                  {t('Protected variables')}
                </button>
                <button onClick={() => setModal({ type: 'diagnostics', process: modal.process })}>
                  <Icon name="activity" />
                  {t('Diagnostics')}
                </button>
                <button
                  onClick={() =>
                    launch(state.projects.find((p) => p.id === modal.process.projectId)!, modal.process.id)
                  }
                >
                  <Icon name="launch" />
                  {t('Launch settings')}
                </button>
                <button onClick={() => setModal({ type: 'tags', process: modal.process })}>
                  <Icon name="tag" />
                  {t('Edit tags')}
                </button>
                <button
                  onClick={() =>
                    setModal({ type: 'command', projectId: modal.process.projectId, copy: modal.process })
                  }
                >
                  <Icon name="copy" />
                  {t('Duplicate command')}
                </button>
              </>
            )}
            <button
              onClick={() =>
                void run(
                  () => call('processes.organize', { id: modal.process.id, favorite: !modal.process.favorite }),
                  true
                )
              }
            >
              <Icon name="star" />
              {modal.process.favorite ? t('Remove favorite') : t('Add favorite')}
            </button>
          </div>
        </ModalFrame>
      )}
      {modal?.type === 'tags' && (
        <ModalFrame title={t('Edit tags') + ' · ' + modal.process.name} close={() => setModal(null)}>
          <QuickTags
            tags={modal.process.tags}
            colors={colors}
            suggestions={availableTags.map((t) => t.name)}
            busy={busy}
            close={() => setModal(null)}
            save={(tags, changes) =>
              void run(async () => {
                if (JSON.stringify(tags) !== JSON.stringify(modal.process.tags))
                  await call('processes.organize', { id: modal.process.id, tags });
                if (Object.keys(changes).length) filterModel.save({ colors: { ...colors, ...changes } });
              }, true)
            }
          />
        </ModalFrame>
      )}
      {modal?.type === 'command' && (
        <CommandDialog
          suggestions={availableTags.map((tag) => tag.name)}
          process={modal.process}
          copy={modal.copy}
          projectId={modal.projectId}
          close={() => setModal(null)}
          busy={busy}
          run={run}
          select={select}
          remove={(p) =>
            setModal({
              type: 'confirm',
              title: t('Delete command?'),
              text: t('Stop and delete “{name}”. YAML commands are also removed from eucaly.yml.', {
                name: p.name
              }),
              action: () => call('production.confirm', { method: 'processes.remove', args: { id: p.id } })
            })
          }
        />
      )}
      {modal?.type === 'trust' && (
        <ModalFrame title={t('Review & trust command')} close={() => setModal(null)} wide>
          <div className="dialog-body">
            <div className="trust-note">
              <Icon name="shield" size={22} />
              <p>
                {t(
                  'Approving allows this command to execute with your user permissions. Auto-start applies on the next app launch; start it manually now if needed.'
                )}
              </p>
            </div>
            <h3>{modal.process.name}</h3>
            <pre className="review-command">{modal.process.command}</pre>
            <dl className="review-details">
              <dt>{t('Working directory')}</dt>
              <dd>
                {modal.process.working_dir || state.projects.find((p) => p.id === modal.process.projectId)?.root}
              </dd>
              <dt>{t('Auto-start / Auto-restart')}</dt>
              <dd>
                {t(modal.process.auto_start ? 'on' : 'off')} / {t(modal.process.auto_restart ? 'on' : 'off')}
              </dd>
              <dt>{t('File watches')}</dt>
              <dd>{modal.process.restart_when_changed.join(', ') || t('None')}</dd>
            </dl>
            <label>
              {t('Environment variables')}
              <pre>{JSON.stringify(modal.process.env, null, 2)}</pre>
            </label>
            <p className="hint">
              {t('Approval is tied to these exact settings. External execution changes require a new review.')}
            </p>
          </div>
          <div className="dialog-footer">
            <button className="button" onClick={() => setModal(null)}>
              {t('Cancel')}
            </button>
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                void run(() => call('processes.trust', { id: modal.process.id, hash: modal.process.hash }), true)
              }
            >
              <Icon name="shield" size={16} />
              {t('Trust this command')}
            </button>
          </div>
        </ModalFrame>
      )}
      {modal?.type === 'terminal' && (
        <TerminalDialog
          process={modal.process}
          close={() => setModal(null)}
          run={run}
          busy={busy}
          remove={() =>
            setModal({
              type: 'confirm',
              title: t('Close terminal?'),
              text: t('Stop this shell and its child processes, then remove the session.'),
              action: () => call('processes.remove', { id: modal.process.id })
            })
          }
        />
      )}
      {modal?.type === 'settings' && (
        <SettingsDialog
          manage={() => setModal({ type: 'data' })}
          settings={state.settings}
          version={state.versionString}
          close={() => setModal(null)}
          run={run}
          busy={busy}
        />
      )}
      {modal?.type === 'workspace' && (
        <WorkspaceDialog
          state={state}
          workspaceId={workspaceId}
          setWorkspace={setWorkspace}
          close={() => setModal(null)}
          run={run}
          busy={busy}
        />
      )}
      {modal?.type === 'confirm' && (
        <ModalFrame title={modal.title} close={() => setModal(null)}>
          <div className="dialog-body">
            <p className="confirm-text">{modal.text}</p>
          </div>
          <div className="dialog-footer">
            <button className="button" onClick={() => setModal(null)}>
              {t('Cancel')}
            </button>
            <button className="button danger" disabled={busy} onClick={() => void run(modal.action, true)}>
              {t('Confirm')}
            </button>
          </div>
        </ModalFrame>
      )}
    </>
  );
}
