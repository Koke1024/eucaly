import { useEffect, useState } from 'react';
import type { AppState, RuntimeView } from '../shared/types';
import type { ResourceSample } from '../shared/monitor';
import { call, memory } from './api';
import { Icon } from './icons';
import { useT } from './language';
import { isActive } from './filters';

export function ErrorCount({ count }: { count?: number }) {
  const t = useT();
  if (!count) return null;
  const label = t('{count} unread errors', { count });
  return <span className="error-count" title={label} aria-label={label}>{count > 99 ? '99+' : count}</span>;
}

function Chart({ samples, metric }: { samples: ResourceSample[]; metric: 'cpu' | 'memory' }) {
  const t = useT();
  const fmt = (n?: number) => n == null ? '—' : metric === 'cpu' ? n.toFixed(1) + '%' : memory(n);
  const label = metric === 'cpu' ? t('CPU usage') : t('Memory');
  const peak = Math.max(0, ...samples.map(s => s[metric] ?? 0));
  const points = samples.map(s => {
    const start = samples[0].time, end = samples.at(-1)!.time;
    const x = end > start ? 2 + (s.time - start) * 396 / (end - start) : 398;
    const y = 80 - 72 * (s[metric] ?? 0) / (peak || 1);
    return { x, y, value: s[metric], time: s.time };
  });
  const time = (n: number) => new Date(n).toLocaleTimeString(document.documentElement.lang);
  const current = fmt(samples.at(-1)?.[metric]);
  return <section className={'metric ' + metric}>
    <header><h3>{label}</h3><strong>{current}</strong><small>{t('Peak')} {fmt(samples.some(s => s[metric] != null) ? peak : undefined)}</small></header>
    <svg viewBox="0 0 400 86" role="img" aria-label={label + ' · ' + current} preserveAspectRatio="none">
      {[8,44,80].map(y => <path key={y} d={'M0 ' + y + 'H400'} stroke="var(--line)" strokeDasharray="4 4"/>)}
      <path stroke="currentColor" fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke"
        d={points.map((p, i) => p.value == null ? '' : (points[i-1]?.value == null ? 'M' : 'L') + p.x + ' ' + p.y).join(' ')}/>
      {points.map((p,i) => p.value == null ? null : <circle key={i} cx={p.x} cy={p.y} r={i === points.length - 1 ? 2.6 : 1.2} fill="currentColor"><title>{time(p.time) + ' · ' + fmt(p.value)}</title></circle>)}
    </svg>
    <footer><span>{samples.length ? time(samples[0].time) : t('Collecting samples…')}</span><span>{samples.length ? time(samples.at(-1)!.time) : ''}</span></footer>
  </section>;
}

type Props = { state: AppState; runtimes: Map<string, RuntimeView>; open: (workspace: string, id: string) => void };
export function Dashboard({ state, runtimes, open, error }: Props & { error: (e: unknown) => void }) {
  const t = useT();
  const [selected, select] = useState('');
  const [data, setData] = useState<Record<string, ResourceSample[]>>({});
  useEffect(() => {
    let alive = true;
    const load = () => void call<typeof data>('resources.list').then(next => { if (alive) setData(next); }).catch(error);
    load();
    const timer = setInterval(load, 2500);
    return () => { alive = false; clearInterval(timer); };
  }, [error]);
  const byProject = state.projects.map(project => {
    const group = state.processes.filter(p => p.projectId === project.id).map(p => runtimes.get(p.id)!);
    const running = group.filter(r => isActive(r.status));
    const issues = group.filter(r => r.health === 'unhealthy' || r.status === 'failed' || r.status === 'exhausted');
    const workspace = state.workspaces.find(w => w.id === project.workspaceId)?.name;
    return { project, workspace, group, running, issues };
  });
  const projectId = state.projects.some(p => p.id === selected) ? selected : '';
  const series = projectId ? [data[projectId] ?? []] : state.projects.map(p => data[p.id] ?? []);
  const combined = new Map<number, ResourceSample>();
  for (const samples of series) for (const { time, cpu, memory } of samples) {
    const sum = combined.get(time) ?? { time, cpu: 0, memory: 0 };
    sum.memory += memory;
    sum.cpu = cpu == null || sum.cpu == null ? undefined : sum.cpu + cpu;
    combined.set(time, sum);
  }
  const samples = [...combined.values()].sort((a,b) => a.time - b.time).slice(-120);
  return <div className="dashboard">
    <header><h1>{t('Dashboard')}</h1>
      <select aria-label={t('Chart scope')} value={projectId} onChange={e => select(e.target.value)}>
        <option value="">{t('All projects')}</option>
        {byProject.map(({ project, workspace }) => <option key={project.id} value={project.id}>{workspace} / {project.name}</option>)}
      </select>
    </header>
    <div className="charts"><Chart samples={samples} metric="cpu"/><Chart samples={samples} metric="memory"/></div>
    <h2>{t('All projects')} · {byProject.length}</h2>
    {byProject.map(({ project: p, workspace, running, group, issues }) => <button className="dash-row" key={p.id} onClick={() => open(p.workspaceId, p.id)}>
      <span className={'status-dot ' + (issues.length || p.configError ? 'failed' : running.length ? 'running' : 'stopped')}/>
      <span className="truncate"><strong>{p.name}</strong><small>{workspace}{p.environment && p.environment !== 'default' && ' · ' + t(p.environment)}</small></span>
      <span>{t('{count} running', { count: running.length })} / {group.length}</span>
      <span className="unhealthy">{p.configError ? t('Config error') : issues.length ? t('{count} issues', { count: issues.length }) : null}</span>
      <ErrorCount count={group.reduce((n, r) => n + (r.unreadErrors ?? 0), 0)}/>
      <div className="spacer"/><span>{memory(running.reduce((n, r) => n + (r.memory ?? 0), 0))}</span><Icon name="chevron" size={16}/>
    </button>)}
  </div>;
}

export function Compact({ state, runtimes, open, exit, error }: Props & { exit: () => void; error: string }) {
  const t = useT();
  const [top, setTop] = useState(false);
  const [pinError, setPinError] = useState('');
  const items = state.processes.filter(p => isActive(runtimes.get(p.id)?.status));
  return <main className="compact-view">
    <header><Icon name="leaf"/><strong>{t('{count} running', { count: items.length })}</strong>
      <button className="icon-button" aria-label={t('Always on top')} title={t('Always on top')} aria-pressed={top}
        onClick={() => void call<boolean>('window.top',{enabled:!top}).then(v => { setTop(v);setPinError(''); }).catch(e => setPinError(e.message))}><Icon name="pin" size={15}/></button>
      <button className="button" onClick={exit} title="Esc"><Icon name="singlePane" size={15}/>{t('Exit compact mode')}</button>
    </header>
    {(error || pinError) && <p className="danger-text" role="alert">{error || pinError}</p>}
    {items.map(p => {
      const project = state.projects.find(pr => pr.id === p.projectId)!;
      const r = runtimes.get(p.id)!;
      return <button className="dash-row" key={p.id} onClick={() => open(project.workspaceId, p.id)}>
        <span className={'status-dot ' + r.status}/><span className="truncate"><strong>{p.name}</strong><small>{project.name}</small></span>
        <ErrorCount count={r.unreadErrors}/><span className={r.health}>{t(r.health ?? r.status)}</span>
        <span>{r.memory == null ? '—' : memory(r.memory)}</span>
      </button>;
    })}
  </main>;
}
