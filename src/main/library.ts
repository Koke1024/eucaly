import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { settingsSchema, tagsSchema } from '../shared/settings-schema';
import { orderedCommands } from '../shared/launch';
import { launchSchema } from '../shared/launch-schema';
import type { DiskState, ProcessDefinition, Settings } from '../shared/types';
import { atomicJSON, type Store } from './store';

const template = z.object({
  id: z.string().uuid(), name: z.string().trim().min(1).max(120),
  commands: z.array(z.object({
    id: z.string().uuid(), name: z.string().min(1).max(120), command: z.string().min(1).max(65536),
    working_dir: z.string().nullable(), tags: tagsSchema, favorite: z.boolean(), lesser: z.boolean(),
    restart_when_changed: z.array(z.string()), auto_restart: z.boolean()
  })).min(1).max(500),
  services: launchSchema.shape.services,
  groups: z.array(z.object({ id: z.string().uuid(), name: z.string(), ids: z.array(z.string().uuid()) }))
});
const portable = z.object({ format: z.literal('eucaly-settings-1'), settings: settingsSchema, templates: z.array(template).max(100) });
type Data = z.infer<typeof portable>;
type Event = { time: number; action: string; name: string };
type Archive = { saved: { id: string; time: number; data: Data }[]; events: Event[] };

export class Library {
  private archive: Archive = { saved: [], events: [] };
  private previous: DiskState;
  private file: string;
  constructor(private store: Store) {
    this.file = path.join(store.directory, 'preferences-history.json');
    if (fs.existsSync(this.file)) {
      try {
        const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (Array.isArray(data.saved) && Array.isArray(data.events)) this.archive = data;
      } catch { /* A damaged history must not prevent startup. */ }
    }
    this.previous = structuredClone(store.state);
  }
  snapshot(state = this.store.state): Data {
    return { format: 'eucaly-settings-1', settings: structuredClone(state.settings), templates: structuredClone(state.templates ?? []) };
  }
  list() {
    return { backups: this.archive.saved.map(({ id, time }) => ({ id, time })), events: this.archive.events, templates: (this.store.state.templates ?? []).map(({ id,name,commands }) => ({ id,name,count:commands.length })) };
  }
  private remember(data: Data, time: number) {
    const id = randomUUID();
    this.archive.saved.unshift({ id, time, data });
    this.archive.saved.length = Math.min(this.archive.saved.length, 15);
    return { id, time };
  }
  backup() {
    const previous = [...this.archive.saved];
    const saved = this.remember(this.snapshot(), Date.now());
    try { atomicJSON(this.file, this.archive); }
    catch (error) { this.archive.saved = previous; throw error; }
    return saved;
  }
  capture() {
    const before = this.previous, current = this.store.state;
    const time = Date.now(), entries: Event[] = [];
    const record = (action: string, name = '') => entries.push({ time, action, name });
    const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
    const settings = differs(before.settings, current.settings), templates = differs(before.templates, current.templates);
    if (settings || templates) {
      this.remember(this.snapshot(before), time);
      if (settings) record('Settings changed', Object.keys(current.settings).filter(key => differs(before.settings[key as keyof Settings], current.settings[key as keyof Settings])).join(', '));
      if (templates) record('Templates changed');
    }
    const now = new Map(current.processes.map(p => [p.id, p]));
    for (const p of before.processes) {
      const next = now.get(p.id); now.delete(p.id);
      if (p.kind === 'command' && !next) record('Command deleted', p.name);
      else if (p.kind === 'command' && differs(p, next)) record('Command changed', p.name);
    }
    for (const p of now.values()) if (p.kind === 'command') record('Command added', p.name);
    for (const old of before.projects) {
      const next = current.projects.find(p => p.id === old.id);
      if (!next) record('Project removed', old.name);
      else if (differs(old, next) || differs(before.profiles?.[old.id], current.profiles?.[old.id])) record('Project changed', next.name);
    }
    this.previous = structuredClone(current);
    if (entries.length) {
      this.archive.events = [...entries, ...this.archive.events].slice(0,200);
      atomicJSON(this.file, this.archive);
    }
  }
  restore(id: string) {
    const data = this.archive.saved.find(row => row.id === id)?.data;
    if (!data) throw new Error('Backup not found.');
    this.apply(data);
  }
  removeTemplate(id: string) {
    const items = this.store.state.templates ?? [];
    if (!items.some(t => t.id === id)) throw new Error('Template not found.');
    this.store.state.templates = items.filter(t => t.id !== id);
  }
  apply(input: unknown) {
    const data = portable.parse(input);
    this.store.state.settings = data.settings;
    this.store.state.templates = data.templates;
  }
  createTemplate(projectId: string, name: string) {
    const state = this.store.state, pr = state.projects.find(p => p.id === projectId);
    if (!pr) throw new Error('Project not found.');
    const commands = state.processes.filter(p => p.kind === 'command' && p.projectId === projectId && !p.removedFromConfig)
      .sort((a,b) => a.order - b.order).map(p => ({ ...p, working_dir: p.working_dir && path.isAbsolute(p.working_dir) ? path.relative(pr.root,p.working_dir) : p.working_dir }));
    if (!commands.length) throw new Error('No commands to save.');
    if ((state.templates?.length ?? 0) >= 100) throw new Error('Template limit reached.');
    // The schema strips credentials, approvals, environment variables and machine-specific IDs.
    const saved = template.parse({ id: randomUUID(), name, commands, services: pr.services ?? {}, groups: pr.groups ?? [] });
    (state.templates ??= []).push(saved);
    return { id: saved.id, name: saved.name, count: saved.commands.length };
  }
  useTemplate(projectId: string, id: string) {
    const state = this.store.state, pr = state.projects.find(p => p.id === projectId);
    if (!pr) throw new Error('Project not found.');
    const item = template.parse(state.templates?.find(t => t.id === id));
    const ids = new Map(item.commands.map(c => [c.id, randomUUID()]));
    if (ids.size !== item.commands.length) throw new Error('Invalid template.');
    const remap = (list: string[]) => list.flatMap(key => ids.has(key) ? [ids.get(key)!] : []);
    const commands: ProcessDefinition[] = item.commands.map((c, i) => ({ ...c, id: ids.get(c.id)!, projectId,
      env: {}, kind: 'command', source: 'local', auto_start: false, order: state.processes.length + i }));
    const services = Object.fromEntries(Object.entries(item.services).filter(([key]) => ids.has(key))
      .map(([key,s]) => [ids.get(key)!, { ...s, dependencies: remap(s.dependencies) }]));
    orderedCommands(commands, services);
    state.processes.push(...commands);
    pr.services = { ...pr.services, ...services };
    pr.groups = [...pr.groups ?? [], ...item.groups.map(g => ({ ...g, id: randomUUID(), ids: remap(g.ids) })).filter(g => g.ids.length)];
    return { projectId, commandIds: commands.map(c => c.id) };
  }
}
export type Template = z.infer<typeof template>;
