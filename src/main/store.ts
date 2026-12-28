import { translator, systemLanguage } from '../shared/i18n';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DiskState, Settings } from '../shared/types';

export const defaultSettings: Settings = { language: 'system', notifications: 'Important', desktopNotifications: true, bell: false, maxConcurrent: 32, fontSize: 13, editor: '', editorArgs: ['{path}:{line}'], externalTerminal: '', externalTerminalArgs: ['{root}'], shortcuts: { palette: 'Mod+k', focus: 'Ctrl+\\', start: 's', startAll: 'a', stopAll: 'p', restart: 'r', clear: 'c', search: 'Mod+f' } };
export function atomicJSON(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}
export class Store {
  state: DiskState;
  constructor(public directory: string) {
    const file = path.join(directory, 'state.json');
    if (fs.existsSync(file)) {
      const state = JSON.parse(fs.readFileSync(file, 'utf8')) as DiskState;
      if (state.version !== 1 || !Array.isArray(state.projects) || !Array.isArray(state.processes) || !Array.isArray(state.workspaces)) throw new Error('Unsupported or invalid state.json. Restore a backup or use another EUCALY_HOME.');
      this.state = { ...state, settings: { ...defaultSettings, ...state.settings, shortcuts: { ...defaultSettings.shortcuts, ...state.settings?.shortcuts } } };
      // Version 1 state from older apps predates command tags.
      for (const process of this.state.processes) process.tags ??= [];
    } else this.state = { version: 1, workspaces: [{ id: randomUUID(), name: translator(systemLanguage())('Personal workspace') }], projects: [], processes: [], settings: structuredClone(defaultSettings) };
  }
  save() { atomicJSON(path.join(this.directory, 'state.json'), this.state); }
}
