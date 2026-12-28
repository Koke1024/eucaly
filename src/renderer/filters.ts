import { useEffect, useState } from 'react';
import { matchesTags, type TagMatch } from '../shared/tags';
import type { ProcessDefinition, RuntimeView } from '../shared/types';

export type Filters = { text: string; tags: string[]; match: TagMatch; status: 'any' | 'running' | 'errors'; favorites: boolean };
export const emptyFilters: Filters = { text: '', tags: [], match: 'all', status: 'any', favorites: false };
export function hasFilters(f: Filters) {
  return Boolean(f.text.trim() || f.tags.length || f.status !== 'any' || f.favorites);
}
export function matchesProcess(p: ProcessDefinition, projectName: string, runtime: RuntimeView | undefined, f: Filters) {
  if (f.favorites && !p.favorite) return false;
  if (f.status === 'running' && !isActive(runtime?.status)) return false;
  if (f.status === 'errors' && runtime?.status !== 'failed' && runtime?.status !== 'exhausted') return false;
  if (f.tags.length && (p.kind !== 'command' || !matchesTags(p.tags, f.tags, f.match))) return false;
  const query = f.text.trim().toLowerCase();
  return !query || `${p.name} ${p.command} ${projectName} ${p.tags.join(' ')}`.toLowerCase().includes(query);
}
export function isActive(status?: string) { return status === 'running' || status === 'restarting' || status === 'adopted'; }

export type TagColors = Record<string, string>;
export type Preset = { name: string; filters: Filters };
type Preferences = { colors: TagColors; presets: Preset[] };
function readPreferences(key: string): Preferences {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    return { colors: data.colors || {}, presets: Array.isArray(data.presets) ? data.presets : [] };
  } catch { return { colors: {}, presets: [] }; }
}

export function useWorkspaceFilters(workspaceId: string) {
  const [byWorkspace, setByWorkspace] = useState<Record<string, Filters>>({});
  const key = 'eucaly.filters.' + workspaceId;
  const [stored, setStored] = useState(() => ({ key, ...readPreferences(key) }));
  useEffect(() => {
    const reload = () => setStored({ key, ...readPreferences(key) });
    reload();
    const sync = (event: StorageEvent) => { if (event.key === key) reload(); };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);
  const prefs = stored.key === key ? stored : readPreferences(key);
  const save = (patch: Partial<Preferences>) => {
    const next = { ...readPreferences(key), ...patch };
    localStorage.setItem(key, JSON.stringify(next));
    setStored({ key, ...next });
  };
  const filters = byWorkspace[workspaceId] || emptyFilters;
  const change = (patch: Partial<Filters>) => setByWorkspace(prev => ({
    ...prev, [workspaceId]: { ...(prev[workspaceId] || emptyFilters), ...patch }
  }));
  const toggleTag = (tag: string) => change({ tags: filters.tags.includes(tag) ? filters.tags.filter(t => t !== tag) : [...filters.tags, tag] });
  return { filters, change, toggleTag, colors: prefs.colors, presets: prefs.presets, save };
}
