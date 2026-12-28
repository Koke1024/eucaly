import { runtimeIndex, workspaceIndex } from '../shared/state-index';
import { useNotifications } from './Notifications';
import { shortcutLabels } from './shortcuts';
import { TranslationContext } from './language';
import { diagnostic, resolveLanguage, translator } from '../shared/i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RunGroup, AppState, ProcessDefinition, Project } from '../shared/types';
import { orderedCommands, type Launch } from '../shared/launch';
import { Compact } from './Dashboard';
import { ProcessRow } from './ProcessRow';
import { type MonitorView } from './ProjectMonitor';
import { useTerminalTabs, type Direction } from './TerminalTabs';
import { call, shortPath } from './api';
import { Icon } from './icons';
import { TagChips } from './Tags';
import { batchActions, type BatchAction } from '../shared/batch';
import { BatchControls, batchLabels } from './BatchControls';
import { emptyFilters, hasFilters, isActive as running, matchesProcess, useWorkspaceFilters } from './filters';
import { ProcessControls, useSidebar } from './WorkspaceControls';
import { useProjectDrag } from './project-drag';

type Modal =
  | { type: 'data'; projectId?: string }
  | { type: 'protected'; process: ProcessDefinition }
  | { type: 'diagnostics'; process: ProcessDefinition }
  | { type: 'launch'; project: Project; config: Launch; selected?: string }
  | { type: 'ordered'; project: Project; commands: ProcessDefinition[]; blocked: string[] }
  | { type: 'split'; direction: Direction }
  | { type: 'group'; projectId: string; group?: RunGroup }
  | { type: 'tags'; process: ProcessDefinition }
  | { type: 'actions'; process: ProcessDefinition; x: number; y: number }
  | { type: 'batch'; project: Project; action?: BatchAction }
  | { type: 'terminal'; process: ProcessDefinition }
  | { type: 'project'; project?: Project }
  | { type: 'command'; process?: ProcessDefinition; copy?: ProcessDefinition; projectId: string }
  | { type: 'trust'; process: ProcessDefinition & { hash: string } }
  | { type: 'settings' }
  | { type: 'workspace' }
  | { type: 'confirm'; title: string; text: string; action: () => Promise<unknown> }
  | null;
export function useWorkspaceModel() {
  const [state, setState] = useState<AppState | null>(null);
  const language = resolveLanguage(state?.settings.language, state?.systemLanguage);
  const t = translator(language);
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  const [workspaceId, setWorkspace] = useState(
    () => new URLSearchParams(location.search).get('workspace') || localStorage.getItem('workspace') || ''
  );
  const [selections, setSelections] = useState<Record<string, string>>({});
  const selected =
    selections[workspaceId] ??
    localStorage.getItem('selected.' + workspaceId) ??
    localStorage.getItem('selected') ??
    '';
  const setSelected = (id: string) => {
    const projectId = state?.processes.find((p) => p.id === id)?.projectId ?? id;
    const target = state?.projects.find((p) => p.id === projectId)?.workspaceId ?? workspaceId;
    setSelections((previous) => ({ ...previous, [target]: id }));
  };
  const [view, setView] = useState<'workspace' | 'activity' | 'dashboard' | MonitorView>('workspace');
  const [compactMode, setCompactMode] = useState(false);
  useEffect(() => {
    document.documentElement.dataset.density = state?.settings.density ?? 'normal';
    document.documentElement.dataset.theme = state?.settings.theme ?? 'dark';
    document.documentElement.dataset.accent = state?.settings.accent ?? 'mint';
  }, [state?.settings.theme, state?.settings.accent, state?.settings.density]);
  const filterModel = useWorkspaceFilters(workspaceId);
  const { filters, change, toggleTag, colors } = filterModel;
  const layout = useSidebar(t);
  const [maximized, setMaximized] = useState(false);
  const [details, setDetails] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [palette, setPalette] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const notifications = useNotifications();
  const { showNotices, setShowNotices, setToast, unread } = notifications;
  const [sections, setSections] = useState<Record<string, boolean>>({});
  const sidebar = useRef<HTMLElement>(null);
  const report = useCallback(
    (e: unknown) =>
      setError(
        e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : String(e)
      ),
    []
  );
  const refresh = useCallback(async () => {
    const next = await call<AppState>('state');
    setState(next);
    setWorkspace((id) => (next.workspaces.some((w) => w.id === id) ? id : next.workspaces[0]?.id || ''));
  }, []);
  useEffect(() => {
    let queued = false,
      disposed = false;
    void refresh().catch(report);
    const off = window.eucaly.onEvent((event) => {
      if (event.type === 'state' && !queued) {
        queued = true;
        setTimeout(() => {
          queued = false;
          if (!disposed) void refresh().catch(report);
        }, 70);
      }
    });
    return () => {
      disposed = true;
      off();
    };
  }, [refresh, report]);
  useEffect(() => {
    localStorage.setItem('workspace', workspaceId);
  }, [workspaceId]);
  useEffect(() => {
    if (workspaceId && state) localStorage.setItem('selected.' + workspaceId, selected);
  }, [workspaceId, selected, !!state]);
  const run = useCallback(
    async (action: () => Promise<unknown>, close = false) => {
      setBusy(true);
      setError('');
      try {
        const result = await action();
        await refresh();
        if (close) setModal(null);
        return result;
      } catch (e) {
        report(e);
      } finally {
        setBusy(false);
      }
    },
    [refresh, report]
  );
  const [projectMoveMessage, setProjectMoveMessage] = useState('');
  const moveProject = (id: string, targetId: string, position: 'before' | 'after') => {
    if (busy) return;
    void run(async () => {
      await call('projects.move', { id, workspaceId, targetId, position });
      setProjectMoveMessage(
        t(position === 'before' ? 'Moved {name} before {target}.' : 'Moved {name} after {target}.', {
          name: state?.projects.find((p) => p.id === id)?.name || '',
          target: state?.projects.find((p) => p.id === targetId)?.name || ''
        })
      );
    });
  };
  const projectDrag = useProjectDrag(workspaceId, busy, moveProject);
  const {
    projects,
    byId,
    processes: workspaceProcesses
  } = useMemo(() => workspaceIndex(state, workspaceId), [state?.projects, state?.processes, workspaceId]);
  const selectedProcess = workspaceProcesses.find((p) => p.id === selected);
  const project = byId.get(selectedProcess?.projectId ?? selected) ?? projects[0];
  const runtimes = useMemo(() => runtimeIndex(state?.runtimes), [state?.runtimes]);
  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of workspaceProcesses)
      if (p.kind === 'command') for (const tag of p.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
  }, [workspaceProcesses]);
  const filtering = hasFilters(filters);
  const visibleProcesses = useMemo(
    () =>
      workspaceProcesses.filter((p) => matchesProcess(p, byId.get(p.projectId)!.name, runtimes.get(p.id), filters)),
    [workspaceProcesses, byId, runtimes, filters]
  );
  const visibleIds = new Set(visibleProcesses.map((p) => p.id));
  const clearFilters = () => change(emptyFilters);
  const focused = maximized && !!selectedProcess && view === 'workspace';
  const runtime = runtimes.get(selected);
  useEffect(() => {
    setDetails(false);
  }, [selected, view, workspaceId]);
  useEffect(() => {
    setMaximized(false);
  }, [view, workspaceId]);
  const active = workspaceProcesses.filter((p) => running(runtimes.get(p.id)?.status));
  const tabs = useTerminalTabs(workspaceId, !!state, workspaceProcesses, selected, (id) => {
    setSelected(id);
    setView('workspace');
    setMaximized(false);
  });
  const select = tabs.select;
  const jump = (workspace: string, id: string) => {
    setWorkspace(workspace);
    select(id);
  };
  const compact = (enabled: boolean, next?: () => void) => {
    setError('');
    void call('window.compact', { enabled })
      .then(() => {
        setCompactMode(enabled);
        setShowNotices(false);
        next?.();
      })
      .catch(report);
  };
  useEffect(() => {
    if (!runtime?.errorCursor || view !== 'workspace' || compactMode || modal || palette) return;
    const acknowledge = () => {
      if (document.hasFocus() && !document.hidden)
        void call('logs.ack', { id: selected, cursor: runtime.errorCursor }).catch(report);
    };
    acknowledge();
    window.addEventListener('focus', acknowledge);
    return () => window.removeEventListener('focus', acknowledge);
  }, [selected, runtime?.errorCursor, view, compactMode, modal, palette, report]);
  const chooseSplit = (direction: Direction) => setModal({ type: 'split', direction });
  const launch = (target: Project, selected?: string) =>
    void run(async () => {
      const config = await call<Launch>('launch.get', { id: target.id });
      setModal({ type: 'launch', project: target, config, selected });
    });
  const operation = (id: string, action: string) => {
    if ((action === 'start' || (action === 'restart' && !runtimes.get(id)?.pid)) && state) {
      const target = state.projects.find((pr) => pr.services?.[id]?.dependencies.length);
      if (target) {
        const ids = new Set([id]);
        for (const key of ids)
          for (const dep of target.services?.[key]?.dependencies ?? []) if (!runtimes.get(dep)?.pid) ids.add(dep);
        if (ids.size > 1) {
          const commands = orderedCommands(
            state.processes.filter((p) => ids.has(p.id)),
            target.services
          );
          const blocked = commands.filter((p) => !state.trusted[p.id] || p.removedFromConfig).map((p) => p.name);
          setModal({ type: 'ordered', project: target, commands, blocked });
          return;
        }
      }
    }
    const p = state?.processes.find((p) => p.id === id);
    const owner = state?.projects.find((pr) => pr.id === p?.projectId);
    const method = 'processes.' + action;
    if (
      p?.kind === 'command' &&
      (owner?.environment === 'production' || runtimes.get(id)?.environment === 'production') &&
      ['start', 'stop', 'restart'].includes(action)
    ) {
      setModal({
        type: 'confirm',
        title: t('Production confirmation'),
        text: [owner?.name, p.name, t(action === 'start' ? 'Start' : action === 'stop' ? 'Stop' : 'Restart')].join(
          ' · '
        ),
        action: () => call('production.confirm', { method, args: { id } })
      });
      return;
    }
    return run(() => call(method, { id }));
  };
  const openSource = (id: string, action: 'open' | 'start' | 'stop' = 'open', message = '') => {
    const p = state?.processes.find((p) => p.id === id);
    const project = state?.projects.find((pr) => pr.id === p?.projectId);
    setToast(null);
    setShowNotices(false);
    if (!project) {
      setError(t('Process not found.'));
      return;
    }
    const show = () => {
      jump(project.workspaceId, id);
      if (action !== 'open') operation(id, action);
      if (message) setError(message);
    };
    if (compactMode) compact(false, show);
    else show();
  };
  useEffect(() =>
    window.eucaly.onEvent((event) => {
      if (event.type === 'layoutChanged') {
        setSelections((previous) => ({ ...previous, [event.workspaceId]: event.layout.selected ?? '' }));
        if (event.workspaceId === workspaceId) {
          setView('workspace');
          setMaximized(false);
        }
        return;
      }
      if (event.type === 'resume') void refresh().catch(report);
      if (event.type !== 'desktop') return;
      if (event.action === 'palette') {
        if (!modal) {
          if (compactMode) compact(false, () => setPalette(true));
          else setPalette(true);
        }
      } else if (modal && event.action !== 'open') {
        setError(t('Finish the open dialog before using tray actions.'));
      } else openSource(event.id, event.action, event.message);
    })
  );
  useEffect(() => {
    const reconnect = () => void call('desktop.recheck').then(refresh).catch(report);
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [refresh, report]);
  const batch = (action: BatchAction, target = project) => {
    if (target && !busy) setModal({ type: 'batch', project: target, action });
  };
  const executeBatch = (projectId: string, action: BatchAction, ids: string[]) => {
    if (busy || !ids.length) return;
    const target = state?.projects.find((p) => p.id === projectId);
    const production =
      target?.environment === 'production' || ids.some((id) => runtimes.get(id)?.environment === 'production');
    const execute = async () => {
      const args = { projectId, action, ids };
      const results = await call<Array<{ name: string; result: string }>>(
        production ? 'production.confirm' : 'commands.batch',
        production ? { method: 'commands.batch', args } : args
      );
      const failures = results.filter((r) => r.result !== 'ok');
      if (failures.length) setError(failures.map((r) => r.name + ': ' + diagnostic(t, r.result)).join(' · '));
    };
    if (production) {
      setModal({
        type: 'confirm',
        title: t('Production confirmation'),
        text: [
          target?.name,
          t(batchLabels[action]),
          ...ids.map((id) => state?.processes.find((p) => p.id === id)?.name)
        ].join(' · '),
        action: execute
      });
    } else void run(execute, modal?.type === 'batch' || modal?.type === 'ordered');
  };
  const terminal = () =>
    project &&
    run(async () => {
      const p = await call<ProcessDefinition>('terminals.add', { projectId: project.id });
      select(p.id);
    });
  const review = (p: ProcessDefinition) =>
    run(async () => setModal({ type: 'trust', process: await call('processes.review', { id: p.id }) }));
  const startStop = () => {
    if (!selectedProcess) {
      batch('start-auto');
      return;
    }
    if (runtime?.status === 'adopted') return;
    if (running(runtime?.status)) void operation(selectedProcess.id, 'stop');
    else if (state?.trusted[selectedProcess.id]) void operation(selectedProcess.id, 'start');
    else if (!selectedProcess.removedFromConfig) void review(selectedProcess);
  };
  const paletteActions = [
    ...(tabs.closed.length
      ? [{ name: t('Reopen closed tab'), detail: 'Ctrl+Shift+T', icon: 'restart', action: tabs.reopen }]
      : []),
    ...(selectedProcess && tabs.tabs.some((p) => p.id !== selected && !tabs.pinned.includes(p.id))
      ? [
          {
            name: t('Close other unpinned tabs'),
            detail: selectedProcess.name,
            icon: 'close',
            action: () => tabs.closeOthers(selected)
          }
        ]
      : []),
    {
      name: t('Add project'),
      detail: t('Choose a local folder'),
      icon: 'folder',
      action: () => setModal({ type: 'project' })
    },
    ...(project
      ? [
          {
            name: t('New command'),
            detail: project.name,
            icon: 'plus',
            action: () => setModal({ type: 'command', projectId: project.id })
          },
          { name: t('New terminal'), detail: project.name, icon: 'terminal', action: () => void terminal() },
          ...batchActions.map((action) => ({
            name: t(batchLabels[action]) + '…',
            detail: project.name,
            icon: action.includes('stop') ? 'stop' : 'play',
            action: () => batch(action)
          }))
        ]
      : []),
    ...(selectedProcess
      ? (['start', 'stop', 'restart', 'clear'] as const).map((action) => ({
          name: t('{action} {name}', { action: t(shortcutLabels[action]), name: selectedProcess.name }),
          detail: t('Selected process'),
          icon: action,
          action: () => void operation(selectedProcess.id, action)
        }))
      : []),
    { name: t('Dashboard'), detail: t('All projects'), icon: 'dashboard', action: () => setView('dashboard') },
    { name: t('Compact mode'), detail: t('All projects'), icon: 'singlePane', action: () => compact(true) },
    {
      name: t('Activity monitor'),
      detail: t('Processes, ports, and resource usage'),
      icon: 'activity',
      action: () => setView('activity')
    },
    ...(project
      ? [
          {
            name: t('Launch settings'),
            detail: project.name,
            icon: 'launch',
            action: () => launch(project, selectedProcess?.kind === 'command' ? selected : undefined)
          },
          { name: t('Combined logs'), icon: 'logs', detail: project.name, action: () => setView('logs') },
          { name: t('Run history'), icon: 'clock', detail: project.name, action: () => setView('history') }
        ]
      : []),
    {
      name: t('Data management'),
      detail: t('Backup & transfer'),
      icon: 'copy',
      action: () => setModal({ type: 'data' })
    },
    {
      name: t('Settings'),
      detail: t('Appearance, notifications, and shortcuts'),
      icon: 'settings',
      action: () => setModal({ type: 'settings' })
    },
    ...(state?.projects || []).map((p) => ({
      key: p.id,
      name: p.name,
      detail: t('Jump to project') + ' · ' + shortPath(p.root),
      icon: 'folder',
      action: () => {
        setWorkspace(p.workspaceId);
        select(p.id);
      }
    })),
    ...(state?.processes || []).map((p) => ({
      key: p.id,
      name: p.name,
      detail:
        t(p.kind === 'command' ? 'Command' : 'Terminal') +
        ' · ' +
        state?.projects.find((pr) => pr.id === p.projectId)?.name,
      icon: 'terminal',
      action: () => {
        const pr = state?.projects.find((pr) => pr.id === p.projectId);
        if (pr) setWorkspace(pr.workspaceId);
        select(p.id);
      }
    }))
  ];
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!state || modal || e.isComposing || e.keyCode === 229) return;
      if (compactMode) {
        if (e.key === 'Escape') compact(false);
        return;
      }
      const matches = (binding: string) => {
        const parts = binding.toLowerCase().split('+');
        const key = parts.pop();
        const mod = parts.includes('mod');
        return (
          e.key.toLowerCase() === key &&
          e.metaKey === (parts.includes('meta') || (mod && state.platform === 'darwin')) &&
          e.ctrlKey === (parts.includes('ctrl') || (mod && state.platform !== 'darwin')) &&
          e.shiftKey === parts.includes('shift') &&
          e.altKey === parts.includes('alt')
        );
      };
      if (matches(state.settings.shortcuts.palette)) {
        e.preventDefault();
        setPalette((v) => !v);
        return;
      }
      if (palette) return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        tabs.reopen();
        return;
      }
      if (matches(state.settings.shortcuts.focus)) {
        e.preventDefault();
        if (sidebar.current?.contains(document.activeElement))
          window.dispatchEvent(new Event('eucaly:terminal-focus'));
        else {
          setMaximized(false);
          layout.setHidden(false);
          requestAnimationFrame(() => sidebar.current?.focus());
        }
        return;
      }
      if (matches(state.settings.shortcuts.search)) {
        e.preventDefault();
        window.dispatchEvent(new Event('eucaly:find'));
        return;
      }
      if ((state.platform === 'darwin' ? e.metaKey : e.ctrlKey) && /^[1-9]$/.test(e.key)) {
        e.preventDefault();
        const items = projects.flatMap((p) => [
          p,
          ...workspaceProcesses.filter((pr) => pr.projectId === p.id).sort((a, b) => a.order - b.order)
        ]);
        const target = items[+e.key - 1];
        if (target) select(target.id);
        return;
      }
      if (
        !(e.target instanceof HTMLElement) ||
        busy ||
        e.target.closest('.tag-filter, .row-controls, .project-actions') ||
        !sidebar.current?.contains(document.activeElement) ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)
      )
        return;
      if (matches(state.settings.shortcuts.start)) {
        e.preventDefault();
        startStop();
      }
      if (matches(state.settings.shortcuts.restart)) {
        e.preventDefault();
        selectedProcess ? void operation(selectedProcess.id, 'restart') : batch('restart-running');
      }
      if (matches(state.settings.shortcuts.clear) && selectedProcess) {
        e.preventDefault();
        void operation(selectedProcess.id, 'clear');
      }
      if (matches(state.settings.shortcuts.startAll)) {
        e.preventDefault();
        batch('start-all');
      }
      if (matches(state.settings.shortcuts.stopAll)) {
        e.preventDefault();
        batch('stop-all');
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });
  if (!state)
    return {
      ready: false as const,
      screen: (
        <div className="loading">
          <Icon name="leaf" size={40} />
          <h2>{t('Opening your workspace')}</h2>
          {error && <p role="alert">{diagnostic(t, error)}</p>}
        </div>
      )
    };
  if (compactMode)
    return {
      ready: false as const,
      screen: (
        <TranslationContext.Provider value={t}>
          <Compact
            state={state}
            runtimes={runtimes}
            exit={() => compact(false)}
            error={diagnostic(t, error)}
            open={(workspace, id) => compact(false, () => jump(workspace, id))}
          />
        </TranslationContext.Provider>
      )
    };
  const chips = (p: ProcessDefinition, limit?: number) => (
    <TagChips
      tags={p.tags}
      colors={colors}
      selected={filters.tags}
      toggle={toggleTag}
      limit={limit}
      more={() => setModal({ type: 'tags', process: p })}
    />
  );
  const edit = (p: ProcessDefinition) =>
    setModal(
      p.kind === 'command'
        ? { type: 'command', projectId: p.projectId, process: p }
        : { type: 'terminal', process: p }
    );
  const controls = (p: ProcessDefinition, compact = false) => (
    <ProcessControls
      process={p}
      runtime={runtimes.get(p.id)}
      trusted={state.trusted[p.id]}
      busy={busy}
      operate={operation}
      review={review}
      compact={compact}
    />
  );
  const batches = (target: Project, only?: BatchAction) => (
    <BatchControls
      key={JSON.stringify([target.id, filters])}
      state={state}
      projectId={target.id}
      runtimes={runtimes}
      visible={filtering ? visibleIds : undefined}
      busy={busy}
      only={only}
      execute={(action, ids) => executeBatch(target.id, action, ids)}
    />
  );
  const collapse = (collapsed: boolean) =>
    void run(async () => {
      for (const p of projects)
        if (!!p.collapsed !== collapsed) await call('projects.update', { id: p.id, collapsed });
      if (!collapsed) setSections({});
    });
  const reorder = (id: string, targetId: string, after: boolean) =>
    void run(() => call('processes.move', { id, targetId, after }));
  const renderRow = (p: ProcessDefinition) => (
    <ProcessRow
      key={p.id}
      process={p}
      runtime={runtimes.get(p.id)}
      processes={state.processes}
      visibleProcesses={visibleProcesses}
      selected={selected === p.id}
      trusted={state.trusted[p.id]}
      busy={busy}
      select={select}
      reorder={reorder}
      menu={(x, y) => setModal({ type: 'actions', process: p, x, y })}
      toggleFavorite={() => void run(() => call('processes.organize', { id: p.id, favorite: !p.favorite }))}
      controls={controls(p, true)}
      chips={chips(p, 2)}
    />
  );
  return {
    ready: true as const,
    state,
    language,
    t,
    workspaceId,
    layout,
    palette,
    setPalette,
    error,
    setError,
    notifications,
    showNotices,
    setShowNotices,
    unread,
    focused,
    compact,
    openSource,
    paletteActions,
    sidebarProps: {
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
    },
    mainPane: {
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
    },
    dialogs: {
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
    }
  };
}
export type WorkspaceModel = Extract<ReturnType<typeof useWorkspaceModel>, { ready: true }>;
