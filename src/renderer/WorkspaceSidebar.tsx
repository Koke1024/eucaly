import { call, memory } from './api';
import { Icon } from './icons';
import { TagFilter } from './Tags';
import { isActive as running } from './filters';
import { ProjectIcon } from './ProjectIcon';
import type { WorkspaceModel } from './useWorkspaceModel';
export function WorkspaceSidebar({
  selected,
  state,
  t,
  workspaceId,
  setWorkspace,
  view,
  setView,
  filterModel,
  filters,
  change,
  layout,
  setModal,
  busy,
  sections,
  setSections,
  sidebar,
  run,
  projectMoveMessage,
  moveProject,
  projectDrag,
  projects,
  runtimes,
  availableTags,
  filtering,
  visibleProcesses,
  clearFilters,
  active,
  select,
  collapse,
  renderRow
}: WorkspaceModel['sidebarProps']) {
  return (
    <aside
      style={{ width: layout.width, display: layout.hidden ? 'none' : undefined }}
      className="sidebar"
      ref={sidebar}
      tabIndex={-1}
      aria-label={t('Project sidebar')}
    >
      <div className="workspace-picker">
        <span className="workspace-avatar">
          <Icon name="grid" size={18} />
        </span>
        <div>
          <span className="eyebrow">{t('WORKSPACE')}</span>
          <select
            aria-label={t('Workspace')}
            value={workspaceId}
            onChange={(e) => {
              setWorkspace(e.target.value);
              setView('workspace');
            }}
          >
            {state.workspaces.map((w) => (
              <option value={w.id} key={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <button
          className="icon-button"
          aria-label={t('Manage workspaces')}
          onClick={() => setModal({ type: 'workspace' })}
        >
          <Icon name="more" size={17} />
        </button>
      </div>
      <div className="sidebar-filter">
        <Icon name="search" size={14} />
        <input
          aria-label={t('Filter projects and processes')}
          placeholder={t('Search names, commands & tags')}
          value={filters.text}
          onChange={(e) => change({ text: e.target.value })}
        />
        {filters.text && (
          <button aria-label={t('Clear filter')} onClick={() => change({ text: '' })}>
            <Icon name="close" size={13} />
          </button>
        )}
      </div>
      <TagFilter key={workspaceId} available={availableTags} model={filterModel} />
      {filtering && (
        <div className="filter-summary">
          <span>
            {t(visibleProcesses.length === 1 ? '{count} match' : '{count} matches', {
              count: visibleProcesses.length
            })}
          </span>
          <button className="text-button" onClick={clearFilters}>
            {t('Clear filters')}
          </button>
        </div>
      )}
      <div className="section-heading">
        <span>{t('PROJECTS')}</span>
        <span className="count">{projects.length}</span>
        <div className="spacer" />
        {!filtering && projects.length > 0 && (
          <>
            <button
              className="icon-button"
              disabled={busy}
              title={t('Expand all')}
              aria-label={t('Expand all projects')}
              onClick={() => collapse(false)}
            >
              <Icon name="expandAll" size={14} />
            </button>
            <button
              className="icon-button"
              disabled={busy}
              title={t('Collapse all')}
              aria-label={t('Collapse all projects')}
              onClick={() => collapse(true)}
            >
              <Icon name="collapseAll" size={14} />
            </button>
          </>
        )}
        <button
          className="icon-button"
          aria-label={t('Add project')}
          title={t('Add project')}
          onClick={() => setModal({ type: 'project' })}
        >
          <Icon name="plus" size={15} />
        </button>
      </div>
      <p id="project-drag-help" className="sr-only">
        {t(
          'Drag a project name above or below another project to reorder. Or use Alt+Up and Alt+Down on a project name.'
        )}
      </p>
      <span className="sr-only" role="status">
        {projectMoveMessage}
      </span>
      <div className="project-list">
        {projects.map((pr) => {
          const processes = visibleProcesses.filter((p) => p.projectId === pr.id).sort((a, b) => a.order - b.order);
          if (filtering && !processes.length) return null;
          const groups = [
            { key: 'favorites', title: t('Favorites'), items: processes.filter((p) => p.favorite) },
            {
              key: 'commands',
              title: t('Commands'),
              items: processes.filter((p) => p.kind === 'command' && !p.favorite && !p.lesser)
            },
            {
              key: 'lesser',
              title: t('Lesser used'),
              items: processes.filter((p) => p.kind === 'command' && !p.favorite && p.lesser)
            },
            {
              key: 'terminals',
              title: t('Terminals'),
              items: processes.filter((p) => p.kind === 'terminal' && !p.favorite)
            }
          ].filter((group) => group.items.length);
          const onlyCommands = groups.length === 1 && groups[0].key === 'commands';
          const projectExpanded = !pr.collapsed || filtering;
          const runningCount = processes.filter((p) => running(runtimes.get(p.id)?.status)).length;
          const countLabel = t(filtering ? '{running} of {total} matches running' : '{running} of {total} running', {
            running: runningCount,
            total: processes.length
          });
          return (
            <div
              className={`project-group ${projectDrag.draggingId === pr.id ? 'project-dragging' : ''} ${projectDrag.target?.id === pr.id ? `project-drop-${projectDrag.target.position}` : ''}`}
              key={pr.id}
              data-project-id={pr.id}
              {...projectDrag.targetProps(pr.id)}
            >
              <div className={`project-heading ${selected === pr.id ? 'selected-project' : ''}`}>
                <button
                  disabled={filtering}
                  className="collapse-project"
                  aria-expanded={projectExpanded}
                  aria-label={t(projectExpanded ? 'Collapse {name}' : 'Expand {name}', { name: pr.name })}
                  onClick={() => void run(() => call('projects.update', { id: pr.id, collapsed: !pr.collapsed }))}
                >
                  <Icon name={projectExpanded ? 'down' : 'chevron'} size={13} />
                </button>
                <button
                  className="project-select"
                  onClick={() => select(pr.id)}
                  {...projectDrag.sourceProps(pr.id)}
                  aria-describedby="project-drag-help"
                  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                  aria-label={pr.name + ' · ' + countLabel}
                  title={pr.name + ' · ' + countLabel + ' · ' + t('Drag to reorder · Alt+↑ / Alt+↓')}
                  onKeyDown={(e) => {
                    if (!e.altKey || e.ctrlKey || e.metaKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const visible = projects.filter(
                      (p) =>
                        !!p.pinned === !!pr.pinned &&
                        (!filtering || visibleProcesses.some((process) => process.projectId === p.id))
                    );
                    const target = visible[visible.findIndex((p) => p.id === pr.id) + (e.key === 'ArrowUp' ? -1 : 1)];
                    if (target) moveProject(pr.id, target.id, e.key === 'ArrowUp' ? 'before' : 'after');
                  }}
                >
                  <span className="project-drag-grip">
                    <Icon name="grip" size={12} />
                  </span>
                  <ProjectIcon project={pr} />
                  <span className="truncate">{pr.name}</span>
                  <span className={runningCount ? 'count project-count running' : 'count project-count'}>
                    {runningCount ? `${runningCount}/${processes.length}` : processes.length}
                  </span>
                </button>
                <button
                  className="icon-button project-pin"
                  aria-pressed={!!pr.pinned}
                  aria-label={t(pr.pinned ? 'Unpin project {name}' : 'Pin project {name}', { name: pr.name })}
                  title={pr.name}
                  onClick={() => void run(() => call('projects.update', { id: pr.id, pinned: !pr.pinned }))}
                >
                  <Icon name="pin" size={13} />
                </button>
                <button
                  className="icon-button project-actions"
                  title={t('Batch actions')}
                  aria-label={t('Batch actions for {name}', { name: pr.name })}
                  onClick={() => setModal({ type: 'batch', project: pr })}
                >
                  <Icon name="more" size={16} />
                </button>
              </div>
              {projectExpanded && (
                <div className="project-processes">
                  {onlyCommands
                    ? processes.map(renderRow)
                    : groups.map((group) => {
                        const sectionKey = `${pr.id}:${group.key}`;
                        const expanded = filtering || !sections[sectionKey];
                        return (
                          <section key={group.key}>
                            <button
                              className="process-section"
                              disabled={filtering}
                              aria-expanded={expanded}
                              onClick={() => setSections((v) => ({ ...v, [sectionKey]: !v[sectionKey] }))}
                            >
                              <Icon name={expanded ? 'down' : 'chevron'} size={11} />
                              {group.title}
                            </button>
                            {expanded && group.items.map(renderRow)}
                          </section>
                        );
                      })}
                  {!processes.length && (
                    <button
                      className="add-command-inline"
                      onClick={() => setModal({ type: 'command', projectId: pr.id })}
                    >
                      <Icon name="plus" size={13} />
                      {t('Add your first command')}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {filtering && !visibleProcesses.length && (
          <p className="sidebar-empty" role="status">
            {t('No matching processes.')}
            <br />
            {t('Change or clear your filters.')}
          </p>
        )}
        {!projects.length && (
          <p className="sidebar-empty">
            {t('Your projects live here.')}
            <br />
            {t('Add a folder to get started.')}
          </p>
        )}
      </div>
      <div className="sidebar-bottom">
        <button
          className={view === 'dashboard' ? 'nav-button active' : 'nav-button'}
          onClick={() => setView('dashboard')}
        >
          <Icon name="dashboard" />
          {t('Dashboard')}
        </button>
        <button
          className={view === 'activity' ? 'nav-button active' : 'nav-button'}
          onClick={() => setView('activity')}
        >
          <Icon name="activity" />
          {t('Activity monitor')}
          <span className="count">{state.runtimes.filter((r) => running(r.status)).length}</span>
        </button>
        <button className="nav-button" onClick={() => setModal({ type: 'settings' })}>
          <Icon name="settings" />
          {t('Settings')}
        </button>
        <div className="workspace-summary">
          <span className="status-dot running" />
          {t('{count} running', { count: active.length })}
          <span className="spacer" />
          <span>{memory(active.reduce((n, p) => n + (runtimes.get(p.id)?.memory || 0), 0))}</span>
        </div>
      </div>
      {layout.handle}
    </aside>
  );
}
