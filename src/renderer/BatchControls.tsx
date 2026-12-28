import { useT } from './language';
import { useState } from 'react';
import { batchActions, canBatch, type BatchAction } from '../shared/batch';
import type { AppState, RuntimeView } from '../shared/types';
import { Icon } from './icons';

export const batchLabels: Record<BatchAction, import('../shared/i18n').Message> = {
  'start-all': 'Start all', 'start-auto': 'Start auto-start', 'stop-all': 'Stop all',
  'restart-running': 'Restart running', 'restart-all': 'Restart all'
};

export function BatchControls({ projectId, state, runtimes, visible, busy, only, execute }: {
  projectId: string; state: AppState; runtimes: Map<string, RuntimeView>; visible?: Set<string>;
  busy: boolean; only?: BatchAction; execute: (action: BatchAction, ids: string[]) => void;
}) {
  const t = useT();
  const [whole, setWhole] = useState(false);
  const all = state.processes.filter(p => p.projectId === projectId && p.kind === 'command');
  const matches = visible ? all.filter(p => visible.has(p.id)) : all;
  const scope = whole ? all : matches;
  const environment = state.projects.find(p => p.id === projectId)?.environment;
  const adopted = scope.filter(p => runtimes.get(p.id)?.status === 'adopted').length;
  const untrusted = scope.filter(p => !state.trusted[p.id] && runtimes.get(p.id)?.status !== 'adopted').length;
  const hidden = scope.length - matches.length;
  const actions = only ? [only] : batchActions;
  return <div className="batch-controls">
    <div className="batch-scope">
      {environment && environment !== 'default' && only !== 'stop-all' && <strong>{t('Active environment')} · {t(environment)}</strong>}
      {visible ? <div className="scope-switch" role="group" aria-label={t("Command scope")}>
        <button aria-pressed={!whole} onClick={() => setWhole(false)}>{t("Matching")} <b>{matches.length}</b></button>
        <button aria-pressed={whole} onClick={() => setWhole(true)}>{t("Entire project")} <b>{all.length}</b></button>
      </div> : <span>{t(all.length === 1 ? '{count} project command' : '{count} project commands', { count: all.length })}</span>}
      {hidden > 0 && <strong>{t('{count} hidden by filters', { count: hidden })}</strong>}
      {adopted > 0 && <span>{t('{count} read-only', { count: adopted })}</span>}
      {untrusted > 0 && only !== 'stop-all' && <span>{t('{count} awaiting approval', { count: untrusted })}</span>}
    </div>
    <div className="overview-actions">
      {actions.map(action => {
        const targets = scope.filter(p => canBatch(action, p, runtimes.get(p.id), state.trusted[p.id]));
        const outside = visible ? targets.filter(p => !visible.has(p.id)).length : 0;
        const restart = action.startsWith('restart');
        const stop = action === 'stop-all';
        const matching = { 'start-all': 'Start matching', 'stop-all': 'Stop matching', 'restart-all': 'Restart matching' } as const;
        const label = visible && !whole && (action === 'start-all' || action === 'stop-all' || action === 'restart-all')
          ? t(matching[action]) : t(batchLabels[action]);
        return <button key={action} data-batch={action} className={`button ${stop ? 'stop-button' : action === 'start-all' ? 'primary' : ''}`}
          disabled={busy || !targets.length} onClick={() => execute(action, targets.map(p => p.id))}>
          <Icon name={restart ? 'restart' : stop ? 'stop' : 'play'} size={14}/>{label}
          <b>{targets.length}</b>{outside > 0 && <span>{t('({count} hidden)', { count: outside })}</span>}
        </button>;
      })}
    </div>
    {(!only || only === 'restart-all') && scope.some(p => canBatch('start-all', p, runtimes.get(p.id), state.trusted[p.id])) &&
      <p className="batch-note">{t(visible && !whole ? 'Restart matching also starts stopped commands.' : 'Restart all also starts stopped commands.')}</p>}
  </div>;
}
