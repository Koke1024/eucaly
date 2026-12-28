import type { DesktopSettings, TabLayout, UiRequest } from '../shared/managed-ui';
import { call } from './api';

export const clampRatio = (n: number) => Math.max(20, Math.min(80, Math.round(n)));
export type Layout = Omit<TabLayout, 'selected'> & { key: string };
export function readLayout(key: string): Layout {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    const ids = (items: unknown): string[] =>
      Array.isArray(items) ? [...new Set(items.filter((id) => typeof id === 'string'))] : [];
    const open = ids(data.open),
      pinned = ids(data.pinned).filter((id) => open.includes(id));
    const pair = ids(data.split?.ids);
    const split =
      pair.length === 2 && ['right', 'down'].includes(data.split.direction)
        ? { ids: pair, direction: data.split.direction }
        : undefined;
    return {
      key,
      open,
      pinned,
      split,
      closed: ids(data.closed),
      ratio: Number.isFinite(data.ratio) ? clampRatio(data.ratio) : 50
    };
  } catch {
    return { key, open: [], pinned: [], closed: [], ratio: 50 };
  }
}

type LayoutRequest = Extract<UiRequest, { target: 'layout' }>;
export function mergeLayout(before: TabLayout, { available, projects, patch }: LayoutRequest): TabLayout {
  const valid = new Set(available);
  const validTab = (id: string) => valid.has(id);
  const selected = before.selected;
  const previous = before.open.filter(validTab);
  if (selected && valid.has(selected) && !previous.includes(selected)) previous.push(selected);
  const closed = before.closed.filter((id) => valid.has(id) && !previous.includes(id));
  const open = patch?.open ? [...patch.open] : previous.slice();
  const append = (id: string) => {
    if (!open.includes(id)) open.push(id);
  };
  if (patch?.selected && valid.has(patch.selected)) append(patch.selected);
  if (patch?.split) patch.split.ids.forEach(append);
  if (patch?.reopen) {
    if (!closed.length) throw new Error('No recently closed tab.');
    append(closed[0]);
  }
  if (!open.every(validTab) || new Set(open).size !== open.length)
    throw new Error('Choose distinct tabs from this workspace.');
  const pins = patch?.pinned ?? before.pinned.filter((id) => open.includes(id));
  if (pins.some((id) => !open.includes(id)) || new Set(pins).size !== pins.length)
    throw new Error('Pinned tabs must be distinct and open.');
  const pinned = open.filter((id) => pins.includes(id));
  const pair = patch?.split === undefined ? before.split : patch.split;
  if (patch?.split && new Set(patch.split.ids).size !== 2) throw new Error('Choose two different tabs to split.');
  const split = pair && pair.ids.every((id) => open.includes(id)) ? pair : undefined;
  let next = patch?.selected === undefined ? selected : patch.selected;
  if (patch?.selected && !valid.has(patch.selected) && !projects.includes(patch.selected))
    throw new Error('Selection is outside this workspace.');
  if (patch?.reopen) next = closed[0];
  else if (patch?.split && !patch.split.ids.includes(next ?? '')) next = patch.split.ids[0];
  else if (next && !open.includes(next) && !projects.includes(next)) next = open[0] ?? null;
  else if (!next && patch?.open && patch.selected === undefined) next = open[0] ?? null;
  return {
    open: [...pinned, ...open.filter((id) => !pins.includes(id))],
    pinned,
    selected: next,
    split,
    ratio: patch?.ratio ?? before.ratio,
    closed: [
      ...previous.filter((id) => !open.includes(id)).reverse(),
      ...closed.filter((id) => !open.includes(id))
    ].slice(0, 25)
  };
}

async function desktop(): Promise<DesktopSettings> {
  const { login, shortcuts, failed } = await call<{ login: boolean; shortcuts: string[]; failed: boolean }>(
    'desktop.get'
  );
  return { login, showShortcut: shortcuts[0], paletteShortcut: shortcuts[1], failed };
}

export async function handleUiRequest(request: UiRequest) {
  if (request.target === 'desktop') {
    const current = await desktop();
    if (!request.patch) return current;
    const { login, showShortcut, paletteShortcut } = { ...current, ...request.patch };
    await call('desktop.save', { login, shortcuts: [showShortcut, paletteShortcut] });
    return desktop();
  }
  const key = 'tabs.' + request.workspaceId;
  const selection = 'selected.' + request.workspaceId;
  const next = mergeLayout({ ...readLayout(key), selected: localStorage.getItem(selection) }, request);
  if (request.patch) {
    const { selected, ...layout } = next;
    localStorage.setItem(key, JSON.stringify({ key, ...layout }));
    localStorage.setItem(selection, selected ?? '');
  }
  return next;
}
