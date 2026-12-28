import { useEffect, useState } from 'react';
import { emptyService, environments, orderedCommands, type Environment, type Launch, type Service } from '../shared/launch';
import { isUnsafeProfileEnv, UNSAFE_PROFILE_ENV_MESSAGE } from '../shared/launch-schema';
import type { ProcessDefinition, Project } from '../shared/types';
import { diagnostic } from '../shared/i18n';
import { call } from './api';
import { ModalFrame } from './ModalFrame';
import { useT } from './language';

export function ScriptPicker({ projectId, pick }: { projectId: string; pick: (name: string, command: string) => void }) {
  const t = useT();
  const [items, setItems] = useState<{ name: string; command: string }[]>([]);
  useEffect(() => {
    let active = true;
    void call<typeof items>('commands.detect', { id: projectId }).then(list => { if (active) setItems(list); }).catch(() => {});
    return () => { active = false; };
  }, [projectId]);
  return items.length > 0 ? <label>{t('From package.json')}<select aria-label={t('From package.json')} value="" onChange={e => {
    const item = items.find(i => i.name === e.target.value);
    if (item) pick(item.name, item.command);
  }}><option value="">{t('Choose a script')}</option>{items.map(i => <option key={i.name} value={i.name}>{i.command}</option>)}</select></label> : null;
}

interface Props {
  project: Project; initial: Launch; commands: ProcessDefinition[]; selected?: string;
  close: () => void; save: (config: Launch) => void; busy: boolean;
}
export function LaunchEditor({ project, initial, commands, selected, close, save, busy }: Props) {
  const t = useT();
  const [id, setId] = useState(selected || commands[0]?.id);
  const [services, setServices] = useState(initial.services);
  const [environment, setEnvironment] = useState(initial.environment);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [envTab, setEnvTab] = useState(!commands.length);
  const service = services[id] ?? emptyService;
  const change = (patch: Partial<Service>) => setServices({ ...services, [id]: { ...service, ...patch } });
  const profiles = { ...initial.profiles };
  let error = '';
  try {
    orderedCommands(commands, services);
    for (const [key, s] of Object.entries(services)) {
      const name = commands.find(p => p.id === key)?.name;
      if ((s.check !== 'off' && !s.port) || (s.port !== undefined && (!Number.isInteger(s.port) || s.port < 1 || s.port > 65535)))
        throw new Error(name + ' · ' + t('Port must be between 1 and 65535.'));
      if (!/^\/[!-~]{0,1023}$/.test(s.path)) throw new Error(name + ' · ' + t('Use a URL path starting with /.'));
    }
    for (const [key, text] of Object.entries(drafts)) {
      const name = key as keyof typeof profiles;
      try {
        const data = JSON.parse(text.trim() || '{}');
        if (!data || typeof data !== 'object' || Array.isArray(data) ||
            Object.entries(data).some(([k,v]) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) || typeof v !== 'string' || v.includes('\0') || v.length > 32768)) throw new Error();
        if (Object.keys(data).some((k) => isUnsafeProfileEnv(k))) throw new Error('unsafe');
        profiles[name] = data;
      } catch (err) {
        if ((err as Error)?.message === 'unsafe') throw new Error(t(name) + ' · ' + t(UNSAFE_PROFILE_ENV_MESSAGE));
        throw new Error(t(name) + ' · ' + t('Enter a JSON object with variable names and string values.'));
      }
    }
  } catch (e) { error = diagnostic(t, (e as Error).message); }
  return <ModalFrame wide title={project.name + ' · ' + t('Launch settings')} close={close}>
    <form onSubmit={e => { e.preventDefault(); if (!error) save({ services, environment, profiles }); }}>
      <div className="dialog-body settings-body">
        <nav className="scope-switch settings-tabs">
          {!!commands.length && <button type="button" aria-pressed={!envTab} onClick={() => setEnvTab(false)}>{t('Startup order & health')}</button>}
          <button type="button" aria-pressed={envTab} onClick={() => setEnvTab(true)}>{t('Environment')} · {t(environment)}</button>
        </nav>
        {envTab ? <>
          <label>{t('Active environment')}<select aria-label={t('Active environment')} value={environment} onChange={e => setEnvironment(e.target.value as Environment)}>
            {environments.map(name => <option key={name} value={name}>{t(name)}</option>)}
          </select></label>
          {environment === 'production' && <p className="danger-text">{t('Automatic starts and restarts are disabled in production.')}</p>}
          {environment !== 'default' && <>
            <label>{t('Environment variables')} · JSON<textarea rows={6} className="code-input" spellCheck={false} placeholder='{"NODE_ENV":"development"}'
              value={drafts[environment] ?? JSON.stringify(profiles[environment] ?? {}, null, 2)}
              onChange={e => setDrafts({ ...drafts, [environment]: e.target.value })}/></label>
            <p className="hint">{t('Saved locally in plain text. Overrides command variables on the next launch, including automatic starts.')}</p>
          </>}
        </> : <>
          <label>{t('Command')}<select aria-label={t('Command')} value={id} onChange={e => setId(e.target.value)}>{commands.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          {commands.length > 1 && <fieldset className="dependencies"><legend>{t('Start after')}</legend>
            {commands.filter(p => p.id !== id).map(p => <label key={p.id}><input type="checkbox" checked={service.dependencies.includes(p.id)}
              onChange={e => change({ dependencies: e.target.checked ? [...service.dependencies, p.id] : service.dependencies.filter(dep => dep !== p.id) })}/>{p.name}</label>)}
          </fieldset>}
          <div className="form-grid">
            <label>{t('Health check')}<select aria-label={t('Health check')} value={service.check} onChange={e => change({ check: e.target.value as Service['check'] })}>
              <option value="off">{t('Off')}</option><option value="tcp">TCP</option><option value="http">HTTP GET</option>
            </select></label>
            <label>{t('Local port')}<input type="number" min={1} max={65535} placeholder={service.check === 'off' ? t('Auto · --port / PORT') : '3000'}
              value={service.port ?? ''} onChange={e => change({ port: e.target.value ? Number(e.target.value) : undefined })}/></label>
          </div>
          {service.check === 'http' && <label>{t('HTTP path')}<input value={service.path} onChange={e => change({ path: e.target.value })}/></label>}
          {service.check !== 'off' && <p className="hint">{t('Dependent commands wait up to 8 seconds for a successful check on localhost.')}</p>}
        </>}
        {error && <p role="alert" className="danger-text">{error}</p>}
      </div>
      <div className="dialog-footer"><button type="button" className="button" onClick={close}>{t('Cancel')}</button>
        <button className="button primary" disabled={busy || !!error}>{t('Save')}</button></div>
    </form>
  </ModalFrame>;
}
