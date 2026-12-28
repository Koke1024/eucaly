import { useEffect, useState } from 'react';
import { diagnosticHint, type Diagnostics } from '../shared/diagnostics';
import type { AppState, ProcessDefinition } from '../shared/types';
import { diagnostic } from '../shared/i18n';
import { call } from './api';
import { ModalFrame } from './ModalFrame';
import { useT } from './language';

export function DiagnosticsDialog({ state, process, close, inspect }: { state: AppState; process: ProcessDefinition; close: () => void; inspect: (p: ProcessDefinition) => void }) {
  const t = useT();
  const [data, set] = useState<Diagnostics>();
  const [error, report] = useState('');
  const runtime = state.runtimes.find(r => r.id === process.id);
  const project = state.projects.find(p => p.id === process.projectId);
  const [reload, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    const update = () => void call<Diagnostics>('diagnostics', { id: process.id }).then(result => { if (active) { set(result); report(''); } }).catch(e => { if (active) report(e.message); });
    update();
    const timer = runtime?.pid && setInterval(update, 3000);
    return () => { active = false; if (timer) clearInterval(timer); };
  }, [process.id, reload, runtime?.pid]);
  const check = data?.check, samples = data?.samples ?? [];
  const reason = data?.reason || check?.problem;
  const output = data?.lines.join('\n') || '';
  const hint = diagnosticHint(data, runtime?.exitCode);
  const visited = new Set<string>();
  const tree = (p: ProcessDefinition, depth: number): React.ReactNode => {
    const r = state.runtimes.find(r => r.id === p.id);
    const deps = project?.services?.[p.id]?.dependencies ?? [];
    const repeat = visited.has(p.id);
    visited.add(p.id);
    const waiting = deps.some(id => !state.runtimes.some(x => x.id === id && x.pid && (!x.health || x.health === 'healthy')));
    return <li key={p.id}><button type="button" disabled={!depth} onClick={() => inspect(p)}>
      <span className={'status-dot ' + r?.status}/><strong>{p.name}</strong>
      <small className={r?.health}>{t(r?.health || r?.status || 'stopped')}{waiting && ' · ' + t('Waiting for dependencies')}</small>
    </button>
    {!repeat && !!deps.length && <ul>{deps.map(id => { const child = state.processes.find(c => c.id === id); return child && tree(child, depth+1); })}</ul>}</li>;
  };
  const clock = (value: number) => new Date(value).toLocaleTimeString(document.documentElement.lang);
  return <ModalFrame title={process.name + ' · ' + t('Diagnostics')} close={close} wide>
    <div className="dialog-body diagnostics">
      {error && <p role="alert">{diagnostic(t, error)}</p>}
      <ul className="dependency-tree">{tree(process, 0)}</ul>
      {runtime?.exitCode != null && <strong>{t('Exit code {code}', { code: runtime.exitCode })}</strong>}
      {reason && <p className="danger-text">{diagnostic(t, reason)}</p>}
      {hint && <p>{t('Possible cause')} · {t(hint)}</p>}
      {check && <dl>
        <dt>{t('Working directory')}</dt><dd>{check.directory}</dd>
        <dt>{t('Executable')}</dt><dd>{check.executable ?? (check.missing ? t('Executable not found: {file}', { file: check.missing }) : t('Shell or compound command'))}</dd>
        {check.port && <><dt>TCP {check.port}</dt><dd>{t(check.busy ? 'Port in use' : 'Available')}
          {check.owner && ' · ' + [check.owner.project, check.owner.name, 'PID ' + check.owner.pid].filter(Boolean).join(' / ')}</dd></>}
      </dl>}
      {!!samples.length && <details open><summary>{t('Health check')} · {t('{count} failures', { count: data!.failures })} · {t('Last success')} {data?.lastGood ? clock(data.lastGood) : '—'}</summary>
        <div className="sample-list">{[...samples].reverse().map((s,i) => <div key={i} className={s.ok ? 'healthy' : 'unhealthy'}>{clock(s.time)}　{t(s.ok ? 'healthy' : 'unhealthy')}　{s.ms} ms</div>)}</div>
      </details>}
      {output && <><h3>{t('Latest output')}</h3><pre>{output}</pre></>}
    </div>
    <div className="dialog-footer"><button className="button" onClick={() => refresh(v => v+1)}>{t('Check again')}</button></div>
  </ModalFrame>;
}
