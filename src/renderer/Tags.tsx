import { useT } from './language';
import { useEffect, useRef, useState } from 'react';
import { MAX_TAG_COUNT, MAX_TAG_LENGTH, type TagMatch } from '../shared/tags';
import { hasFilters, type Filters, type TagColors, type useWorkspaceFilters } from './filters';
import { Icon } from './icons';

const palette = ['mint', 'blue', 'violet', 'amber', 'rose'] as const;
export function TagChips({ tags, colors, selected, toggle, limit = tags.length, more }: {
  tags: string[]; colors: TagColors; selected: string[]; toggle: (tag: string) => void; limit?: number; more?: () => void;
}) {
  const t = useT();
  if (!tags.length) return null;
  return <span className="tag-chips">{tags.slice(0, limit).map(tag =>
    <button key={tag} className="tag-chip" data-color={colors[tag]} title={tag} aria-label={t('Filter by {name}', { name: tag })}
      aria-pressed={selected.includes(tag)} onClick={() => toggle(tag)}><span>{tag}</span></button>)}
    {tags.length > limit && <button className="tag-more" onClick={more} aria-label={t('Show all {count} tags', { count: tags.length })}>+{tags.length - limit}</button>}
  </span>;
}

export function TagEditor({ tags, change, draft, setDraft, suggestions, colors, setColor }: {
  tags: string[]; change: (tags: string[]) => void; draft: string; setDraft: (value: string) => void; suggestions: string[];
  colors?: TagColors; setColor?: (tag: string, color: string) => void;
}) {
  const t = useT();
  const name = draft.trim();
  const invalid = /[\x00-\x1f\x7f]/.test(name);
  const full = tags.length >= MAX_TAG_COUNT && !tags.includes(name);
  const add = () => {
    if (!name || invalid || full) return;
    change([...new Set([...tags, name])]); setDraft('');
  };
  return <div className="tag-editor">
    <label htmlFor="command-tag-input">{t("Tags")} <span className="label-hint">{tags.length} / {MAX_TAG_COUNT}</span></label>
    <div className="tag-chips editable">{tags.map(tag =>
      <span className="tag-chip" key={tag} data-color={colors?.[tag]}>
        {setColor && <select className="tag-color" aria-label={t('Color for {name}', { name: tag })} title={t("Tag color in this workspace")}
          value={colors?.[tag] || 'mint'} onChange={e => setColor(tag, e.target.value)}>
          {palette.map(color => <option key={color} value={color}>{t(color)}</option>)}
        </select>}
        <span>{tag}</span><button type="button" aria-label={t('Remove tag {name}', { name: tag })} onClick={() => change(tags.filter(t => t !== tag))}><Icon name="close" size={13}/></button>
      </span>)}</div>
    <div className="input-with-button"><input id="command-tag-input" aria-label={t("Tag name")} placeholder={t("Tag name")} value={draft} maxLength={MAX_TAG_LENGTH} list="command-tag-suggestions" onChange={e => setDraft(e.target.value)} onKeyDown={e => {
      if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault(); add();
    }}/><button type="button" className="button" disabled={!name || invalid || full} onClick={add}>{t("Add tag")}</button></div>
    <datalist id="command-tag-suggestions">{suggestions.filter(tag => !tags.includes(tag)).map(tag => <option key={tag} value={tag}/>)}</datalist>
    {invalid && <p role="alert" className="danger-text">{t("Tags cannot contain control characters.")}</p>}
    {full && <p role="alert" className="danger-text">{t('Limit of {count} tags reached.', { count: MAX_TAG_COUNT })}</p>}
  </div>;
}

export function QuickTags({ tags, colors, suggestions, busy, close, save }: {
  tags: string[]; colors: TagColors; suggestions: string[]; busy: boolean; close: () => void;
  save: (tags: string[], changes: TagColors) => void;
}) {
  const t = useT();
  const [items, setItems] = useState(tags);
  const [draft, setDraft] = useState('');
  const [changes, setChanges] = useState<TagColors>({});
  const next = [...new Set([...items, ...(draft.trim() ? [draft.trim()] : [])])];
  return <form onSubmit={e => { e.preventDefault(); save(next, changes); }}>
    <div className="dialog-body quick-tags">
      <TagEditor tags={items} change={setItems} draft={draft} setDraft={setDraft} suggestions={suggestions}
        colors={{ ...colors, ...changes }} setColor={(tag, color) => setChanges(prev => ({ ...prev, [tag]: color }))}/>
      {items.length > 0 && <p className="hint">{t("Colors apply across this workspace.")}</p>}
      <div className="tag-suggestions">{suggestions.filter(t => !items.includes(t) && t.toLowerCase().includes(draft.trim().toLowerCase())).slice(0, 10).map(tag =>
        <button key={tag} type="button" disabled={items.length >= MAX_TAG_COUNT} className="tag-chip" data-color={colors[tag]} onClick={() => { setItems([...items, tag]); setDraft(''); }}>
          <Icon name="plus" size={12}/>{tag}</button>)}</div>
    </div>
    <div className="dialog-footer"><button type="button" className="button" onClick={close}>{t("Cancel")}</button>
      <button className="button primary" disabled={busy || next.length > MAX_TAG_COUNT || /[\x00-\x1f\x7f]/.test(draft.trim())}>{t("Save tags")}</button>
    </div>
  </form>;
}

export function TagFilter({ available, model }: {
  available: Array<{ name: string; count: number }>; model: ReturnType<typeof useWorkspaceFilters>;
}) {
  const t = useT();
  const { filters, change, toggleTag, colors, presets, save } = model;
  const { tags: selected, match, status, favorites } = filters;
  const [name, setName] = useState('');
  const details = useRef<HTMLDetailsElement>(null);
  const close = () => { if (details.current) details.current.open = false; };
  useEffect(() => {
    const outside = (event: Event) => { if (!details.current?.contains(event.target as Node)) close(); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', outside); };
  }, []);
  const entries = [...available, ...selected.filter(tag => !available.some(item => item.name === tag)).map(name => ({ name, count: 0 }))];
  const active = [status === 'running' ? t("Running") : status === 'errors' ? t("Errors") : '', favorites ? t("Favorites") : '', ...selected].filter(Boolean);
  return <details ref={details} className="tag-filter" onKeyDown={e => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') { close(); details.current?.querySelector('summary')?.focus(); }
  }}>
    <summary aria-label={t("Filters")}><Icon name="filter" size={14}/><span className="truncate">{active.join(' · ') || t("Filters")}</span>
      {active.length > 0 && <span className="count">{active.length}</span>}<Icon name="down" size={13}/></summary>
    <div className="filter-popover">
      <div className="tag-filter-controls">
        <select aria-label={t("Process status")} value={status} onChange={e => change({ status: e.target.value as Filters['status'] })}>
          <option value="any">{t("All states")}</option><option value="running">{t("Running")}</option><option value="errors">{t("Errors")}</option>
        </select>
        <button className="text-button" aria-pressed={favorites} onClick={() => change({ favorites: !favorites })}><Icon name="star" size={14}/>{t("Favorites")}</button>
      </div>
      {entries.length > 0 && <>
        <div className="tag-filter-controls">
          <select aria-label={t("Tag match mode")} value={match} onChange={e => change({ match: e.target.value as TagMatch })}><option value="all">{t("Match all tags")}</option><option value="any">{t("Match any tag")}</option></select>
          {selected.length > 0 && <button className="text-button" onClick={() => change({ tags: [] })}>{t("Clear tags")}</button>}
        </div>
        <div className="tag-filter-options" role="group" aria-label={t("Filter by tags")}>{entries.map(({ name, count }) =>
          <button key={name} className="tag-option" aria-pressed={selected.includes(name)} aria-label={t('Filter tag {name}', { name })} onClick={() => toggleTag(name)}>
            <span className="tag-chip" data-color={colors[name]}>{name}</span>{selected.includes(name) && <Icon name="check" size={14}/>}<span className="count">{count}</span>
          </button>)}</div>
      </>}
      {presets.map(preset => <div className="saved-filter" key={preset.name}>
        <button className="text-button" onClick={() => { change(preset.filters); close(); }}><Icon name="filter" size={12}/>{preset.name}</button>
        <button className="icon-button" aria-label={t('Remove filter {name}', { name: preset.name })} onClick={() => save({ presets: presets.filter(p => p !== preset) })}><Icon name="close" size={13}/></button>
      </div>)}
      {hasFilters(filters) && <form className="input-with-button" onSubmit={e => {
        e.preventDefault(); if (!name.trim() || presets.some(p => p.name === name.trim())) return;
        save({ presets: [...presets, { name: name.trim(), filters }] }); setName('');
      }}>
        <input value={name} onChange={e => setName(e.target.value)} maxLength={48} placeholder={t("Filter name")} aria-label={t("Filter name")}/>
        <button className="button" disabled={!name.trim() || presets.some(p => p.name === name.trim())}>{t("Save filter")}</button>
      </form>}
      {name.trim() && presets.some(p => p.name === name.trim()) && <p role="alert" className="hint">{t("Name already in use")}</p>}
    </div>
  </details>;
}
