import { useCallback, useEffect, useState, type DragEvent } from 'react';

const PROJECT_DRAG_TYPE = 'application/x-eucaly-project';
type Position = 'before' | 'after';
type Target = { id: string; position: Position };

export function useProjectDrag(workspaceId: string, disabled: boolean, move: (id: string, targetId: string, position: Position) => void) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const clear = useCallback(() => { setDraggingId(null); setTarget(null); }, []);
  useEffect(() => {
    clear();
    window.addEventListener('dragend', clear);
    return () => window.removeEventListener('dragend', clear);
  }, [workspaceId, clear]);
  const accepts = (event: DragEvent) => !disabled && event.dataTransfer.types.includes(PROJECT_DRAG_TYPE);
  const positionAt = (event: DragEvent<HTMLElement>): Position => {
    const heading = event.currentTarget.querySelector('.project-heading')!.getBoundingClientRect();
    return event.clientY < heading.top + heading.height / 2 ? 'before' : 'after';
  };
  return {
    draggingId, target,
    sourceProps: (id: string) => ({
      draggable: !disabled,
      onDragStart: (event: DragEvent<HTMLElement>) => {
        if (disabled) { event.preventDefault(); return; }
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData(PROJECT_DRAG_TYPE, JSON.stringify({ id, workspaceId }));
        setDraggingId(id);
      },
      onDragEnd: clear,
    }),
    targetProps: (id: string) => ({
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!accepts(event)) return;
        event.preventDefault(); event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        if (id === draggingId) { setTarget(null); return; }
        const position = positionAt(event);
        setTarget(current => current?.id === id && current.position === position ? current : { id, position });
      },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        setTarget(current => current?.id === id ? null : current);
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!accepts(event)) return;
        event.preventDefault(); event.stopPropagation();
        const position = positionAt(event);
        clear();
        try {
          const source = JSON.parse(event.dataTransfer.getData(PROJECT_DRAG_TYPE));
          if (typeof source?.id === 'string' && source.id !== id && source.workspaceId === workspaceId) move(source.id, id, position);
        } catch { /* Ignore unrelated or malformed drag payloads. */ }
      },
    }),
  };
}
