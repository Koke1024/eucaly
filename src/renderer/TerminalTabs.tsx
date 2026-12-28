import { ModalFrame } from './ModalFrame';
import { ErrorCount } from './Dashboard';
import { useT } from './language';
import { useEffect, useRef, useState } from 'react';
import type { ProcessDefinition, Project, RuntimeView } from '../shared/types';
import { Icon } from './icons';
import { readLayout, clampRatio, type Layout } from './managed-ui';

export type Direction = 'right' | 'down';
type Split = { ids: string[]; direction: Direction };

export function useTerminalTabs(workspace: string, ready: boolean, processes: ProcessDefinition[], selected: string, change: (id: string) => void) {
  const key = 'tabs.' + workspace;
  const [stored, setStored] = useState(() => readLayout(key));
  useEffect(() => window.eucaly.onEvent(event => {
    if (event.type !== 'layoutChanged' || event.workspaceId !== workspace) return;
    const { selected: _, ...layout } = event.layout;
    setStored({ key, ...layout });
  }), [workspace, key]);
  const layout = stored.key === key ? stored : readLayout(key);
  const byId = new Map(processes.map(p => [p.id, p]));
  const active = byId.get(selected);
  const open = layout.open.filter(id => byId.has(id));
  if (active && !open.includes(selected)) open.push(selected);
  const pinned = layout.pinned.filter(id => open.includes(id));
  const savedSplit = layout.split?.ids.every(id => open.includes(id)) ? layout.split : undefined;
  const split = savedSplit?.ids.includes(selected) ? savedSplit : undefined;
  const tabs = open.map(id => byId.get(id)!);
  const panes = split ? split.ids.map(id => byId.get(id)!) : active ? [active] : [];
  const closed = (layout.closed || []).filter(id => byId.has(id) && !open.includes(id)).slice(0, 25);
  const current = { ...layout, open, pinned, closed, split: savedSplit };
  const save = (patch: Partial<Layout>) => setStored({ ...current, ...patch });
  const serialized = JSON.stringify(current);
  useEffect(() => {
    if (!ready || !workspace) return;
    if (JSON.stringify(stored) !== serialized) setStored(current);
    localStorage.setItem(key, serialized);
  }, [ready, key, serialized]);
  const select = (id: string) => {
    if (split && !split.ids.includes(id) && byId.has(id)) {
      save({ split: { ...split, ids: split.ids.map(old => old === selected ? id : old) } });
    }
    change(id);
  };
  const close = (id: string) => {
    if (pinned.includes(id)) return;
    save({ closed: [id, ...closed], open: open.filter(other => other !== id), split: savedSplit?.ids.includes(id) ? undefined : savedSplit });
    if (active && selected === id) {
      const i = tabs.indexOf(active);
      change(split?.ids.find(other => other !== id) ?? tabs[i + 1]?.id ?? tabs[i - 1]?.id ?? active.projectId);
    }
  };
  const divide = (id: string, direction: Direction) => {
    if (id !== selected && byId.has(id)) save({ open: [...new Set([...open, id])], split: { ids: [selected, id], direction } });
  };
  const pin = (id: string) => {
    const next = pinned.includes(id) ? pinned.filter(p => p !== id) : [...pinned, id];
    save({ pinned: next, open: [...next, ...open.filter(other => !next.includes(other))] });
  };
  const move = (id: string, to: number) => {
    const from = open.indexOf(id);
    if (from < 0 || to < 0 || to >= open.length || pinned.includes(id) !== pinned.includes(open[to])) return;
    const next = [...open];
    next.splice(from, 1); next.splice(to, 0, id);
    save({ open: next, pinned: next.filter(other => pinned.includes(other)) });
  };
  const closeOthers = (id: string) => {
    save({ open: open.filter(p => p === id || pinned.includes(p)), split: undefined,
      closed: [...open.filter(p => p !== id && !pinned.includes(p)).reverse(), ...closed] });
    change(id);
  };
  const reopen = () => { if (closed.length) { save({ open: [...open, closed[0]], closed: closed.slice(1) }); change(closed[0]); } };
  return { tabs, panes, split, reopen, closeOthers, closed, select, close, divide, pin, pinned, move, ratio: layout.ratio,
    resize: (ratio: number) => save({ ratio: clampRatio(ratio) }), setLayout: (split?: Split) => save({ split }) };
}

type Tabs = ReturnType<typeof useTerminalTabs>;
export function PinTab({ model, process }: { model: Tabs; process: ProcessDefinition }) {
  const t = useT();
  const fixed = model.pinned.includes(process.id);
  const label = t(fixed ? 'Unpin tab {name}' : 'Pin tab {name}', { name: process.name });
  return <button className="icon-button pin-tab" aria-pressed={fixed} title={label} aria-label={label}
    onClick={() => model.pin(process.id)}><Icon name="pin" size={13}/></button>;
}

export function PaneDivider({ model }: { model: Tabs }) {
  const t = useT();
  const down = model.split?.direction === 'down';
  return <div role="separator" className="pane-divider" tabIndex={0} aria-label={t('Resize panes')}
    aria-orientation={down ? 'horizontal' : 'vertical'} aria-valuemin={20} aria-valuemax={80} aria-valuenow={model.ratio}
    onPointerDown={e => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerMove={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const box = e.currentTarget.parentElement!.getBoundingClientRect();
      model.resize(100 * (down ? (e.clientY - box.top) / box.height : (e.clientX - box.left) / box.width));
    }}
    onDoubleClick={() => model.resize(50)}
    onKeyDown={e => {
      const keys = down ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
      if (keys.includes(e.key)) { e.preventDefault(); model.resize(model.ratio + (keys[0] === e.key ? -5 : 5)); }
      if (e.key === 'Home') model.resize(50);
    }}/>;
}

export function SplitButtons({ choose, disabled }: { choose: (direction: Direction) => void; disabled?: boolean }) {
  const t = useT();
  return <>{(['right', 'down'] as const).map(dir => <button key={dir} className="icon-button"
    aria-label={t(dir === 'right' ? 'Split right' : 'Split down')} title={disabled ? t("Add another process to split") : t(dir === 'right' ? 'Split right' : 'Split down')}
    disabled={disabled} onClick={() => choose(dir)}>
    <Icon name={dir === 'right' ? 'rightPane' : 'lowerPane'} size={16}/>
  </button>)}</>;
}

export function TerminalTabs({ model, runtimes, selected, projects, choose }: {
  model: ReturnType<typeof useTerminalTabs>; selected: string; projects: Project[];
  runtimes: Map<string, RuntimeView>; choose: (dir: Direction) => void;
}) {
  const t = useT();
  const { tabs, select, close, split, setLayout } = model;
  const [menu, setMenu] = useState('');
  const drag = useRef('');
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    container.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected, tabs.length]);
  if (!tabs.length || (tabs.length === 1 && tabs[0].id === selected && !model.pinned.length)) return null;
  return <div className="tab-bar">
    <nav ref={container} className="tab-list" aria-label={t("Open processes")}>
      {tabs.map((p, index) => {
        const project = projects.find(pr => pr.id === p.projectId)?.name;
        const name = tabs.some(other => p.id !== other.id && p.name === other.name) ? project + ' / ' + p.name : p.name;
        const status = runtimes.get(p.id)?.status;
        return <div key={p.id} onContextMenu={e => { e.preventDefault(); setMenu(p.id); }} draggable onDragStart={e => { drag.current = p.id; e.dataTransfer.setData('text/plain', p.name); }}
          onDragOver={e => { if (drag.current) e.preventDefault(); }}
          onDrop={e => { e.preventDefault(); model.move(drag.current, index); drag.current = ''; }}
          onDragEnd={() => { drag.current = ''; }}
          onKeyDown={e => {
            if (!e.altKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
            e.preventDefault(); model.move(p.id, index + (e.key === 'ArrowLeft' ? -1 : 1));
            e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          }} className={'process-tab' + (selected === p.id ? ' current' : split?.ids.includes(p.id) ? ' visible' : '')}>
          <button aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" title={t('Drag to reorder · Alt+← / Alt+→') + ' · ' + project + ' / ' + p.name + ' · ' + t(status || 'stopped')} aria-current={selected === p.id || undefined}
            onClick={() => select(p.id)}><span className={'status-dot ' + status}/><span className="truncate">{name}</span>
            <ErrorCount count={runtimes.get(p.id)?.unreadErrors}/>
            <span className="sr-only">{t(status || 'stopped')}</span>
          </button>
          <PinTab process={p} model={model}/>
          {!model.pinned.includes(p.id) && <button className="icon-button" title={t("Close tab")} aria-label={t('Close tab {name}', { name })} onClick={() => close(p.id)}><Icon name="close" size={12}/></button>}
        </div>;
      })}
    </nav>
    {menu && <ModalFrame title={tabs.find(p => p.id === menu)?.name || ''} close={() => setMenu('')}>
      <div className="row-menu">
        <button disabled={!tabs.some(p => p.id !== menu && !model.pinned.includes(p.id))} onClick={() => { model.closeOthers(menu); setMenu(''); }}>{t('Close other unpinned tabs')}</button>
        <button disabled={!model.closed.length} onClick={() => { model.reopen(); setMenu(''); }}>{t('Reopen closed tab')}</button>
      </div>
    </ModalFrame>}
    {model.panes.length > 0 && <SplitButtons choose={dir => split ? setLayout({ ...split, direction: dir }) : choose(dir)}/>}
    {split && <button className="icon-button" title={t("Single pane")} aria-label={t("Single pane")} onClick={() => setLayout(undefined)}><Icon name="singlePane" size={16}/></button>}
  </div>;
}
