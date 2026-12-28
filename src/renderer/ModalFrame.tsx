import { useT } from './language';
import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './icons';

export function ModalFrame({ title, children, close, wide = false, position }: { title: string; children: ReactNode; close: () => void; wide?: boolean; position?: { x: number; y: number } }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const el = ref.current!;
    const place = () => {
      if (!position) return;
      const { width, height } = el.getBoundingClientRect();
      el.style.left = Math.max(8, Math.min(position.x, window.innerWidth - width - 8)) + 'px';
      el.style.top = Math.max(8, Math.min(position.y, window.innerHeight - height - 8)) + 'px';
    };
    const observer = position && new ResizeObserver(place);
    observer?.observe(el);
    if (position) { place(); window.addEventListener('resize', place); }
    const initial = el.querySelector<HTMLElement>('.quick-tags #command-tag-input, .palette-search input, .row-menu button, .scope-switch button')
      ?? el.querySelector<HTMLElement>('input:enabled,textarea:enabled,select:enabled')
      ?? el.querySelector<HTMLElement>('button:enabled');
    initial?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key !== 'Tab') return;
      const fields = Array.from(el.querySelectorAll<HTMLElement>('input:enabled,button:enabled,select:enabled,textarea:enabled,[tabindex="0"]'));
      const first = fields[0], last = fields.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', handler);
    return () => { observer?.disconnect(); window.removeEventListener('resize', place); document.removeEventListener('keydown', handler); previous?.focus(); };
  }, []);
  return <div className={position ? "modal-backdrop menu-backdrop" : "modal-backdrop"} onMouseDown={e => { if (e.target === e.currentTarget) close(); }}><div ref={ref} style={position && { left: Math.max(8, Math.min(position.x, window.innerWidth - 232)), top: Math.max(8, Math.min(position.y, window.innerHeight - 400)) }} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}><div className="modal-heading"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label={t("Close dialog")}><Icon name="close"/></button></div>{children}</div></div>;
}
