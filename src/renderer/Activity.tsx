import { useT } from './language';
import { useEffect, useState } from 'react';
import type { ActivityRow, AppState } from '../shared/types';
import { call, memory } from './api';
import { Icon } from './icons';
import { ModalFrame } from './ModalFrame';
import { portUrl } from './ports';

export function Activity({ error, run, state, open }: {
  error: (e: unknown) => void; run: (action: () => Promise<unknown>) => Promise<unknown>;
  state: AppState; open: (id: string) => void;
}) {
  const t = useT();
  const [rows, setRows] = useState<ActivityRow[]>();
  const [mode, setMode] = useState<'Tree' | 'List' | 'Ports'>('Tree');
  const [filter, setFilter] = useState('');
  const [kill, setKill] = useState<ActivityRow>();
  const [copied, setCopied] = useState('');
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(''), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    let alive = true, pending = false;
    const load = async () => {
      if (pending) return;
      pending = true;
      try { const next = await call<ActivityRow[]>('activity'); if (alive) setRows(next); }
      catch (e) { if (alive) error(e); }
      finally { pending = false; }
    };
    void load();
    const timer = setInterval(load, 3000);
    return () => { alive = false; clearInterval(timer); };
  }, [error]);
  const waiting = rows?.length && rows.every(row => row.cpuAvailable === false);
  const q = filter.trim().toLowerCase();
  const projects = new Map(state.projects.map(p => [p.id, p.name]));
  const names = new Map(state.processes.map(p => [p.id, projects.get(p.projectId)]));
  const urls = new Map(state.runtimes.map(r => [r.id, r.localUrl]));
  const data = (rows || []).map(row => {
    const name = names.get(row.processId || '') || '';
    const text = [name, row.processName, row.command, row.pid].join(' ').toLowerCase();
    return { row, name, text };
  });
  const shown = data.filter(({ row, text }) => text.includes(q) || row.ports.some(p => p.includes(q)));
  if (mode === 'List') shown.sort((a, b) => waiting ? b.row.memory - a.row.memory : b.row.cpu - a.row.cpu);
  const ports = data.flatMap(({ row, name, text }) => [...new Set(row.ports)].map(address => {
    const url = portUrl(address, urls.get(row.processId || ''));
    return { name, row, address, url, text: [text, address, url].join(' ').toLowerCase(), port: Number(address.split(':').at(-1)) };
  })).sort((a, b) => a.port - b.port);
  const matches = ports.filter(p => p.text.includes(q));
  const processLink = (row: ActivityRow) => <button className="text-button" disabled={!row.processId}
    onClick={() => row.processId && open(row.processId)}>{row.processName}</button>;
  return <div className="activity-view">
    <div className="activity-heading"><h1>{t("Activity monitor")}</h1><span className="live-label"><span className="connection-dot"/>{t("All workspaces · 3s")}</span></div>
    <div className="stats-grid">
      <div className="stat-card"><Icon name="activity"/><strong>{rows?.length ?? '—'}</strong><span>{t("Processes & children")}</span></div>
      <div className="stat-card"><Icon name="activity"/><strong>{waiting || !rows ? '—' : rows.reduce((n, r) => n + r.cpu, 0).toFixed(1) + '%'}</strong><span>{t("CPU usage")}</span></div>
      <div className="stat-card"><Icon name="grid"/><strong>{rows ? memory(rows.reduce((n, r) => n + r.memory, 0)) : '—'}</strong><span>{t("Memory usage")}</span></div>
    </div>
    <div className="activity-filters">
      <div className="sidebar-filter"><Icon name="search" size={15}/><input aria-label={t("Search activity")} placeholder={t("Project, process, PID or port")} value={filter} onChange={e => setFilter(e.target.value)}/></div>
      <div className="spacer"/>
      <div className="scope-switch">{(['Tree', 'List', 'Ports'] as const).map(value =>
        <button key={value} aria-pressed={mode === value} onClick={() => setMode(value)}>{t(value)}{value === 'Ports' && <b>{matches.length}</b>}</button>)}</div>
    </div>
    <div className="activity-table-wrap">
      {mode === 'Ports' ? <table className="activity-table port-table">
        <thead><tr><th>{t("Port")}</th><th>{t("Project / process")}</th><th>PID</th><th>URL</th><th/></tr></thead>
        <tbody>{matches.map(({ name, row, address, url, port }) => {
          const key = row.pid + '-' + address;
          return <tr key={key}>
            <td><strong>{port}</strong><code title={address}>{address}</code></td>
            <td>{processLink(row)}<code>{name}</code></td><td>{row.pid}</td>
            <td>{url ? <button className="text-button" onClick={() => void call('link.open', { url }).catch(error)}>
              <Icon name="external" size={14}/>{url}</button> : address}</td>
            <td><button className="text-button" aria-label={t('Copy') + ' ' + (url || address)}
              onClick={() => void call('clipboard.write', { text: url || address }).then(() => setCopied(key)).catch(error)}>
              {copied === key ? t("Copied") : <><Icon name="copy" size={14}/>{t("Copy")}</>}</button></td>
          </tr>;
        })}</tbody>
      </table> : <table className="activity-table process-table">
        <thead><tr><th>{t("Process")}</th><th>PID</th><th>CPU</th><th>{t("Memory")}</th><th>{t("Ports")}</th><th/></tr></thead>
        <tbody>{shown.map(({ row, name }) => <tr key={row.pid}>
          <td style={{ paddingLeft: 18 + (mode === 'Tree' ? (row.depth || 0) * 16 : 0) }}>
            {row.depth ? <strong>↳ {row.command.split(' ')[0].split('/').at(-1)}</strong> : processLink(row)}
            <code title={row.command}>{name} · {row.command}</code>{!row.owned && <span className="review-label">{t("Adopted")}</span>}
          </td>
          <td>{row.pid}</td><td>{row.cpuAvailable === false ? '—' : row.cpu.toFixed(1) + '%'}</td><td>{memory(row.memory)}</td>
          <td>{row.ports.join(', ') || '—'}</td>
          <td><button className="icon-button danger-text" disabled={!row.owned} aria-label={t('Kill process') + ' ' + row.pid} onClick={() => setKill(row)}><Icon name="stop" size={14}/></button></td>
        </tr>)}</tbody>
      </table>}
      {!(mode === 'Ports' ? matches : shown).length && <div className="empty-processes" role="status">
        {!rows ? t("Loading activity…") : q ? t("No matches") : mode === 'Ports' ? t("No listening TCP ports detected") : t("No active processes")}
      </div>}
    </div>
    {kill && <ModalFrame title={t("Kill process?")} close={() => setKill(undefined)}><div className="dialog-body"><p>{t('Terminate PID {pid} and its children?', { pid: kill.pid })}</p><pre>{kill.command}</pre><p className="hint">{t("An enabled auto-restart policy may restart a command after killing a child.")}</p></div><div className="dialog-footer"><button className="button" onClick={() => setKill(undefined)}>{t("Cancel")}</button><button className="button danger" onClick={() => void run(async () => { await call('production.confirm', { method: 'activity.kill', args: { pid: kill.pid } }); setKill(undefined); })}>{t("Kill process")}</button></div></ModalFrame>}
  </div>;
}
