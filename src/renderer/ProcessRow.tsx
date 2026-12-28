import type { ReactNode } from 'react';
import type { ProcessDefinition, RuntimeView } from '../shared/types';
import { Icon } from './icons';
import { ErrorCount } from './Dashboard';
import { useT } from './language';

interface Props {
  process: ProcessDefinition;
  runtime?: RuntimeView;
  processes: ProcessDefinition[];
  visibleProcesses: ProcessDefinition[];
  selected: boolean;
  trusted: boolean;
  busy: boolean;
  select: (id: string) => void;
  menu: (x: number, y: number) => void;
  toggleFavorite: () => void;
  reorder: (id: string, targetId: string, after: boolean) => void;
  controls: ReactNode;
  chips: ReactNode;
}

export function ProcessRow({
  process: p,
  runtime: r,
  processes,
  visibleProcesses,
  selected,
  trusted,
  busy,
  select,
  menu,
  toggleFavorite,
  reorder,
  controls,
  chips
}: Props) {
  const t = useT();
  const openMenu = (element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    menu(rect.right - 12, rect.top);
  };
  return (
    <div
      className={`process-row ${selected ? 'selected' : ''}`}
      onContextMenu={(event) => {
        event.preventDefault();
        if (!event.clientX && !event.clientY) openMenu(event.currentTarget);
        else menu(event.clientX, event.clientY);
      }}
      draggable={!busy}
      onDragStart={(e) => e.dataTransfer.setData('application/x-eucaly-process', p.id)}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('application/x-eucaly-process')) return;
        e.preventDefault();
        const box = e.currentTarget.getBoundingClientRect();
        e.currentTarget.dataset.drop = e.clientY > box.top + box.height / 2 ? 'after' : 'before';
      }}
      onDragLeave={(e) => {
        delete e.currentTarget.dataset.drop;
      }}
      onDrop={(e) => {
        const id = e.dataTransfer.getData('application/x-eucaly-process');
        if (!id) return;
        e.preventDefault();
        const after = e.currentTarget.dataset.drop === 'after';
        delete e.currentTarget.dataset.drop;
        if (id !== p.id && processes.some((pr) => pr.id === id && pr.projectId === p.projectId))
          reorder(id, p.id, after);
      }}
    >
      <div className="process-row-main">
        <button
          className="process-select"
          onClick={() => select(p.id)}
          title={p.name + ' · ' + (p.command || t('Interactive shell'))}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          aria-current={selected ? 'true' : undefined}
          onKeyDown={(e) => {
            if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
              e.preventDefault();
              const down = e.key === 'ArrowDown';
              const list = visibleProcesses
                .filter(
                  (x) =>
                    x.projectId === p.projectId &&
                    x.favorite === p.favorite &&
                    (p.favorite || (x.kind === p.kind && x.lesser === p.lesser))
                )
                .sort((a, b) => a.order - b.order);
              const to = list[list.findIndex((x) => x.id === p.id) + (down ? 1 : -1)];
              if (to) reorder(p.id, to.id, down);
            }
            if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
              e.preventDefault();
              openMenu(e.currentTarget);
            }
          }}
        >
          <span className={`status-dot ${r?.status}`} />
          <span className="sr-only">{t(r?.status || 'stopped')}</span>
          <Icon name={p.kind === 'terminal' ? 'terminal' : 'command'} size={15} />
          <span className="truncate">{p.name}</span>
          <ErrorCount count={r?.unreadErrors} />
          {!trusted && <Icon name="shield" size={13} />}
          {r?.status === 'running' && r.cpu != null && <span className="process-cpu">{r.cpu.toFixed(0)}%</span>}
        </button>
        <div className="row-controls">
          {controls}
          <button
            className="icon-button"
            aria-label={t('Actions for {name}', { name: p.name })}
            title={t('More actions')}
            onClick={(e) => openMenu(e.currentTarget)}
          >
            <Icon name="more" size={15} />
          </button>
        </div>
        <button
          className={`favorite-button ${p.favorite ? 'is-favorite' : ''}`}
          aria-label={p.favorite ? t('Unfavorite {name}', { name: p.name }) : t('Favorite {name}', { name: p.name })}
          onClick={toggleFavorite}
        >
          <Icon name="star" size={13} />
        </button>
      </div>
      {chips}
    </div>
  );
}
