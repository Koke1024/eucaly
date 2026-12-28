import { useEffect, useState } from 'react';
import { call } from './api';
import { ModalFrame } from './ModalFrame';
import { useT } from './language';
import { diagnostic } from '../shared/i18n';
import type { AppState, ProcessDefinition } from '../shared/types';

type Library = { events: {time:number;action:string;name:string}[]; backups: {id:string;time:number}[]; templates: {id:string;name:string;count:number}[] };
type Pending = { method: string; args: unknown; message: string };

export function DataDialog({ state, projectId, close }: { state: AppState; projectId?: string; close: () => void }) {
  const t = useT();
  const [target, select] = useState(projectId || state.projects[0]?.id || '');
  const project = state.projects.find(p => p.id === target);
  const [name, setName] = useState('');
  const [library, setLibrary] = useState<Library>();
  const sections = ['Templates', 'Backup & transfer', 'Change history'] as const;
  const [section, setSection] = useState<typeof sections[number]>(projectId ? sections[0] : sections[1]);
  const [pending, ask] = useState<Pending>();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const date = (time: number) => new Date(time).toLocaleString(document.documentElement.lang);
  const perform = async (method: string, args?: unknown) => {
    setBusy(true); setMessage(''); setError('');
    try {
      if (method === 'preferences.import') {
        const data = await call<{settings?: {editor?:string; editorArgs?:string[]; externalTerminal?:string; externalTerminalArgs?:string[]};templates?:unknown[]}>(method);
        const describeTool = (bin?: string, args?: string[]) =>
          bin ? [bin, ...(args ?? [])].join(' ') : args?.length ? args.join(' ') : '';
        if (data) ask({ method:'library.import', args:data, message: [t('Replace settings and templates? Projects and running commands are kept.'),
          t('External tools'), describeTool(data.settings?.editor, data.settings?.editorArgs), describeTool(data.settings?.externalTerminal, data.settings?.externalTerminalArgs)].filter(Boolean).join(' · ') });
      } else if (method === 'preferences.export') {
        if (await call(method)) setMessage(t('Export complete'));
      } else {
        setLibrary(await call<Library>(method, args));
        if (method !== 'library.list') { setName(''); setMessage(t('Saved')); }
      }
    } catch (e) { setError(diagnostic(t,(e as Error).message)); }
    finally { setBusy(false); }
  };
  useEffect(() => { void perform('library.list'); }, []);
  return <ModalFrame title={t('Data management')} close={close} wide>
    <div className="dialog-body settings-body library">
      <nav className="scope-switch settings-tabs">{sections.map(s => <button key={s} aria-pressed={section === s} onClick={() => { setSection(s); ask(undefined); setMessage(''); setError(''); }}>{t(s)}</button>)}</nav>
      {pending ? <><p>{pending.message}</p><div className="library-buttons"><button className="button" onClick={() => ask(undefined)}>{t('Cancel')}</button>
        <button className="button danger" disabled={busy} onClick={() => { void perform(pending.method,pending.args); ask(undefined); }}>{t('Confirm')}</button></div></> :
      section === 'Templates' ? <>
        <label>{t('Project')}<select value={target} onChange={e => select(e.target.value)}>{state.projects.map(p => <option key={p.id} value={p.id}>{p.name} · {p.root}</option>)}</select></label>
        <div className="library-buttons"><input aria-label={t('Template name')} placeholder={t('Template name')} value={name} maxLength={120} onChange={e => setName(e.target.value)}/>
          <button className="button" disabled={busy || !name.trim() || !project} onClick={() => void perform('library.create',{projectId:target,name})}>{t('Save template')}</button></div>
        <p className="hint">{t('Includes command text, groups and checks. Excludes environment variables, approvals and automatic startup.')}</p>
        {library?.templates.map(item => <div className="library-row" key={item.id}><strong>{item.name} · {item.count}</strong>
          <button className="button" disabled={!project || busy} onClick={() => ask({method:'library.use',args:{id:item.id,projectId:target},message:t('Add {count} unapproved commands to {project}?',{count:item.count,project:project?.name || ''})})}>{t('Add to project')}</button>
          <button className="button danger-text" disabled={busy} onClick={() => ask({method:'library.remove',args:{id:item.id},message:t('Delete template?') + ' ' + item.name})}>{t('Delete')}</button></div>)}
      </> : section === 'Backup & transfer' ? <>
        <div className="library-buttons"><button disabled={busy} className="button" onClick={() => void perform('preferences.export')}>{t('Export settings')}</button>
          <button disabled={busy} className="button" onClick={() => void perform('preferences.import')}>{t('Import settings')}</button></div>
        <p className="hint">{t('Settings and templates only. Check command text for secrets before sharing.')}</p>
        <h3>{t('Automatic backups')}</h3>
        {library?.backups.map(b => <div key={b.id} className="library-row"><strong>{date(b.time)}</strong><button className="button" disabled={busy} onClick={() => ask({method:'library.restore',args:{id:b.id},message:date(b.time)+' · '+t('Replace settings and templates? Projects and running commands are kept.')})}>{t('Restore')}</button></div>)}
        {!library?.backups.length && <p className="hint">{t('No backups yet')}</p>}
      </> : <>
        {library?.events.map((event,i) => <div className="library-row" key={i}><time>{date(event.time)}</time><strong>{diagnostic(t,event.action)}</strong><span>{event.name}</span></div>)}
        {!library?.events.length && <p className="hint">{t('No changes yet')}</p>}
      </>}
      {error && <p className="danger-text" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    </div>
  </ModalFrame>;
}

export function ProtectedDialog({ process, names, close }: { process: ProcessDefinition; names: string[]; close: () => void }) {
  const t = useT();
  const [key, setKey] = useState(''), [value,setValue] = useState('');
  const [busy,setBusy] = useState(false), [error,report] = useState(''), [remove,ask] = useState('');
  const save = async (key: string, value?: string) => {
    setBusy(true); report('');
    try { await call('protected.save',{id:process.id,key,value}); setKey(''); setValue(''); ask(''); }
    catch (e) { report(diagnostic(t, (e as Error).message)); }
    finally { setBusy(false); }
  };
  return <ModalFrame title={process.name+' · '+t('Protected variables')} close={close}>
    <form onSubmit={e => { e.preventDefault(); void save(key,value); }}>
      <div className="dialog-body library">
        <p className="hint">{t('Stored in the OS credential store. Applied to this command in all environments on next start. Output is not masked.')}</p>
        {names.map(k => <div className="library-row" key={k}><strong>{k}</strong>
          {remove === k && <button type="button" className="button" onClick={() => ask('')}>{t('Cancel')}</button>}
          <button type="button" disabled={busy} className="button danger-text" onClick={() => remove === k ? void save(k) : ask(k)}>{t(remove === k ? 'Confirm deletion' : 'Delete')}</button></div>)}
        <label>{t('Variable name')}<input required pattern="[A-Za-z_][A-Za-z0-9_]*" maxLength={128} autoComplete="off" value={key} onChange={e => setKey(e.target.value)}/></label>
        <label>{t('Secret value')}<input required type="password" autoComplete="new-password" maxLength={1000} value={value} onChange={e => setValue(e.target.value)}/></label>
        {error && <p className="danger-text" role="alert">{error}</p>}
      </div>
      <div className="dialog-footer"><button type="button" className="button" onClick={close}>{t('Close')}</button><button className="button primary" disabled={busy}>{t(names.includes(key) ? 'Replace value' : 'Save')}</button></div>
    </form>
  </ModalFrame>;
}
