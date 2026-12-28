import { useState } from 'react';
import { useT } from './language';
import { ModalFrame } from './ModalFrame';
import { Icon } from './icons';

type Action = { key?: string; name: string; detail: string; icon: string; action: () => void };
type Usage = Record<string, { at: number; count: number }>;
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s/g, '');
export function matchScore(text: string, query: string) {
  const term = normalize(query), target = normalize(text);
  if (!term) return 0;
  const exact = target.indexOf(term);
  if (exact !== -1) return exact === 0 ? 4 : 3;
  let index = 0;
  for (const char of term) {
    const position = target.indexOf(char, index);
    if (position === -1) return -1;
    index = position + char.length;
  }
  return 1 + term.length / index;
}
export function Palette({ actions, close, workspace }: { actions: Action[]; close: () => void; workspace: string }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'recent'|'frequent'>('recent');
  const storage = 'palette.' + workspace;
  const [history] = useState<Usage>(() => {
    try { return JSON.parse(localStorage.getItem(storage) || '{}') || {}; } catch { return {}; }
  });
  const items = actions.map(a => {
    const key = a.key || a.icon + ':' + a.name;
    const score = Math.max(matchScore(a.name, query), matchScore(a.name + ' ' + a.detail, query) - .5);
    return { ...a, key, score, usage: history[key] ?? { at: 0, count: 0 } };
  }).filter(a => a.score >= 0).sort((a,b) => b.score - a.score ||
    (sort === 'frequent' ? b.usage.count - a.usage.count : 0) || b.usage.at - a.usage.at);
  const execute = (item: typeof items[number]) => {
    if (!item) return;
    const recent = Object.entries({ ...history, [item.key]: { at: Date.now(), count: item.usage.count + 1 } })
      .sort((a,b) => b[1].at - a[1].at).slice(0,200);
    try { localStorage.setItem(storage, JSON.stringify(Object.fromEntries(recent))); } catch {}
    close(); item.action();
  };
  return <ModalFrame title={t('Command palette')} close={close}>
    <div className="palette-search"><Icon name="search"/><input autoFocus placeholder={t('Search actions, projects, and processes…')}
      aria-label={t('Command palette search')} value={query} onChange={e => setQuery(e.target.value)}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); document.querySelector<HTMLButtonElement>('.palette-item')?.focus(); }
        if (e.key === 'Enter') execute(items[0]);
      }}/></div>
    <div className="scope-switch palette-sort">{(['recent','frequent'] as const).map(mode =>
      <button key={mode} aria-pressed={mode === sort} onClick={() => setSort(mode)}>{t(mode === 'recent' ? 'Recent' : 'Most used')}</button>)}</div>
    <div className="palette-results">
      {!items.length && <p className="empty-processes">{t('No matches')}</p>}
      {items.map((item, i) => <button className="palette-item" key={item.key + i} onClick={() => execute(item)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); (e.currentTarget.nextElementSibling as HTMLElement)?.focus(); }
          if (e.key === 'ArrowUp') { e.preventDefault(); ((e.currentTarget.previousElementSibling as HTMLElement) ?? document.querySelector<HTMLInputElement>('.palette-search input'))?.focus(); }
        }}>
        <Icon name={item.icon}/><div><strong>{item.name}</strong><span>{item.detail}</span></div>
        {sort === 'frequent' && !!item.usage.count && <small>×{item.usage.count}</small>}<Icon name="arrow" size={14}/>
      </button>)}
    </div>
  </ModalFrame>;
}
