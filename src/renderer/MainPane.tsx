import { diagnostic } from '../shared/i18n';
import { lazy, Suspense } from 'react';
import { Dashboard } from './Dashboard';
import { Activity } from './Activity';
import { ProjectMonitor } from './ProjectMonitor';
import { RunGroups } from './RunGroups';
import { TerminalTabs, PaneDivider, PinTab, SplitButtons } from './TerminalTabs';
import { call, memory, shortPath } from './api';
import { Icon } from './icons';
import { isActive as running } from './filters';
import { ProjectIcon } from './ProjectIcon';
import type { WorkspaceModel } from './useWorkspaceModel';
const TerminalPane = lazy(() => import('./TerminalPane').then((module) => ({ default: module.TerminalPane })));

export function MainPane({
  selected,
  state,
  t,
  setWorkspace,
  view,
  setView,
  setMaximized,
  details,
  setDetails,
  setModal,
  busy,
  report,
  run,
  projects,
  workspaceProcesses,
  selectedProcess,
  project,
  runtimes,
  filtering,
  visibleProcesses,
  visibleIds,
  clearFilters,
  focused,
  runtime,
  active,
  tabs,
  select,
  jump,
  chooseSplit,
  launch,
  executeBatch,
  terminal,
  review,
  chips,
  edit,
  controls,
  batches
}: WorkspaceModel['mainPane']) {
  return (
    <main className="main-pane">
      {view === 'dashboard' ? (
        <Dashboard state={state} runtimes={runtimes} open={jump} error={report} />
      ) : view === 'activity' ? (
        <Activity
          error={report}
          run={run}
          state={state}
          open={(id) => {
            const target = state.projects.find((pr) => pr.id === state.processes.find((p) => p.id === id)?.projectId);
            if (target) {
              setWorkspace(target.workspaceId);
              select(id);
            }
          }}
        />
      ) : project && (view === 'logs' || view === 'history') ? (
        <ProjectMonitor
          key={project.id}
          project={project}
          processes={state.processes}
          view={view}
          switchView={setView}
          open={select}
          back={() => setView('workspace')}
          error={report}
        />
      ) : project ? (
        <>
          <TerminalTabs
            model={tabs}
            selected={selected}
            projects={projects}
            runtimes={runtimes}
            choose={chooseSplit}
          />
          <div className={selectedProcess ? 'project-toolbar process-header' : 'project-toolbar'}>
            <div className="breadcrumbs">
              <Icon name="folder" size={15} />
              <button title={project.name} onClick={() => select(project.id)}>
                {project.name}
              </button>
              {selectedProcess && (
                <>
                  <Icon name="chevron" size={13} />
                  <h1 className="truncate" title={selectedProcess.name}>
                    {selectedProcess.name}
                  </h1>
                </>
              )}
            </div>
            {selectedProcess && (
              <span className={`status-pill ${runtime?.status}`}>{t(runtime?.status || 'stopped')}</span>
            )}
            <div className="spacer" />
            <button
              className={selectedProcess ? 'icon-button' : 'button monitor-link'}
              title={t('Combined logs')}
              aria-label={t('Combined logs')}
              onClick={() => setView('logs')}
            >
              <Icon name="logs" size={16} />
              {!selectedProcess && <span>{t('Logs')}</span>}
            </button>
            <button
              className={selectedProcess ? 'icon-button' : 'button monitor-link'}
              title={t('Run history')}
              aria-label={t('Run history')}
              onClick={() => setView('history')}
            >
              <Icon name="clock" size={16} />
              {!selectedProcess && <span>{t('History')}</span>}
            </button>
            <button
              className={selectedProcess ? 'icon-button' : 'button subtle'}
              aria-label={t('New terminal')}
              title={t('New terminal')}
              onClick={() => void terminal()}
            >
              <Icon name="terminal" size={16} />
              {!selectedProcess && t('New terminal')}
            </button>
            <button
              className={selectedProcess ? 'icon-button' : 'button'}
              aria-label={t('New command')}
              title={t('New command')}
              onClick={() => setModal({ type: 'command', projectId: project.id })}
            >
              <Icon name="plus" size={16} />
              {!selectedProcess && t('New command')}
            </button>
            <button
              className="icon-button"
              title={t('Launch settings')}
              aria-label={t('Launch settings')}
              onClick={() => launch(project, selectedProcess?.kind === 'command' ? selected : undefined)}
            >
              <Icon name="launch" size={16} />
            </button>
            <button
              className="icon-button"
              aria-label={t('Project settings')}
              title={t('Project settings')}
              onClick={() => setModal({ type: 'project', project })}
            >
              <Icon name="settings" size={16} />
            </button>
            {selectedProcess && (
              <>
                <span className="divider" />
                <button
                  className="icon-button"
                  title={t('Edit process')}
                  aria-label={t('Edit process')}
                  onClick={() => edit(selectedProcess)}
                >
                  <Icon name="edit" size={16} />
                </button>
                {controls(selectedProcess)}
              </>
            )}
          </div>
          {project.configError && (
            <div className="config-warning">
              <Icon name="shield" />
              {diagnostic(t, project.configError)}
              <button onClick={() => void run(() => call('projects.sync', { id: project.id }))}>
                {t('Retry sync')}
              </button>
            </div>
          )}
          {selectedProcess ? (
            <>
              <div className="process-summary">
                <button
                  className="details-toggle"
                  aria-expanded={details}
                  aria-label={t('Process details')}
                  title={t('Process details')}
                  onClick={() => setDetails(!details)}
                >
                  <Icon name={details ? 'down' : 'chevron'} size={14} />
                  <code className="truncate">{selectedProcess.command || t('Interactive login shell')}</code>
                </button>
                {runtime?.health && (
                  <button
                    className={'health ' + runtime.health}
                    title={t('Diagnostics')}
                    onClick={() => setModal({ type: 'diagnostics', process: selectedProcess })}
                  >
                    {t(runtime.health)}
                  </button>
                )}
                {selectedProcess.kind === 'command' &&
                  ((project.environment && project.environment !== 'default') ||
                    (runtime?.environment && runtime.environment !== 'default')) && (
                    <button
                      className={
                        'text-button launch-env' +
                        (project.environment === 'production' || runtime?.environment === 'production'
                          ? ' production'
                          : '')
                      }
                      onClick={() => launch(project, selected)}
                    >
                      {t(runtime?.environment ?? project.environment ?? 'default')}
                      {runtime?.environment &&
                        runtime.environment !== project.environment &&
                        ' · ' + t('Next launch: {env}', { env: t(project.environment ?? 'default') })}
                    </button>
                  )}
                {runtime?.localUrl && (
                  <button
                    className="text-button local-url"
                    title={runtime.localUrl}
                    onClick={() => void call('link.open', { url: runtime.localUrl }).catch(report)}
                  >
                    <Icon name="external" size={13} />
                    {runtime.localUrl}
                  </button>
                )}
                <div className="spacer" />
                {filtering && !visibleIds.has(selectedProcess.id) && (
                  <button className="text-button outside-filter" onClick={clearFilters}>
                    {t('Outside filter · Clear')}
                  </button>
                )}
                {selectedProcess.kind === 'command' && (
                  <>
                    <button
                      className="icon-button"
                      aria-label={t('Diagnostics')}
                      title={t('Diagnostics')}
                      onClick={() => setModal({ type: 'diagnostics', process: selectedProcess })}
                    >
                      <Icon name="activity" size={14} />
                    </button>
                    {!details && chips(selectedProcess, 2)}
                    <button
                      className="text-button edit-tags"
                      title={t('Edit tags')}
                      aria-label={t('Edit tags')}
                      onClick={() => setModal({ type: 'tags', process: selectedProcess })}
                    >
                      <Icon name="tag" size={14} />
                      {selectedProcess.tags.length === 0 ? t('Add tags') : <Icon name="plus" size={12} />}
                    </button>
                  </>
                )}
              </div>
              {details && (
                <div className="process-metadata" tabIndex={0}>
                  {selectedProcess.command && <code>{selectedProcess.command}</code>}
                  <span>
                    <Icon name="folder" size={13} />
                    {selectedProcess.working_dir || project.root}
                  </span>
                  {selectedProcess.kind === 'command' && (
                    <>
                      {selectedProcess.source === 'yaml' && <span>eucaly.yml</span>}
                      <span className={selectedProcess.auto_start ? 'enabled' : ''}>
                        {t('Auto-start')} {t(selectedProcess.auto_start ? 'on' : 'off')}
                      </span>
                      <span className={selectedProcess.auto_restart ? 'enabled' : ''}>
                        {t('Auto-restart')} {t(selectedProcess.auto_restart ? 'on' : 'off')}
                      </span>
                      {selectedProcess.restart_when_changed.length > 0 && (
                        <span>{t('{count} watches', { count: runtime?.watchCount || 0 })}</span>
                      )}
                      {chips(selectedProcess)}
                    </>
                  )}
                  {runtime?.cpu != null && <span>{runtime.cpu.toFixed(1)}% CPU</span>}
                  {runtime?.memory != null && <span>{memory(runtime.memory)}</span>}
                </div>
              )}
              {selectedProcess.kind === 'command' &&
                (runtime?.status === 'failed' ||
                  runtime?.status === 'exhausted' ||
                  runtime?.health === 'unhealthy') && (
                  <div className="diagnose-alert">
                    <span>
                      {runtime.exitCode != null
                        ? t('Exit code {code}', { code: runtime.exitCode })
                        : t(runtime.health ?? runtime.status)}
                    </span>
                    <button
                      className="text-button"
                      onClick={() => setModal({ type: 'diagnostics', process: selectedProcess })}
                    >
                      {t('View details')}
                    </button>
                  </div>
                )}
              {!state.trusted[selected] && (
                <div className="trust-banner">
                  <Icon name="shield" size={21} />
                  <div>
                    <strong>{t('Review this command before running')}</strong>
                    <p>
                      {selectedProcess.removedFromConfig
                        ? t('This command was removed from eucaly.yml. Edit it to restore it.')
                        : t(
                            'Commands from a project configuration need your approval. Changes require a new review.'
                          )}
                    </p>
                  </div>
                  {running(runtime?.status) && !selectedProcess.removedFromConfig && (
                    <button className="button" disabled={busy} onClick={() => void review(selectedProcess)}>
                      {t('Review command')}
                      <Icon name="arrow" size={14} />
                    </button>
                  )}
                </div>
              )}
              {runtimes.get(selected)?.status === 'exhausted' && (
                <div className="config-warning">
                  {t('Auto-restart paused after 10 restarts in 60 seconds. Check the output, then Start to reset.')}
                </div>
              )}
              <Suspense fallback={<div className="empty-processes">{t('Opening terminal…')}</div>}>
                <div
                  style={{ '--split': tabs.ratio + '%' } as React.CSSProperties}
                  className={'pane-grid ' + (tabs.split?.direction || 'single')}
                >
                  {tabs.panes.map((p) => (
                    <section
                      key={p.id}
                      className={'terminal-pane' + (p.id === selected ? ' current' : '')}
                      aria-label={p.name}
                      onPointerDownCapture={() => {
                        if (p.id !== selected) select(p.id);
                      }}
                      onFocusCapture={() => {
                        if (p.id !== selected) select(p.id);
                      }}
                    >
                      <TerminalPane
                        expanded={focused && selected === p.id}
                        toggleExpanded={() => setMaximized((v) => !v)}
                        active={p.id === selected}
                        split={!!tabs.split}
                        process={p}
                        runtime={runtimes.get(p.id)}
                        settings={state.settings}
                        error={report}
                        tools={
                          tabs.tabs.length === 1 &&
                          !tabs.pinned.length && (
                            <>
                              <PinTab model={tabs} process={p} />
                              <SplitButtons choose={chooseSplit} disabled={workspaceProcesses.length < 2} />
                            </>
                          )
                        }
                      />
                    </section>
                  ))}
                  {tabs.split && !focused && <PaneDivider model={tabs} />}
                </div>
              </Suspense>
            </>
          ) : (
            <div className="project-overview">
              <div className="overview-heading">
                <div>
                  <span className="eyebrow">{t('PROJECT OVERVIEW')}</span>
                  <h1>{project.name}</h1>
                  <p>{shortPath(project.root)}</p>
                </div>
                <ProjectIcon project={project} />
              </div>
              <div className="stats-grid">
                <Stat
                  value={state.processes.filter((p) => p.projectId === project.id && p.kind === 'command').length}
                  label={t('Registered commands')}
                  icon="command"
                />
                <Stat
                  value={active.filter((p) => p.projectId === project.id).length}
                  label={t('Running processes')}
                  icon="activity"
                />
                <Stat
                  value={state.processes.filter((p) => p.projectId === project.id && !state.trusted[p.id]).length}
                  label={t('Awaiting trust')}
                  icon="shield"
                />
              </div>
              <button
                className="text-button template-link"
                onClick={() => setModal({ type: 'data', projectId: project.id })}
              >
                <Icon name="copy" size={14} />
                {t('Templates')}
              </button>
              {batches(project)}
              <RunGroups
                state={state}
                project={project}
                busy={busy}
                runtimes={runtimes}
                visible={filtering ? visibleIds : undefined}
                edit={(group) => setModal({ type: 'group', projectId: project.id, group })}
                execute={(action, ids) => executeBatch(project.id, action, ids)}
              />
              <div className="overview-section-title">
                <h3>{t('Project processes')}</h3>
                <button
                  className="text-button"
                  onClick={() => void run(() => call('projects.sync', { id: project.id }))}
                >
                  <Icon name="restart" size={13} />
                  {t('Sync eucaly.yml')}
                </button>
              </div>
              <div className="process-cards">
                {visibleProcesses
                  .filter((p) => p.projectId === project.id)
                  .sort((a, b) => a.order - b.order)
                  .map((p) => (
                    <div className="process-card" key={p.id}>
                      <button className="card-select" onClick={() => select(p.id)}>
                        <Icon name={p.kind === 'terminal' ? 'terminal' : 'command'} size={19} />
                        <span className="card-copy">
                          <strong>{p.name}</strong>
                          <code>{p.command || t('Interactive shell')}</code>
                        </span>
                        <span className="spacer" />
                        {!state.trusted[p.id] && <span className="review-label">{t('Review needed')}</span>}
                        <span className={`status-dot ${runtimes.get(p.id)?.status}`} />
                        <span className={runtimes.get(p.id)?.health}>
                          {t(runtimes.get(p.id)?.health ?? runtimes.get(p.id)?.status ?? 'stopped')}
                        </span>
                        <Icon name="chevron" size={15} />
                      </button>
                      {chips(p, 4)}
                    </div>
                  ))}
              </div>
              {filtering && !visibleProcesses.some((p) => p.projectId === project.id) && (
                <div className="empty-processes">
                  <h3>{t('No matching processes')}</h3>
                  <p>{t('Change your tags or search text to see more commands.')}</p>
                  <button className="button" onClick={clearFilters}>
                    {t('Clear filters')}
                  </button>
                </div>
              )}
              {!filtering && !state.processes.some((p) => p.projectId === project.id) && (
                <div className="empty-processes">
                  <Icon name="terminal" size={32} />
                  <h3>{t('A place for every process.')}</h3>
                  <p>{t('Add a command, open a terminal, or place an eucaly.yml in this folder.')}</p>
                  <button
                    className="button primary"
                    onClick={() => setModal({ type: 'command', projectId: project.id })}
                  >
                    {t('Create a command')}
                    <Icon name="plus" size={15} />
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="welcome">
          <div className="welcome-top">
            <span className="eyebrow">{t('YOUR LOCAL DEVELOPMENT, TOGETHER')}</span>
            <span className="welcome-version">Eucaly / {state.versionString}</span>
          </div>
          <div className="welcome-art">
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <span className="welcome-leaf">
              <Icon name="leaf" size={72} />
            </span>
            <span className="orbit-node node-one">
              <Icon name="terminal" size={21} />
            </span>
            <span className="orbit-node node-two">
              <Icon name="command" size={21} />
            </span>
            <span className="orbit-node node-three">
              <Icon name="activity" size={21} />
            </span>
          </div>
          <h1>
            {t('Less juggling.')}
            <br />
            <span>{t('More building.')}</span>
          </h1>
          <p>
            {t('Your commands, terminals, and development servers.')}
            <br />
            {t('One calm workspace, right on your machine.')}
          </p>
          <button className="button primary large" onClick={() => setModal({ type: 'project' })}>
            <Icon name="plus" />
            {t('Add your first project')}
            <Icon name="arrow" size={17} />
          </button>
          <span className="welcome-hint">{t('Choose a local folder. Everything stays on your device.')}</span>
          <div className="welcome-features">
            <div>
              <Icon name="command" />
              <h3>{t('Commands, organized.')}</h3>
              <p>{t('Start a whole stack or restart just one process.')}</p>
            </div>
            <div>
              <Icon name="terminal" />
              <h3>{t('A real terminal.')}</h3>
              <p>{t('Your shell, your tools, and the output you need.')}</p>
            </div>
            <div>
              <Icon name="shield" />
              <h3>{t("You're in control.")}</h3>
              <p>{t('Review shared commands before they run.')}</p>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
function Stat({ value, label, icon }: { value: number; label: string; icon: string }) {
  return (
    <div className="stat-card">
      <Icon name={icon} />
      <strong>{value.toString().padStart(2, '0')}</strong>
      <span>{label}</span>
    </div>
  );
}
