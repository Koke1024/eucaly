import { useT } from './language';
import { useEffect, useState } from 'react';
import { Icon } from './icons';
import { isActive } from './filters';
import type { ProcessDefinition, RuntimeView } from '../shared/types';

export function useSidebar(t: ReturnType<typeof useT>) {
  const [hidden, setHidden] = useState(() => localStorage.getItem('sidebar.hidden') === 'true');
  const [width, setWidth] = useState(() => Number(localStorage.getItem('sidebar.width')) || 266);
  const [viewport, setViewport] = useState(window.innerWidth);
  useEffect(() => {
    const resize = () => setViewport(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => { localStorage.setItem('sidebar.hidden', String(hidden)); }, [hidden]);
  useEffect(() => { localStorage.setItem('sidebar.width', String(width)); }, [width]);
  const min = 212, max = Math.max(min, Math.min(viewport - 595, 480));
  const clamp = (value: number) => Math.min(max, Math.max(min, Math.round(value)));
  const actual = clamp(width);
  const handle = <div className="resize-sidebar" role="separator" tabIndex={0} aria-label={t("Sidebar width")} aria-orientation="vertical"
    aria-valuenow={actual} aria-valuemin={min} aria-valuemax={max}
    onPointerDown={e => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) setWidth(clamp(e.clientX)); }}
    onDoubleClick={() => setWidth(266)}
    onKeyDown={e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault(); setWidth(clamp(actual + (e.key === 'ArrowLeft' ? -12 : 12)));
    }}/>;
  return { hidden, setHidden, width: actual, handle };
}

export type ProcessControlsProps = {
  process: ProcessDefinition; runtime?: RuntimeView; trusted: boolean; busy: boolean;
  operate: (id: string, action: string) => void; review: (p: ProcessDefinition) => void;
};

export function ProcessControls({ process: p, runtime, trusted, busy, operate, review, compact = false }: ProcessControlsProps & { compact?: boolean }) {
  const t = useT();
  if (runtime?.status === 'adopted') return <span className="readonly-label" title={t("Recovered without a terminal connection")}>{t("Read only")}</span>;
  const active = isActive(runtime?.status);
  const needsReview = !active && !trusted;
  if (needsReview && p.removedFromConfig) return <span className="readonly-label">{t("Removed")}</span>;
  const label = active ? t("Stop") : needsReview ? t("Review") : t("Start");
  return <>
    {trusted && (active || !compact) && <button className={compact ? 'icon-button' : 'button subtle'} disabled={busy}
      aria-label={compact ? t('{action} {name}', { action: t('Restart'), name: p.name }) : t("Restart")} title={t('{action} {name}', { action: t('Restart'), name: p.name })}
      onClick={() => operate(p.id, 'restart')}><Icon name="restart" size={15}/>{!compact && t("Restart")}</button>}
    <button className={compact ? `icon-button ${active ? 'danger-text' : 'accent'}` : `button ${active ? 'stop-button' : 'primary'}`}
      aria-label={compact ? t('{action} {name}', { action: label, name: p.name }) : label} title={t('{action} {name}', { action: label, name: p.name })} disabled={busy}
      onClick={() => needsReview ? review(p) : operate(p.id, active ? 'stop' : 'start')}>
      <Icon name={active ? 'stop' : needsReview ? 'shield' : 'play'} size={15}/>{!compact && label}
    </button>
  </>;
}
