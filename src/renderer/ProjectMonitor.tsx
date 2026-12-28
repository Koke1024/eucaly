import { logLocation } from '../shared/launch';
import { useT } from './language';
import { diagnostic } from '../shared/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProcessDefinition, Project } from '../shared/types';
import { mergeLogs, severity, type LogLine, type LogUpdate, type RunList, type RunRecord } from '../shared/monitor';
import { call } from './api';
import { Icon } from './icons';

export type MonitorView = 'logs' | 'history';
type Sources = Map<string, string>;
type Props = {
  project: Project; processes: ProcessDefinition[]; view: MonitorView; switchView: (v: MonitorView) => void;
  open: (id: string) => void; back: () => void; error: (e: unknown) => void;
};

export function ProjectMonitor({ project, processes, view, switchView, open, back, error }: Props) {
  const t = useT();
  const [source, setSource] = useState('');
  const [query, setQuery] = useState('');
  const sources = useMemo(() => new Map(processes.filter(p => p.projectId === project.id && p.kind === 'command')
    .map(p => [p.id, p.name])), [processes, project.id]);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focus = () => { search.current?.focus(); search.current?.select(); };
    window.addEventListener('eucaly:find', focus);
    return () => window.removeEventListener('eucaly:find', focus);
  }, []);
  const common = { projectId: project.id, source: sources.has(source) ? source : '', sources, query: view === 'logs' ? query : query.trim().toLowerCase(), open, error };
  return <div className="project-monitor">
    <div className="project-toolbar">
      <button className="icon-button back-button" aria-label={t("Back to workspace")} onClick={back}><Icon name="arrow" size={16}/></button>
      <div className="breadcrumbs"><button className="truncate" onClick={() => open(project.id)}>{project.name}</button></div>
      <div className="scope-switch" role="group" aria-label={t("Project monitor")}>
        <button aria-pressed={view === 'logs'} onClick={() => switchView('logs')}><Icon name="logs" size={15}/>{t("Logs")}</button>
        <button aria-pressed={view === 'history'} onClick={() => switchView('history')}><Icon name="clock" size={15}/>{t("History")}</button>
      </div>
    </div>
    <div className="monitor-filters">
      <select aria-label={t("Command source")} value={common.source} onChange={e => setSource(e.target.value)}>
        <option value="">{t("All commands")}</option>
        {[...sources].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <div className="sidebar-filter"><Icon name="search" size={14}/>
        <input ref={search} type="search" aria-label={t("Search monitor")} placeholder={view === 'logs' ? t("Search output or command") : t("Search command, status or PID")}
          value={query} onChange={e => setQuery(e.target.value)}/>
      </div>
    </div>
    {view === 'logs' ? <LogView {...common}/> : <HistoryView {...common}/>}
  </div>;
}

type ViewProps = Pick<Props, 'open' | 'error'> & { projectId: string; sources: Sources; query: string; source: string };
const pad = (n: number) => String(n).padStart(2, '0');
function clock(time: number) {
  const d = new Date(time);
  return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '.' + String(d.getMilliseconds()).padStart(3, '0');
}
const colors = ['#8dd9b8', '#98c6f5', '#d7affd', '#edbf91', '#83d0db', '#eea0bd'];

function LogView({ projectId, sources, query, source, open, error }: ViewProps) {
  const t = useT();
  const [lines, setLines] = useState<LogLine[]>();
  const [level, setLevel] = useState('all');
  const [follow, setFollow] = useState(true);
  const [copied, setCopied] = useState(false);
  const key = 'log-keywords.' + projectId;
  const [keywords, setKeywords] = useState(() => localStorage.getItem(key) || '');
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let after = 0, disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const next = await call<LogUpdate>('logs.list', { projectId, after });
        if (disposed) return;
        if (next.reset || next.cursor !== after) setLines(old => mergeLogs(old || [], next));
        after = next.cursor;
      } catch (e) { if (!disposed) error(e); return; }
      if (!disposed) timer = setTimeout(load, 600);
    };
    void load();
    return () => { disposed = true; clearTimeout(timer); };
  }, [projectId, error]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  const pattern = useMemo(() => {
    const words = keywords.split(/[,，]/).map(word => word.trim()).filter(Boolean)
      .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return words.length ? new RegExp('(' + words.join('|') + ')', 'ig') : undefined;
  }, [keywords]);
  const [regex, setRegex] = useState(false);
  const [sensitive, setSensitive] = useState(false);
  const [exclude, setExclude] = useState('');
  const [matches, setMatches] = useState<Set<number>>();
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setInvalid(false); setMatches(undefined);
    if (!regex) return;
    const worker = new Worker(new URL('./log-filter.worker.ts', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => { worker.terminate(); setInvalid(true); }, 450);
    worker.onmessage = ({ data }) => { clearTimeout(timer); if (data) setMatches(new Set(data)); else setInvalid(true); worker.terminate(); };
    worker.postMessage({ query, exclude, sensitive, items: (lines || []).map(line => [line.id, line.text, sources.get(line.source) ?? '']) });
    return () => { clearTimeout(timer); worker.terminate(); };
  }, [lines, regex, sensitive, query, exclude, sources]);
  const filtered = useMemo(() => (lines || []).flatMap(line => {
    const name = sources.get(line.source);
    if (!name || (source && line.source !== source)) return [];
    const norm = (s: string) => sensitive ? s : s.toLowerCase();
    const text = norm(name + ' ' + line.text);
    if (regex ? !matches?.has(line.id) : !text.includes(norm(query)) || (exclude && text.includes(norm(exclude)))) return [];
    return [{ line, name, kind: severity(line.text), location: logLocation(line.text) }];
  }), [lines, sources, source, query, exclude, sensitive, regex, matches]);
  const shown = level === 'all' ? filtered : filtered.filter(item => item.kind === level);
  useEffect(() => {
    const el = scroll.current;
    if (el && follow) el.scrollTop = el.scrollHeight;
  }, [follow, lines, query, source, level, keywords]);
  const plainText = () => shown.map(({ line, name }) => clock(line.time) + ' [' + name + '] ' + line.text).join('\n');
  const [saving, setSaving] = useState(false);
  const exportLogs = async (format: string) => {
    const text = format === 'json' ? JSON.stringify(shown.map(({ line, name, kind }) => ({
      time: new Date(line.time).toISOString(), source: line.source, name, level: kind, text: line.text
    })), null, 2) : plainText();
    setSaving(true);
    try { await call('logs.export', { format, text }); }
    catch (e) { error(e); }
    finally { setSaving(false); }
  };
  const copy = () => {
    void call('clipboard.write', { text: plainText() }).then(() => setCopied(true)).catch(error);
  };
  const palette = new Map([...sources.keys()].map((id, i) => [id, colors[i % colors.length]]));
  return <>
    <div className="monitor-controls">
      <div className="scope-switch" role="group" aria-label={t("Severity")}>
        {['all', 'error', 'warn'].map(value => <button key={value} className={value} onClick={() => setLevel(value)} aria-pressed={value === level}>
          {value === 'all' ? t('All') : value.toUpperCase()}<b>{value === 'all' ? filtered.length : filtered.filter(row => row.kind === value).length}</b>
        </button>)}
      </div>
      <button className="button" aria-pressed={regex} aria-label={t('Regular expression')} title={t('Regular expression')} onClick={() => setRegex(!regex)}>.*</button>
      <button className="button" aria-pressed={sensitive} aria-label={t('Match case')} title={t('Match case')} onClick={() => setSensitive(!sensitive)}>Aa</button>
      <input aria-label={t('Exclude')} placeholder={t('Exclude')} maxLength={240} value={exclude} onChange={e => setExclude(e.target.value)}/>
      {invalid && <span role="alert" className="danger-text">{t('Invalid or slow expression.')}</span>}
      <input aria-label={t("Highlight keywords")} placeholder={t("Highlight words, comma separated")} maxLength={120}
        value={keywords} onChange={e => { setKeywords(e.target.value); localStorage.setItem(key, e.target.value); }}/>
      <button className="button" disabled={!shown.length} onClick={copy}><Icon name="copy" size={14}/>{copied ? t("Copied") : t("Copy")}</button>
      <select className="log-export" aria-label={t('Export filtered logs')} value="" disabled={!shown.length || saving}
        onChange={e => void exportLogs(e.target.value)}>
        <option value="" disabled>{t('Export')}</option><option value="txt">{t('Text')} (.txt)</option><option value="json">JSON</option>
      </select>
      <button className="button" aria-pressed={follow} onClick={() => setFollow(!follow)}><Icon name="down" size={13}/>{follow ? t("Following") : t("Follow")}</button>
    </div>
    <div ref={scroll} className="log-stream" role="region" aria-label={t("Combined log")} tabIndex={0}
      onScroll={e => { const el = e.currentTarget; if (follow && el.scrollTop + el.clientHeight < el.scrollHeight - 6) setFollow(false); }}>
      {shown.map(({ line, kind, name, location }) => <div key={line.id} className={'log-line ' + kind}>
        <time title={new Date(line.time).toLocaleString(document.documentElement.lang)}>{clock(line.time)}</time>
        <button className="truncate" title={name} style={{ color: palette.get(line.source) }} onClick={() => open(line.source)}>{name}</button>
        <span>{pattern ? line.text.split(pattern).map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part) : line.text}{location && <button className="log-location" title={t('Open {file} in editor', { file: location.label })} onClick={() => void call('file.open', { projectId, path: location.path, line: location.line }).catch(error)}><Icon name="external" size={12}/>{location.label}</button>}</span>
      </div>)}
      {!shown.length && <div className="empty-processes" role="status">{!lines ? t("Loading logs…") : !lines.length ? t("No command output this session") : t("No matching lines")}</div>}
    </div>
  </>;
}

function duration(run: RunRecord, now: number) {
  if (run.status === 'interrupted') return '—';
  const ms = Math.max(0, (run.endedAt ?? now) - run.startedAt);
  if (ms < 1000) return ms + ' ms';
  const seconds = Math.floor(ms / 1000);
  return pad(Math.floor(seconds / 3600)) + ':' + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60);
}
const triggers = { start: 'Start', restart: 'Restart', watch: 'File change', auto: 'Auto-restart' } as const;

function HistoryView({ projectId, sources, query, source, open, error }: ViewProps) {
  const t = useT();
  const [data, setData] = useState<RunList>();
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const next = await call<RunList>('history.list', { projectId });
        if (!disposed) setData(next);
      } catch (e) { if (!disposed) error(e); return; }
      if (!disposed) timer = setTimeout(load, 1000);
    };
    void load();
    return () => { disposed = true; clearTimeout(timer); };
  }, [projectId, error]);
  const shown = (data?.runs || []).filter(r => (!source || source === r.source)
    && [r.name, r.pid, r.status, r.exitCode, triggers[r.trigger], t(r.status), t(triggers[r.trigger])].join(' ').toLowerCase().includes(query));
  const now = Date.now();
  return <>
    {data?.warning && <p className="config-warning" role="alert">{diagnostic(t, data.warning)}</p>}
    <div className="history-wrap">
      <table className="history-table">
        <thead><tr><th>{t("Started")}</th><th>{t("Command")}</th><th>{t("Status")}</th><th>{t("Duration")}</th><th>{t("Exit code")}</th><th>{t("Restarts")}</th></tr></thead>
        <tbody>{shown.map((run, index) => {
          const d = new Date(run.startedAt);
          return <tr key={run.source + '-' + run.startedAt + '-' + index}>
            <td>{d.getFullYear()}-{pad(d.getMonth() + 1)}-{pad(d.getDate())}<small>{clock(run.startedAt).slice(0, 8)}</small></td>
            <td>{sources.has(run.source) ? <button className="text-button" onClick={() => open(run.source)}>{run.name}</button> : run.name}
              <small>{t(triggers[run.trigger])}{run.pid && ' · PID ' + run.pid}</small></td>
            <td><span className={'status-pill ' + run.status}>{t(run.status)}</span></td>
            <td>{duration(run, now)}</td><td>{run.exitCode ?? '—'}</td><td>{run.restarts}</td>
          </tr>;
        })}</tbody>
      </table>
      {!shown.length && <div className="empty-processes" role="status">{!data ? t("Loading history…") : data.runs.length ? t("No matching runs") : t("No command runs yet")}</div>}
    </div>
  </>;
}
