import { LaunchSettings } from './launch-settings';
import { Library } from './library';
import { ManagedUi } from './managed-ui';
import { ProtectedVariables, type Credential, protectedInput } from './protected-variables';
import { preflight, checkPort } from './diagnostics';
import type { Diagnostics } from '../shared/diagnostics';
import { HealthMonitor } from './health';
import { diagnostic, resolveLanguage, systemLanguage, translator } from '../shared/i18n';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { nativePty as pty, type IPty } from './pty';
import chokidar, { type FSWatcher } from 'chokidar';
import { parseDocument } from 'yaml';
import { z } from 'zod';
import { Store, atomicJSON } from './store';
import {
  configSchema,
  readConfig,
  isTrusted,
  executionHash,
  commandRevision,
  resolveWorkingDir,
  watchPattern,
  isWithin,
  MAX_CONFIG_BYTES
} from './config';
import { settingsSchema, settingsPatchSchema, commandUpdateSchema, tagsSchema } from '../shared/settings-schema';
import { OutputBuffer } from './output';
import { orderedCommands, type Launch } from '../shared/launch';
import { groupChange, groupControl } from '../shared/launch-schema';
import { expectedPort, listening } from './launch';
import { ProjectLogs } from './logs';
import { RunHistory } from './history';
import type { ResourceSample, RunTrigger } from '../shared/monitor';
import { systemProcesses, descendants, listeningPorts, terminateOwnedTree } from './activity';
import {
  VERSION,
  type AppEvent,
  type AppState,
  type ProcessDefinition,
  type Project,
  type RuntimeView,
  type ActivityRow,
  type Settings
} from '../shared/types';
import { canBatch, type BatchAction } from '../shared/batch';

interface Runtime extends RuntimeView {
  handle?: IPty;
  output: OutputBuffer;
  intentional: boolean;
  timer?: NodeJS.Timeout;
  watcher?: FSWatcher;
  watchTimers: Set<NodeJS.Timeout>;
  restartTimes: number[];
  identity?: string;
}
const idSchema = z.string().uuid();
export class Manager extends EventEmitter {
  private readonly systemLanguage = systemLanguage();
  get language() {
    return resolveLanguage(this.store.state.settings.language, this.systemLanguage);
  }
  private get t() {
    return translator(this.language);
  }
  runtimes = new Map<string, Runtime>();
  private locks = new Map<string, Promise<unknown>>();
  private configWatchers = new Map<string, FSWatcher>();
  private configTimers = new Map<string, NodeJS.Timeout>();
  private closing = false;
  private monitor?: NodeJS.Timeout;
  private measuring = false;
  readonly resources = new Map<string, ResourceSample[]>();
  private errorTimer?: NodeJS.Timeout;
  private readonly health = new HealthMonitor();
  async diagnostics(id: string): Promise<Diagnostics> {
    const p = this.definition(id),
      project = this.project(p.projectId);
    const { environment, profiles, services } = this.launch(project.id);
    const env = { ...p.env, ...(environment !== 'default' ? profiles[environment] : {}) };
    const check = preflight(p, project.root, env);
    const port = expectedPort(p.command, env, services[id]);
    if (port && !this.runtime(id).pid) Object.assign(check, await this.inspectPort(port));
    const stats = this.health.stats(id);
    const lines = this.projectLogs(project.id)
      .read()
      .lines.filter((line) => line.source === id && line.time >= (stats.since ?? 0))
      .slice(-12)
      .map((line) => line.text);
    return { ...stats, check, lines };
  }
  async inspectPort(port: number) {
    const result: Pick<Diagnostics['check'], 'port' | 'busy' | 'owner'> = {};
    await checkPort(
      port,
      this.store.state.processes.flatMap((item) => {
        const pid = this.runtime(item.id).pid;
        return pid ? [{ pid, name: item.name, project: this.project(item.projectId).name }] : [];
      }),
      result
    );
    return result;
  }
  private logs = new Map<string, ProjectLogs>();
  readonly history: RunHistory;
  readonly library: Library;
  readonly ui = new ManagedUi(this);
  readonly launchSettings = new LaunchSettings(this);
  private readonly protectedVariables: ProtectedVariables;
  constructor(
    public store: Store,
    credential?: Credential
  ) {
    super();
    this.library = new Library(store);
    this.history = new RunHistory(store.directory);
    this.protectedVariables = new ProtectedVariables(this, credential, () =>
      this.notice(this.t('Protected variables'), this.t('Credential removal failed.'), 'important')
    );
  }
  projectLogs(projectId: string) {
    this.project(projectId);
    let logs = this.logs.get(projectId);
    if (!logs) {
      logs = new ProjectLogs();
      this.logs.set(projectId, logs);
    }
    return logs;
  }
  emitEvent(event: AppEvent) {
    this.emit('event', event);
  }
  changed() {
    this.store.save();
    this.library.capture();
    this.emitEvent({ type: 'state' });
  }
  notice(title: string, body: string, level: 'info' | 'important' = 'info', processId?: string) {
    const setting = this.store.state.settings.notifications;
    if (setting === 'None' || (level === 'info' && setting !== 'All')) return;
    this.emitEvent({
      type: 'notice',
      id: randomUUID(),
      processId,
      title,
      body,
      level,
      time: new Date().toISOString()
    });
  }
  definition(id: string) {
    const p = this.store.state.processes.find((p) => p.id === id);
    if (!p) throw new Error('Process not found.');
    return p;
  }
  project(id: string) {
    const p = this.store.state.projects.find((p) => p.id === id);
    if (!p) throw new Error('Project not found.');
    return p;
  }
  runtime(id: string) {
    let runtime = this.runtimes.get(id);
    if (!runtime) {
      this.definition(id);
      runtime = {
        id,
        status: 'stopped',
        restarts: 0,
        cols: 100,
        rows: 30,
        owned: false,
        intentional: false,
        restartTimes: [],
        watchTimers: new Set(),
        output: new OutputBuffer()
      };
      this.runtimes.set(id, runtime);
    }
    return runtime;
  }
  view(): AppState {
    const { profiles, templates, secrets, ...publicState } = this.store.state;
    return {
      ...publicState,
      systemLanguage: this.systemLanguage,
      versionString: VERSION,
      platform: process.platform,
      trusted: Object.fromEntries(this.store.state.processes.map((p) => [p.id, isTrusted(p)])),
      runtimes: this.store.state.processes.map((p) => {
        const { handle, output, intentional, timer, watcher, watchTimers, restartTimes, identity, ...view } =
          this.runtime(p.id);
        if (view.status === 'running' && p.kind === 'command') view.localUrl = output.localUrl;
        return {
          ...view,
          secretNames: Object.keys(secrets?.[p.id] || {}),
          ...this.logs.get(p.projectId)?.unread(p.id)
        };
      })
    };
  }
  async init() {
    const file = path.join(this.store.directory, 'sessions.json');
    if (fs.existsSync(file)) {
      const records: Array<{ id: string; pid: number; identity: string; startedAt: string }> = JSON.parse(
        fs.readFileSync(file, 'utf8')
      );
      const rows = await systemProcesses();
      for (const record of records)
        if (
          this.store.state.processes.some((p) => p.id === record.id) &&
          rows.some((p) => p.pid === record.pid && p.identity === record.identity)
        ) {
          const r = this.runtime(record.id);
          Object.assign(r, record, { status: 'adopted', owned: false });
          this.history.recover(record.id, record.pid, record.startedAt);
          this.append(
            r,
            '\r\n\x1b[33m' +
              this.t('Recovered process: no owned PTY handle. Output and ordinary Stop/Restart are unavailable.') +
              '\x1b[0m\r\n'
          );
        }
    }
    for (const project of this.store.state.projects) {
      await this.syncConfig(project.id);
      this.watchConfig(project.id);
    }
    for (const project of this.store.state.projects) await this.batch(project.id, 'start-auto');
    let last = Date.now();
    this.monitor = setInterval(() => {
      const now = Date.now();
      if (now - last > 12000) this.emitEvent({ type: 'resume' });
      last = now;
      void this.measure().catch(() => {});
    }, 2500);
    this.monitor.unref();
  }
  private journal() {
    atomicJSON(
      path.join(this.store.directory, 'sessions.json'),
      [...this.runtimes.values()]
        .filter((r) => r.pid && r.identity && ['running', 'adopted'].includes(r.status))
        .map((r) => ({ id: r.id, pid: r.pid, identity: r.identity, startedAt: r.startedAt }))
    );
  }
  private exclusive<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const next = (this.locks.get(id) ?? Promise.resolve()).catch(() => {}).then(fn);
    this.locks.set(id, next);
    void next
      .finally(() => {
        if (this.locks.get(id) === next) this.locks.delete(id);
      })
      .catch(() => {});
    return next;
  }
  async addProject(input: unknown): Promise<Project> {
    const data = z
      .object({ root: z.string().min(1), workspaceId: idSchema, name: z.string().optional() })
      .parse(input);
    if (!this.store.state.workspaces.some((w) => w.id === data.workspaceId)) throw new Error('Workspace not found.');
    const root = fs.realpathSync(data.root);
    if (!fs.statSync(root).isDirectory()) throw new Error('Select a project directory.');
    if (this.store.state.projects.some((p) => p.root === root))
      throw new Error('This directory is already a project.');
    const project = { id: randomUUID(), workspaceId: data.workspaceId, root, name: data.name || path.basename(root) };
    this.store.state.projects.push(project);
    await this.syncConfig(project.id);
    this.watchConfig(project.id);
    this.changed();
    return project;
  }
  async updateProject(input: unknown) {
    const data = z
      .object({
        id: idSchema,
        name: z.string().trim().min(1).optional(),
        workspaceId: idSchema.optional(),
        collapsed: z.boolean().optional(),
        pinned: z.boolean().optional()
      })
      .parse(input);
    if (data.workspaceId && !this.store.state.workspaces.some((w) => w.id === data.workspaceId))
      throw new Error('Workspace not found.');
    Object.assign(this.project(data.id), data);
    this.changed();
  }
  moveProject(input: unknown) {
    const data = z
      .object({ id: idSchema, workspaceId: idSchema, targetId: idSchema, position: z.enum(['before', 'after']) })
      .strict()
      .parse(input);
    const project = this.project(data.id);
    const target = this.project(data.targetId);
    if (!!project.pinned !== !!target.pinned) throw new Error('Reorder projects within the same pin group.');
    if (project.workspaceId !== data.workspaceId || target.workspaceId !== data.workspaceId)
      throw new Error('Projects must belong to the current workspace. Refresh and try again.');
    if (project.id === target.id) return;
    // The persisted array is the canonical sidebar order. Move relative to the
    // latest target rather than replacing a stale client-side list of IDs.
    const projects = this.store.state.projects.filter((p) => p.id !== project.id);
    projects.splice(projects.findIndex((p) => p.id === target.id) + (data.position === 'after' ? 1 : 0), 0, project);
    if (projects.every((p, index) => p.id === this.store.state.projects[index].id)) return;
    const previous = this.store.state.projects;
    this.store.state.projects = projects;
    try {
      this.changed();
    } catch (error) {
      this.store.state.projects = previous;
      throw error;
    }
  }
  saveGroup(input: unknown) {
    const { projectId, id, name, ids } = groupChange.parse(input);
    const project = this.project(projectId);
    const groups = project.groups || [];
    if (id && !groups.some((g) => g.id === id)) throw new Error('Group no longer exists.');
    if (groups.some((g) => g.id !== id && g.name.toLowerCase() === name.toLowerCase()))
      throw new Error('Group name already in use.');
    const valid = new Set(
      this.store.state.processes.filter((p) => p.projectId === projectId && p.kind === 'command').map((p) => p.id)
    );
    if (ids.some((member) => !valid.has(member))) throw new Error('Choose commands from this project.');
    const group = { id: id || randomUUID(), name, ids: [...new Set(ids)] };
    project.groups = id ? groups.map((g) => (g.id === id ? group : g)) : [...groups, group];
    this.changed();
    return group;
  }
  removeGroup(input: unknown) {
    const { projectId, id } = z.object({ projectId: idSchema, id: idSchema }).strict().parse(input);
    const project = this.project(projectId);
    project.groups = project.groups?.filter((g) => g.id !== id);
    this.changed();
  }
  async controlGroup(input: unknown) {
    const { projectId, groupId, action } = groupControl.parse(input);
    const project = this.project(projectId);
    const group = project.groups?.find((g) => g.id === groupId);
    if (!group?.ids.length) throw new Error('Group is empty or no longer exists.');
    // Check all members before doing any work, including live production processes
    // that predate an environment switch. Each individual action rechecks as well.
    for (const key of group.ids) this.requireProductionConfirmation(this.definition(key), false, action !== 'start');
    const results = await this.batch(
      projectId,
      action === 'start' ? 'start-all' : action === 'stop' ? 'stop-all' : 'restart-all',
      group.ids
    );
    return { groupId, results };
  }
  private disposeRuntime(id: string) {
    this.runtimes.get(id)?.output.dispose();
    this.protectedVariables.forget(id);
    this.health.forget(id);
    this.runtimes.delete(id);
  }
  private discardProcess(p: ProcessDefinition) {
    const project = this.project(p.projectId);
    for (const group of project.groups || []) group.ids = group.ids.filter((id) => id !== p.id);
    if (project.services) {
      delete project.services[p.id];
      for (const s of Object.values(project.services)) s.dependencies = s.dependencies.filter((id) => id !== p.id);
    }
    this.logs.get(p.projectId)?.clear(p.id);
    this.disposeRuntime(p.id);
    this.store.state.processes = this.store.state.processes.filter((x) => x.id !== p.id);
  }
  async removeProject(id: string, confirmed = false) {
    this.project(id);
    const processes = this.store.state.processes.filter((p) => p.projectId === id);
    if (processes.some((p) => this.runtime(p.id).status === 'adopted'))
      throw new Error('Project has adopted processes; wait for them to exit before removing it.');
    for (const p of processes) {
      if (['running', 'restarting'].includes(this.runtime(p.id).status))
        this.requireProductionConfirmation(p, confirmed, true);
    }
    for (const p of processes) await this.stop(p.id);
    for (const p of processes) this.disposeRuntime(p.id);
    if (this.store.state.profiles) delete this.store.state.profiles[id];
    this.resources.delete(id);
    this.logs.delete(id);
    this.history.remove(id);
    this.store.state.processes = this.store.state.processes.filter((p) => p.projectId !== id);
    this.store.state.projects = this.store.state.projects.filter((p) => p.id !== id);
    await this.configWatchers.get(id)?.close();
    this.configWatchers.delete(id);
    clearTimeout(this.configTimers.get(id));
    this.configTimers.delete(id);
    this.changed();
  }
  workspace(action: string, input: unknown) {
    const data = z
      .object({ id: idSchema.optional(), name: z.string().trim().min(1).max(80).optional() })
      .parse(input);
    if (action === 'add') {
      if (!data.name) throw new Error('Name is required.');
      const w = { id: randomUUID(), name: data.name };
      this.store.state.workspaces.push(w);
      this.changed();
      return w;
    }
    const w = this.store.state.workspaces.find((w) => w.id === data.id);
    if (!w) throw new Error('Workspace not found.');
    if (action === 'remove') {
      if (this.store.state.workspaces.length === 1 || this.store.state.projects.some((p) => p.workspaceId === w.id))
        throw new Error('Only an empty, non-final workspace can be removed.');
      this.store.state.workspaces = this.store.state.workspaces.filter((x) => x !== w);
    } else if (data.name) w.name = data.name;
    this.changed();
  }
  async syncConfig(projectId: string) {
    const project = this.project(projectId);
    try {
      const config = readConfig(project.root);
      if (config.name) project.name = config.name;
      project.icon = config.icon;
      project.icon_initials = config.icon_initials;
      const found = new Set<string>();
      let changed = false;
      for (const [name, definition] of Object.entries(config.processes)) {
        let p = this.store.state.processes.find(
          (p) => p.projectId === projectId && p.source === 'yaml' && p.yamlKey === name
        );
        if (!p) {
          p = {
            ...definition,
            id: randomUUID(),
            projectId,
            name,
            kind: 'command',
            source: 'yaml',
            yamlKey: name,
            favorite: false,
            lesser: false,
            tags: [],
            order: this.store.state.processes.length
          };
          this.store.state.processes.push(p);
          changed = true;
        } else {
          if (executionHash(p) !== executionHash(definition)) changed = true;
          Object.assign(p, definition, { name, removedFromConfig: false });
        }
        found.add(p.id);
      }
      for (const p of [...this.store.state.processes])
        if (p.projectId === projectId && p.source === 'yaml' && !found.has(p.id)) {
          if (['running', 'adopted', 'restarting'].includes(this.runtime(p.id).status)) {
            p.removedFromConfig = true;
            p.approvedHash = undefined;
          } else this.discardProcess(p);
          changed = true;
        }
      project.configError = undefined;
      if (changed) {
        project.configUpdated = new Date().toISOString();
        this.notice(
          this.t('Configuration updated'),
          this.t('{project}: review changed commands before starting them.', { project: project.name })
        );
      }
    } catch (e) {
      project.configError = (e as Error).message;
      this.notice(
        this.t('Configuration needs attention'),
        `${project.name}: ${diagnostic(this.t, project.configError)}`,
        'important'
      );
    }
    this.changed();
  }
  private watchConfig(id: string) {
    const project = this.project(id);
    const watcher = chokidar.watch(project.root, { depth: 0, ignoreInitial: true, followSymlinks: false });
    watcher.on('all', (_event, file) => {
      if (path.basename(file) !== 'eucaly.yml' || this.closing) return;
      clearTimeout(this.configTimers.get(id));
      this.configTimers.set(
        id,
        setTimeout(() => void this.syncConfig(id).catch(() => {}), 200)
      );
    });
    watcher.on('error', (e) => this.notice(this.t('Config watcher error'), String(e), 'important'));
    this.configWatchers.set(id, watcher);
  }
  private writeYaml(p: ProcessDefinition, remove = false, oldKey?: string) {
    const project = this.project(p.projectId);
    const file = path.join(project.root, 'eucaly.yml');
    readConfig(project.root); // Refuse to overwrite malformed or oversized configurations.
    const doc = parseDocument(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
    if (!doc.contents) doc.set('processes', {});
    if (oldKey && oldKey !== p.name) doc.deleteIn(['processes', oldKey]);
    if (remove) doc.deleteIn(['processes', p.yamlKey!]);
    else {
      if (p.name !== oldKey && doc.hasIn(['processes', p.name]))
        throw new Error('A YAML command already has that name.');
      doc.setIn(
        ['processes', p.name],
        configSchema.parse({
          command: p.command,
          working_dir: p.working_dir,
          auto_start: p.auto_start,
          auto_restart: p.auto_restart,
          restart_when_changed: p.restart_when_changed,
          env: p.env
        })
      );
    }
    const output = doc.toString();
    if (Buffer.byteLength(output) > MAX_CONFIG_BYTES) throw new Error('Configuration exceeds 1 MiB.');
    const tmp = `${file}.${randomUUID()}.tmp`;
    fs.writeFileSync(tmp, output, { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  async saveProcess(input: unknown, approve = true) {
    const data = configSchema
      .extend({
        id: idSchema.optional(),
        projectId: idSchema,
        name: z.string().trim().min(1).max(120),
        favorite: z.boolean().default(false),
        lesser: z.boolean().default(false),
        tags: tagsSchema.optional(),
        order: z.number().optional()
      })
      .parse(input);
    const project = this.project(data.projectId);
    resolveWorkingDir(project.root, data.working_dir);
    if (data.id) {
      const previous = this.definition(data.id);
      if (previous.projectId !== data.projectId) throw new Error('Cannot change a process project.');
      const next = { ...previous, ...data, tags: data.tags ?? previous.tags };
      const executionChanged = executionHash(next) !== executionHash(previous);
      next.approvedHash =
        approve && (executionChanged || previous.removedFromConfig) ? executionHash(next) : previous.approvedHash;
      next.removedFromConfig = false;
      if (next.source === 'yaml' && (executionChanged || next.name !== previous.name || previous.removedFromConfig)) {
        this.writeYaml(next, false, previous.yamlKey);
        next.yamlKey = next.name;
      }
      Object.assign(previous, next);
      this.changed();
      return previous;
    }
    const p: ProcessDefinition = {
      ...data,
      tags: data.tags ?? [],
      id: randomUUID(),
      kind: 'command',
      source: 'local',
      order: data.order ?? this.store.state.processes.length,
      approvedHash: approve ? executionHash(data) : undefined
    };
    this.store.state.processes.push(p);
    this.changed();
    return p;
  }
  moveProcess(input: unknown) {
    const data = z.object({ id: idSchema, targetId: idSchema, after: z.boolean() }).strict().parse(input);
    const from = this.definition(data.id),
      to = this.definition(data.targetId);
    if (from === to || from.projectId !== to.projectId) return;
    const items = this.store.state.processes
      .filter((p) => p.projectId === from.projectId && p !== from)
      .sort((a, b) => a.order - b.order);
    items.splice(items.indexOf(to) + Number(data.after), 0, from);
    from.favorite = to.favorite;
    if (!from.favorite && from.kind === to.kind) from.lesser = to.lesser;
    items.forEach((p, order) => (p.order = order));
    this.changed();
  }
  organize(input: unknown) {
    const data = z
      .object({
        id: idSchema,
        name: z.string().trim().min(1).max(120).optional(),
        favorite: z.boolean().optional(),
        lesser: z.boolean().optional(),
        tags: tagsSchema.optional(),
        order: z.number().optional()
      })
      .parse(input);
    const p = this.definition(data.id);
    if (data.name && p.source === 'yaml') this.writeYaml({ ...p, name: data.name }, false, p.yamlKey);
    Object.assign(p, data);
    if (p.source === 'yaml' && data.name) p.yamlKey = data.name;
    this.changed();
  }
  async removeProcess(id: string, confirmed = false) {
    const p = this.definition(id);
    if (['running', 'restarting'].includes(this.runtime(id).status)) await this.stopRequested(id, confirmed);
    else await this.stop(id);
    if (p.source === 'yaml' && !p.removedFromConfig) this.writeYaml(p, true);
    this.discardProcess(p);
    this.changed();
  }
  trust(id: string, expectedHash: string) {
    const p = this.definition(id);
    if (p.removedFromConfig) throw new Error('Command has been removed from eucaly.yml.');
    if (executionHash(p) !== expectedHash) throw new Error('Command changed during review. Review it again.');
    p.approvedHash = expectedHash;
    this.changed();
  }
  review(id: string) {
    const p = this.definition(id);
    return { ...p, hash: executionHash(p) };
  }
  getCommand(id: string) {
    const p = this.definition(id);
    if (p.kind !== 'command') throw new Error('This operation requires a Command, not an interactive Terminal.');
    return { ...p, hash: executionHash(p), revision: commandRevision(p), trusted: isTrusted(p) };
  }
  async updateCommand(input: unknown) {
    const { id, expectedRevision, patch } = commandUpdateSchema.parse(input);
    return this.exclusive(id, async () => {
      const initial = this.getCommand(id);
      // Organization is local metadata, so it never rewrites or approves YAML commands.
      if (Object.keys(patch).every((key) => ['tags', 'favorite', 'lesser', 'order'].includes(key))) {
        if (initial.revision !== expectedRevision)
          throw new Error(
            'Command changed since it was read. Get the command again and apply the patch to its new revision.'
          );
        this.organize({ id, ...patch });
        return this.getCommand(id);
      }
      // Incorporate pending external YAML edits before applying optimistic concurrency.
      if (initial.source === 'yaml') {
        await this.syncConfig(initial.projectId);
        if (this.project(initial.projectId).configError)
          throw new Error('Fix the YAML configuration error before updating this command.');
      }
      const p = this.getCommand(id);
      if (p.revision !== expectedRevision)
        throw new Error(
          'Command changed since it was read. Get the command again and apply the patch to its new revision.'
        );
      const {
        projectId,
        name,
        command,
        working_dir,
        auto_start,
        auto_restart,
        restart_when_changed,
        env,
        favorite,
        lesser,
        tags,
        order
      } = p;
      await this.saveProcess(
        {
          id,
          projectId,
          name,
          command,
          working_dir,
          auto_start,
          auto_restart,
          restart_when_changed,
          env,
          favorite,
          lesser,
          tags,
          order,
          ...patch
        },
        false
      );
      return this.getCommand(id);
    });
  }
  async terminal(projectId: string) {
    this.project(projectId);
    const p: ProcessDefinition = {
      id: randomUUID(),
      projectId,
      name: this.t('Terminal'),
      kind: 'terminal',
      source: 'local',
      command: '',
      working_dir: null,
      auto_start: false,
      auto_restart: false,
      restart_when_changed: [],
      env: {},
      favorite: false,
      lesser: false,
      tags: [],
      order: this.store.state.processes.length
    };
    p.approvedHash = executionHash(p);
    this.store.state.processes.push(p);
    this.changed();
    await this.start(p.id);
    return p;
  }
  async protect(input: unknown) {
    const data = protectedInput.parse(input);
    return this.exclusive(data.id, () => this.protectedVariables.save(data));
  }
  launch(projectId: string) {
    return this.launchSettings.get(projectId);
  }
  saveLaunch(input: unknown) {
    this.launchSettings.save(input);
  }
  private async checkDependencies(id: string, services: Launch['services']) {
    const deps = services[id]?.dependencies ?? [];
    const deadline = Date.now() + 8000;
    await Promise.all(
      deps.map(async (dep) => {
        const r = this.runtime(dep);
        while (!this.closing && r.pid && Date.now() < deadline) {
          if (await this.health.measure(r, services[dep])) return;
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        throw new Error(this.t('Dependency not ready: {name}', { name: this.definition(dep).name }));
      })
    );
  }
  private requireProductionConfirmation(p: ProcessDefinition, confirmed: boolean, restart = false) {
    if (
      !confirmed &&
      p.kind === 'command' &&
      (this.project(p.projectId).environment === 'production' ||
        (restart && this.runtime(p.id).environment === 'production'))
    )
      throw new Error(this.t('Confirm production actions in the desktop app.'));
  }
  start(id: string, confirmed = false) {
    return this.exclusive(id, () => this.startInternal(id, 'start', confirmed));
  }
  private async startInternal(id: string, trigger: RunTrigger, confirmed = false) {
    const automatic = trigger !== 'start';
    if (this.closing) throw new Error('Application is shutting down.');
    const p = this.definition(id);
    const r = this.runtime(id);
    if (r.status === 'running' || r.status === 'adopted') return;
    if (!isTrusted(p)) throw new Error('Review and trust this command before starting it.');
    if (
      this.store.state.processes.filter(
        (p) => p.id !== id && ['running', 'adopted', 'restarting'].includes(this.runtime(p.id).status)
      ).length >= this.store.state.settings.maxConcurrent
    )
      throw new Error('Concurrent process limit reached. Change the limit in Settings.');
    this.requireProductionConfirmation(p, confirmed);
    const expectedHash = executionHash(p);
    const project = this.project(p.projectId);
    const config = this.launch(p.projectId);
    const profile =
      p.kind === 'command' && config.environment !== 'default' ? config.profiles[config.environment] : undefined;
    const service = project.services?.[id];
    const port = expectedPort(p.command, { ...p.env, ...profile }, service);
    const revision = project.services;
    clearTimeout(r.timer);
    r.intentional = false;
    r.status = 'restarting';
    if (!automatic) {
      r.restartTimes = [];
      r.restarts = 0;
    }
    const shell = process.platform === 'win32' ? process.env.COMSPEC || 'cmd.exe' : process.env.SHELL || '/bin/sh';
    const args =
      p.kind === 'terminal'
        ? process.platform === 'win32'
          ? []
          : ['-l']
        : process.platform === 'win32'
          ? ['/d', '/s', '/c', p.command]
          : ['-lc', p.command];
    const attempt = Date.now();
    const stats = this.health.stats(id);
    stats.reason = undefined;
    stats.since = attempt;
    try {
      const check = preflight(p, project.root, { ...p.env, ...profile });
      if (check.problem) throw new Error(check.problem);
      // Aliases and shell functions can exist only after the login shell starts.
      if (check.missing && /[\\/]/.test(check.missing))
        throw new Error(this.t('Executable not found: {file}', { file: check.missing }));
      if (service?.dependencies.length) {
        this.emitEvent({ type: 'state' });
        await this.checkDependencies(id, config.services);
      }
      if (port && (await listening(port)))
        throw new Error(this.t('Port {port} is already in use. Check Activity or change the port.', { port }));
      const protectedEnv = this.store.state.secrets?.[id] ? await this.protectedVariables.values(id) : undefined;
      if (!automatic && p.kind === 'command') {
        await r.output.clear();
        this.emitEvent({ type: 'reset', id });
      }
      if (
        this.closing ||
        this.definition(id) !== p ||
        !isTrusted(p) ||
        executionHash(p) !== expectedHash ||
        project.services !== revision ||
        service?.dependencies.some((dep) => !this.runtime(dep).pid)
      )
        throw new Error('Command settings changed during startup. Review them and start again.');
      const cwd = resolveWorkingDir(this.project(p.projectId).root, p.working_dir);
      const env: Record<string, string> = Object.fromEntries(
        Object.entries({
          ...process.env,
          ...p.env,
          ...profile,
          ...protectedEnv,
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
          TERM_PROGRAM: 'Eucaly',
          EUCALY_PROCESS_ID: id
        }).filter((entry): entry is [string, string] => entry[1] !== undefined)
      );
      delete env.ELECTRON_RUN_AS_NODE;
      r.handle = pty.spawn(shell, args, { name: 'xterm-256color', cols: r.cols, rows: r.rows, cwd, env });
      r.pid = r.handle.pid;
      r.status = 'running';
      r.owned = true;
      r.exitCode = undefined;
      r.startedAt = new Date().toISOString();
      r.environment = p.kind === 'command' ? config.environment : undefined;
      r.health = service && service.check !== 'off' ? 'checking' : undefined;
      this.history.start(p, trigger, Date.parse(r.startedAt), r.pid);
      const handle = r.handle;
      r.output.resetLocalUrl();
      handle.onData((data) => {
        if (r.handle !== handle) return;
        const previousUrl = r.output.localUrl;
        this.append(r, data);
        if (r.output.localUrl !== previousUrl) this.emitEvent({ type: 'state' });
      });
      handle.onExit(({ exitCode }) => {
        if (r.handle !== handle) return;
        r.handle = undefined;
        r.health = undefined;
        r.environment = undefined;
        r.owned = false;
        r.pid = undefined;
        r.identity = undefined;
        r.exitCode = exitCode;
        r.status = r.intentional ? 'stopped' : exitCode === 0 ? 'exited' : 'failed';
        this.logs.get(p.projectId)?.finish(id);
        this.history.finish(id, r.status, exitCode);
        void this.closeWatch(r);
        this.journal();
        this.emitEvent({ type: 'state' });
        this.notice(
          this.t('{command} {status}', { command: p.name, status: this.t(r.status) }),
          this.t('Exit code {code}', { code: exitCode }),
          r.status === 'failed' ? 'important' : 'info',
          p.id
        );
        if (!r.intentional && !this.closing) this.scheduleRestart(p, r);
      });
      void systemProcesses()
        .then((rows) => {
          if (r.handle === handle) {
            r.identity = rows.find((row) => row.pid === handle.pid)?.identity;
            this.journal();
          }
        })
        .catch(() => {});
      this.startWatch(p, r);
      this.changed();
      this.notice(this.t('{command} started', { command: p.name }), `PID ${r.pid}`, 'info', id);
    } catch (e) {
      if (r.handle) throw e;
      stats.reason = (e as Error).message;
      r.exitCode = undefined;
      this.history.start(p, trigger, attempt);
      r.status = 'failed';
      r.owned = false;
      const reason = diagnostic(this.t, (e as Error).message);
      this.append(r, '\r\n' + this.t('Failed to start: {reason}', { reason }) + '\r\n');
      this.notice(p.name, reason, 'important', id);
      this.changed();
      throw e;
    }
  }
  private append(r: Runtime, data: string) {
    const p = this.definition(r.id);
    if (p.kind === 'command') {
      this.projectLogs(p.projectId).append(p.id, data);
      if (!this.errorTimer && !this.closing) {
        this.errorTimer = setTimeout(() => {
          this.errorTimer = undefined;
          if (this.store.state.processes.some((proc) => this.logs.get(proc.projectId)?.unread(proc.id)))
            this.emitEvent({ type: 'state' });
        }, 400);
        this.errorTimer.unref();
      }
    }
    r.output.append(data, (seq) => this.emitEvent({ type: 'output', id: r.id, seq, data }));
  }
  private scheduleRestart(p: ProcessDefinition, r: Runtime) {
    if (this.project(p.projectId).environment === 'production') return;
    if (p.kind !== 'command' || !p.auto_restart || !isTrusted(p)) return;
    const now = Date.now();
    r.restartTimes = r.restartTimes.filter((t) => now - t < 60000);
    if (r.restartTimes.length >= 10) {
      r.status = 'exhausted';
      this.notice(
        this.t('Auto-restart paused'),
        this.t('{command} restarted 10 times in 60 seconds. Start manually to reset.', { command: p.name }),
        'important',
        p.id
      );
      this.emitEvent({ type: 'state' });
      return;
    }
    r.status = 'restarting';
    this.emitEvent({ type: 'state' });
    r.timer = setTimeout(() => {
      void this.exclusive(p.id, async () => {
        if (r.intentional || this.closing || !isTrusted(this.definition(p.id))) {
          r.status = 'stopped';
          this.emitEvent({ type: 'state' });
          return;
        }
        r.restartTimes.push(Date.now());
        r.restarts++;
        this.append(
          r,
          `\r\n\x1b[33m── ${this.t('Auto-restart')} ${r.restarts} · ${new Date().toLocaleTimeString(this.language)} ──\x1b[0m\r\n`
        );
        await this.startInternal(p.id, 'auto');
      }).catch((e) => {
        r.status = 'failed';
        this.notice(this.t('Auto-restart failed'), diagnostic(this.t, (e as Error).message), 'important', p.id);
        this.emitEvent({ type: 'state' });
      });
    }, 300);
  }
  stopRequested(id: string, confirmed = false) {
    return this.exclusive(id, async () => {
      this.requireProductionConfirmation(this.definition(id), confirmed, true);
      return this.stopInternal(id);
    });
  }
  stop(id: string) {
    return this.exclusive(id, () => this.stopInternal(id));
  }
  private async stopInternal(id: string) {
    const r = this.runtime(id);
    if (r.status === 'adopted') throw new Error('Cannot stop an adopted process without an owned handle.');
    r.intentional = true;
    clearTimeout(r.timer);
    await this.closeWatch(r);
    const handle = r.handle;
    if (handle) {
      // A short-lived command may exit between the stop request and taskkill.
      // Only suppress the OS error once the matching PTY reports its exit.
      let terminationError: unknown;
      try {
        await terminateOwnedTree(handle.pid, (sig) => handle.kill(sig));
      } catch (error) {
        terminationError = error;
      }
      const deadline = Date.now() + 2500;
      while (r.handle === handle && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 30));
      if (r.handle === handle) throw terminationError ?? new Error('Process did not stop. Restart was cancelled.');
    }
    r.status = 'stopped';
    r.owned = false;
    this.journal();
    this.changed();
  }
  restart(id: string, trigger: 'restart' | 'watch' = 'restart', confirmed = false) {
    return this.exclusive(id, async () => {
      if (!isTrusted(this.definition(id))) throw new Error('Review and trust this command before restarting it.');
      const p = this.definition(id);
      this.requireProductionConfirmation(p, confirmed, true);
      const services = this.project(p.projectId).services;
      if (this.runtime(id).pid && services?.[id]?.dependencies.length) await this.checkDependencies(id, services);
      await this.stopInternal(id);
      this.append(this.runtime(id), '\r\n\x1b[36m── ' + this.t('Restarted') + ' ──\x1b[0m\r\n');
      await this.startInternal(id, trigger, confirmed);
    });
  }
  async batch(projectId: string, action: BatchAction, ids?: string[], confirmed = false) {
    this.project(projectId);
    const results: Array<{ id: string; name: string; result: string }> = [];
    // An empty selection must never fall back to a project-wide operation.
    const selected = ids && new Set(ids);
    const commands = this.store.state.processes.filter(
      (p) => p.projectId === projectId && p.kind === 'command' && (!selected || selected.has(p.id))
    );
    if (selected && selected.size !== commands.length)
      throw new Error('Command selection changed. Check the project and try again.');
    const ordered = orderedCommands(commands, this.project(projectId).services);
    for (const p of action === 'stop-all' ? ordered.reverse() : ordered) {
      const r = this.runtime(p.id);
      const trusted = isTrusted(p);
      if (action !== 'stop-all' && !trusted) {
        results.push({ id: p.id, name: p.name, result: 'skipped: untrusted' });
        continue;
      }
      if (selected && !canBatch(action, p, r, trusted)) {
        results.push({ id: p.id, name: p.name, result: 'skipped: status changed' });
        continue;
      }
      if (action === 'start-auto' && !p.auto_start) continue;
      if (action === 'restart-running' && (!r.owned || r.status !== 'running')) continue;
      if (action === 'stop-all' && !['running', 'adopted', 'restarting'].includes(r.status)) continue;
      try {
        if (action === 'stop-all') await this.stopRequested(p.id, confirmed);
        else if (action.startsWith('restart')) await this.restart(p.id, 'restart', confirmed);
        else await this.start(p.id, confirmed);
        results.push({ id: p.id, name: p.name, result: 'ok' });
      } catch (e) {
        results.push({ id: p.id, name: p.name, result: (e as Error).message });
      }
    }
    return results;
  }
  private startWatch(p: ProcessDefinition, r: Runtime) {
    if (p.kind !== 'command' || !p.restart_when_changed.length) return;
    const root = this.project(p.projectId).root;
    const patterns = p.restart_when_changed.map((pattern) => watchPattern(root, pattern)).filter((p) => p !== null);
    r.watchCount = patterns.length;
    if (!patterns.length) return;
    const watcher = chokidar.watch([...new Set(patterns.map((p) => p.root))], {
      ignoreInitial: true,
      followSymlinks: false
    });
    r.watcher = watcher;
    let stage1 = false,
      stage2 = false;
    const later = (fn: () => void) => {
      const timer = setTimeout(() => {
        r.watchTimers.delete(timer);
        fn();
      }, 500);
      r.watchTimers.add(timer);
    };
    watcher.on('all', (_event, file) => {
      if (r.status !== 'running' || r.intentional || !isTrusted(p)) return;
      const relative = path.relative(root, file).split(path.sep).join('/');
      if (!patterns.some((p) => p.regex.test(relative))) return;
      try {
        if (!isWithin(fs.realpathSync(root), fs.realpathSync(fs.existsSync(file) ? file : path.dirname(file))))
          return;
      } catch {
        return;
      }
      if (stage1) return;
      stage1 = true;
      later(() => {
        stage1 = false;
        if (stage2) return;
        stage2 = true;
        later(() => {
          stage2 = false;
          if (r.status === 'running' && !r.intentional && !this.closing)
            void this.restart(p.id, 'watch').catch((e) =>
              this.notice(this.t('File restart failed'), diagnostic(this.t, (e as Error).message), 'important', p.id)
            );
        });
      });
    });
    watcher.on('error', (error) => this.notice(this.t('File watcher error'), String(error), 'important'));
  }
  private async closeWatch(r: Runtime) {
    for (const timer of r.watchTimers) clearTimeout(timer);
    r.watchTimers.clear();
    const watcher = r.watcher;
    r.watcher = undefined;
    r.watchCount = 0;
    await watcher?.close();
  }
  async snapshot(id: string) {
    return { id, ...(await this.runtime(id).output.snapshot()) };
  }
  async clear(id: string) {
    this.logs.get(this.definition(id).projectId)?.clear(id);
    await this.runtime(id).output.clear();
    this.emitEvent({ type: 'reset', id });
    this.emitEvent({ type: 'state' });
  }
  input(id: string, data: string) {
    const handle = this.runtime(id).handle;
    if (!handle) throw new Error('This session is not running.');
    if (data.length > 1024 * 1024) throw new Error('Input is too large.');
    handle.write(data);
  }
  resize(id: string, cols: number, rows: number) {
    const r = this.runtime(id);
    const width = Math.max(2, Math.min(500, Math.floor(cols)));
    const height = Math.max(1, Math.min(200, Math.floor(rows)));
    if (r.cols === width && r.rows === height) return;
    if (r.handle && process.platform === 'win32') this.logs.get(this.definition(id).projectId)?.expectRepaint(id);
    r.cols = width;
    r.rows = height;
    r.handle?.resize(width, height);
    r.output.resize(width, height);
  }
  async activity() {
    const all = await systemProcesses();
    const rows: ActivityRow[] = [];
    for (const p of this.store.state.processes) {
      const r = this.runtime(p.id);
      if (r.pid && ['running', 'adopted'].includes(r.status))
        rows.push(
          ...descendants(all, r.pid).map((row) => ({ ...row, processId: p.id, processName: p.name, owned: r.owned }))
        );
    }
    await listeningPorts(rows);
    return rows;
  }
  async reconnect() {
    if (this.closing) return;
    await this.measure();
    this.emitEvent({ type: 'state' });
  }
  private async measure() {
    if (this.measuring || this.closing) return;
    this.measuring = true;
    try {
      const [all] = await Promise.all([
        systemProcesses(),
        ...this.store.state.processes.map((p) =>
          this.health.measure(this.runtime(p.id), this.project(p.projectId).services?.[p.id])
        )
      ]);
      for (const r of this.runtimes.values()) {
        if (r.status === 'adopted' && !all.some((p) => p.pid === r.pid && p.identity === r.identity)) {
          r.status = 'exited';
          r.pid = undefined;
          this.history.finish(r.id, 'exited');
          this.journal();
        }
        const tree = r.pid ? descendants(all, r.pid) : [];
        r.cpu = tree.some((p) => p.cpuAvailable !== false) ? tree.reduce((n, p) => n + p.cpu, 0) : undefined;
        r.memory = tree.length ? tree.reduce((n, p) => n + p.memory, 0) : undefined;
      }
      const time = Date.now();
      for (const project of this.store.state.projects) {
        const group = this.store.state.processes
          .filter((p) => p.projectId === project.id)
          .map((p) => this.runtime(p.id))
          .filter((r) => r.pid);
        const series = this.resources.get(project.id) ?? [];
        const cpu = group.some((r) => r.cpu == null) ? undefined : group.reduce((n, r) => n + (r.cpu ?? 0), 0);
        series.push({ time, cpu, memory: group.reduce((n, r) => n + (r.memory ?? 0), 0) });
        if (series.length > 120) series.shift();
        this.resources.set(project.id, series);
      }
      this.emitEvent({ type: 'state' });
    } finally {
      this.measuring = false;
    }
  }
  async killChild(pid: number, confirmed = false) {
    const rows = await this.activity();
    const row = rows.find((p) => p.pid === pid);
    if (!row?.owned || !row.processId) throw new Error('Only owned process trees can be killed.');
    this.requireProductionConfirmation(this.definition(row.processId), confirmed, true);
    if (this.runtime(row.processId).pid === pid) return this.stopRequested(row.processId, confirmed);
    await terminateOwnedTree(pid, () => {});
    this.notice(this.t('Process killed'), `PID ${pid}`);
  }
  settings(input: unknown) {
    const data = settingsSchema.parse(input) as Settings;
    this.store.state.settings = { ...data, language: data.language ?? this.store.state.settings.language };
    this.changed();
  }
  updateSettings(input: unknown) {
    const patch = settingsPatchSchema.parse(input);
    const current = this.store.state.settings;
    this.settings({ ...current, ...patch, shortcuts: { ...current.shortcuts, ...patch.shortcuts } });
    return this.store.state.settings;
  }
  async shutdown() {
    clearTimeout(this.errorTimer);
    this.closing = true;
    clearInterval(this.monitor);
    for (const timer of this.configTimers.values()) clearTimeout(timer);
    await Promise.all([...this.configWatchers.values()].map((w) => w.close()));
    const errors: string[] = [];
    for (const r of this.runtimes.values()) {
      clearTimeout(r.timer);
      if (r.status !== 'adopted')
        try {
          await this.stop(r.id);
        } catch (e) {
          errors.push((e as Error).message);
        }
    }
    this.journal();
    return errors;
  }
}
