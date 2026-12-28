import { useT } from './language';
import { useState } from 'react';
import { canBatch, type BatchAction } from '../shared/batch';
import type { AppState, Project, RunGroup, RuntimeView } from '../shared/types';
import { Icon } from './icons';

export function RunGroups({ state, project, runtimes, busy, visible, edit, execute }: {
  state: AppState; project: Project; runtimes: Map<string, RuntimeView>; busy: boolean;
  visible?: Set<string>; edit: (group?: RunGroup) => void; execute: (action: BatchAction, ids: string[]) => void;
}) {
  const t = useT();
  const commands = state.processes.filter(p => p.projectId === project.id && p.kind === 'command');
  if (!commands.length && !project.groups?.length) return null;
  return <section className="run-groups">
    <div className="overview-section-title"><h3>{t("Run groups")}</h3>
      <button className="text-button" disabled={busy || !commands.length} onClick={() => edit()}><Icon name="plus" size={14}/>{t("New group")}</button>
    </div>
    {project.groups?.map(group => {
      const members = commands.filter(p => group.ids.includes(p.id));
      const untrusted = members.filter(p => !state.trusted[p.id]).length;
      const adopted = members.filter(p => runtimes.get(p.id)?.status === 'adopted').length;
      return <div className="group-row" key={group.id}>
        <button className="group-name" onClick={() => edit(group)} aria-label={t('Edit group {name}', { name: group.name })}>
          <strong>{group.name} <Icon name="edit" size={12}/></strong>
          <span>{members.map(p => p.name).join(' · ') || t("No commands")}</span>
          {!!untrusted && <small>{t('{count} awaiting approval', { count: untrusted })}</small>}
          {!!adopted && <small>{t('{count} read-only', { count: adopted })}</small>}
        </button>
        {(['start-all', 'stop-all'] as const).map(action => {
          const targets = members.filter(p => canBatch(action, p, runtimes.get(p.id), state.trusted[p.id]));
          const hidden = visible ? targets.filter(p => !visible.has(p.id)).length : 0;
          const start = action === 'start-all';
          return <button key={action} className={'button ' + (start ? 'subtle' : 'stop-button')}
            disabled={busy || !targets.length} onClick={() => execute(action, targets.map(p => p.id))}>
            <Icon name={start ? 'play' : 'stop'} size={13}/>{start ? t("Start") : t("Stop")} {targets.length}
            {!!hidden && <small>{t('({count} hidden)', { count: hidden })}</small>}
          </button>;
        })}
      </div>;
    })}
  </section>;
}

export function GroupEditor({ projectId, group, state, busy, close, remove, save }: {
  projectId: string; group?: RunGroup; state: AppState; busy: boolean; close: () => void;
  remove: () => void; save: (name: string, ids: string[]) => void;
}) {
  const t = useT();
  const [name, setName] = useState(group?.name || '');
  const [ids, setIds] = useState(group?.ids || []);
  const commands = state.processes.filter(p => p.projectId === projectId && p.kind === 'command');
  const selected = commands.filter(p => ids.includes(p.id)).map(p => p.id);
  const duplicate = state.projects.find(p => p.id === projectId)?.groups?.some(g =>
    g.id !== group?.id && g.name.toLowerCase() === name.trim().toLowerCase());
  const valid = name.trim() && selected.length && !duplicate && !busy;
  return <form onSubmit={e => { e.preventDefault(); if (valid) save(name.trim(), selected); }}>
    <div className="dialog-body">
      <label>{t("Group name")}<input maxLength={80} required value={name} onChange={e => setName(e.target.value)}/></label>
      {duplicate && <span className="review-label" role="alert">{t("Group name already in use")}</span>}
      <h3>{t('Commands')} · {t('{count} selected', { count: selected.length })}</h3>
      <div className="member-list">
        {commands.map(p => <label key={p.id}>
          <input type="checkbox" checked={ids.includes(p.id)} onChange={e =>
            setIds(e.target.checked ? [...ids, p.id] : ids.filter(id => id !== p.id))}/>
          <span>{p.name}<code>{p.command}</code></span>
          {!state.trusted[p.id] && <small>{t("Review needed")}</small>}
        </label>)}
        {!commands.length && <span>{t("No commands")}</span>}
      </div>
    </div>
    <div className="dialog-footer">
      {group && <button type="button" className="text-button danger-text" disabled={busy} onClick={remove}>{t("Delete group")}</button>}
      <div className="spacer"/>
      <button className="button" type="button" onClick={close}>{t("Cancel")}</button>
      <button className="button primary" disabled={!valid}>{t("Save group")}</button>
    </div>
  </form>;
}
