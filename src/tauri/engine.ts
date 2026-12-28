// The Tauri host owns this private stdio transport. MCP uses the existing
// authenticated loopback API; it cannot invoke native window/clipboard methods.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { z } from 'zod';
import { Manager } from '../main/manager';
import { Store, hardenDirectory } from '../main/store';
import { detectScripts } from '../main/launch';
import { dispatch, startApi } from '../main/api';
import { isTrusted, isWithin } from '../main/config';

const home = path.resolve(process.env.EUCALY_HOME || path.join(os.homedir(), '.eucaly'));
const lock = path.join(home, 'tauri-engine.lock');
let manager: Manager | undefined;
let api: Awaited<ReturnType<typeof startApi>> | undefined;
let ownsLock = false;
let closing: Promise<void> | undefined;
const send = (value: unknown) => process.stdout.write(JSON.stringify(value) + '\n');
let credentialId = 0;
const requests = new Map<number, (result?: string) => void>();
function credential(action: 'get' | 'set' | 'remove', reference: string, value?: string) {
  return new Promise<string>((resolve, reject) => {
    const request = ++credentialId;
    const timer = setTimeout(() => requests.get(request)?.(), 15000);
    requests.set(request, (result) => {
      requests.delete(request);
      clearTimeout(timer);
      if (result === undefined) reject(new Error('Credential store unavailable.'));
      else resolve(result);
    });
    send({ credential: { request, action, reference, value } });
  });
}
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
};

function acquireHome() {
  hardenDirectory(home);
  try {
    const connection = JSON.parse(fs.readFileSync(path.join(home, 'connection.json'), 'utf8'));
    if (Number.isInteger(connection.pid) && connection.pid > 0 && alive(connection.pid))
      throw new Error(
        'Another Eucaly app is using this EUCALY_HOME. Quit it first, or choose a different EUCALY_HOME.'
      );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  try {
    fs.mkdirSync(lock, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    let owner: number;
    try {
      owner = Number(fs.readFileSync(path.join(lock, 'pid'), 'utf8'));
    } catch {
      throw new Error('Another Eucaly instance is starting. Try again shortly.');
    }
    if (!owner || alive(owner)) throw new Error('Another Eucaly instance is already running.');
    fs.rmSync(lock, { recursive: true });
    fs.mkdirSync(lock, { mode: 0o700 });
  }
  fs.writeFileSync(path.join(lock, 'pid'), String(process.pid), { mode: 0o600 });
  ownsLock = true;
}

async function launchTool(executable: string, args: string[]) {
  if (!executable) throw new Error('Configure this tool in Settings first.');
  await new Promise<void>((resolve, reject) => {
    const child = spawn(executable, args, { detached: true, stdio: 'ignore', shell: false, windowsHide: true });
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
    child.once('error', reject);
  });
}

const templates = new Map([
  ['library.create', 'templates.create'],
  ['library.use', 'templates.apply'],
  ['library.remove', 'templates.delete']
]);

async function request(method: string, input: unknown = {}) {
  if (!manager) throw new Error('Engine not ready.');
  const id = z.object({ id: z.string().uuid() });
  if (method === 'engine.window') {
    const { workspaceId } = z.object({ workspaceId: z.string().uuid() }).parse(input);
    if (!manager.store.state.workspaces.some((w) => w.id === workspaceId)) throw new Error('Workspace not found.');
    return workspaceId;
  }
  if (method === 'project.icon') {
    const project = manager.project(id.parse(input).id);
    if (!project.icon) return null;
    try {
      const file = fs.realpathSync(path.resolve(project.root, project.icon));
      if (!isWithin(fs.realpathSync(project.root), file) || fs.statSync(file).size > 512 * 1024) return null;
      const ext = path.extname(file).slice(1).toLowerCase();
      if (!['png', 'jpg', 'jpeg', 'webp'].includes(ext)) return null;
      return `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${fs.readFileSync(file).toString('base64')}`;
    } catch {
      return null;
    }
  }
  if (method === 'project.reveal') return manager.project(id.parse(input).id).root;
  if (method === 'project.external') {
    const root = manager.project(id.parse(input).id).root;
    const settings = manager.store.state.settings;
    await launchTool(
      settings.externalTerminal,
      settings.externalTerminalArgs.map((arg) => arg.replaceAll('{root}', root))
    );
    return null;
  }
  if (method === 'desktop.recheck') return manager.reconnect();
  if (method === 'ui.reply') return manager.ui.reply(input);
  if (method === 'tray.run') {
    const { id: source, action } = id.extend({ action: z.enum(['start', 'stop']) }).parse(input);
    const p = manager.definition(source),
      project = manager.project(p.projectId);
    const r = manager.runtime(source);
    if (p.kind !== 'command' || r.status === 'adopted')
      throw new Error('Command selection changed. Check the project and try again.');
    if (
      project.environment === 'production' ||
      r.environment === 'production' ||
      (action === 'start' && project.services?.[source]?.dependencies.some((dep) => !manager!.runtime(dep).pid))
    )
      return 'confirm';
    return action === 'start' ? manager.start(source) : manager.stop(source);
  }
  if (method === 'protected.save') return manager.protect(input);
  if (method === 'production.confirm') {
    const action = z
      .object({
        method: z.enum([
          'processes.start',
          'processes.restart',
          'processes.stop',
          'commands.batch',
          'activity.kill',
          'processes.remove',
          'projects.remove',
          'launch.select'
        ]),
        args: z.unknown()
      })
      .parse(input);
    return dispatch(manager, action.method, action.args, true);
  }
  if (method === 'library.export') return manager.library.snapshot();
  if (method === 'library.import') {
    manager.library.apply(input);
    manager.changed();
    return manager.library.list();
  }
  // The native dialog already prompts before restoring. Imports and exports stay private.
  if (method === 'library.restore') {
    await dispatch(manager, 'backups.restore', { id: id.parse(input).id, confirm: true });
    return manager.library.list();
  }
  const templateMethod = templates.get(method);
  if (templateMethod) {
    await dispatch(manager, templateMethod, input);
    return manager.library.list();
  }
  if (method === 'launch.get') return manager.launch(id.parse(input).id);
  if (method === 'launch.save') return manager.saveLaunch(input);
  if (method === 'commands.detect') return detectScripts(manager.project(id.parse(input).id).root);
  if (method === 'file.open') {
    const value = z
      .object({ projectId: z.string().uuid(), path: z.string(), line: z.number().int().positive().default(1) })
      .parse(input);
    const root = fs.realpathSync(manager.project(value.projectId).root);
    const target = fs.realpathSync(path.resolve(root, value.path));
    if (!isWithin(root, target)) throw new Error('File is outside the project.');
    const settings = manager.store.state.settings;
    if (!settings.editor) return target;
    await launchTool(
      settings.editor,
      settings.editorArgs.map((arg) =>
        arg.replaceAll('{path}', target).replaceAll('{line}', String(value.line)).replaceAll('{root}', root)
      )
    );
    return null;
  }
  if (method === 'state') return { ...manager.view(), apiPort: api?.port, desktop: 'tauri' };
  return dispatch(manager, method, input);
}

const ready = (async () => {
  acquireHome();
  manager = new Manager(new Store(home), credential);
  let language = manager.language;
  let previous = '';
  const syncTray = () => {
    if (!manager || closing) return;
    const ja = manager.language === 'ja';
    const rows = manager.store.state.processes
      .filter((p) => p.kind === 'command' && !p.removedFromConfig)
      .map((p) => {
        const project = manager!.project(p.projectId),
          r = manager!.runtime(p.id);
        const active = r.status === 'running' || r.status === 'restarting';
        const prod = project.environment === 'production' || r.environment === 'production';
        const action = active ? 'stop' : 'start';
        const verb = active ? (ja ? '停止' : 'Stop') : ja ? '起動' : 'Start';
        const enabled = r.status !== 'adopted' && (active || isTrusted(p));
        const label = [
          verb,
          prod ? (ja ? '本番' : 'Production') : '',
          project.name,
          p.name,
          !enabled ? (ja ? '操作不可' : 'Unavailable') : ''
        ]
          .filter(Boolean)
          .join(' · ');
        return { id: p.id, action, label, enabled };
      });
    const tray = { label: ja ? 'コマンド' : 'Commands', rows };
    const key = JSON.stringify(tray);
    if (previous !== key) {
      previous = key;
      send({ tray });
    }
  };
  manager.on('event', (event) => {
    if (event.type === 'state') syncTray();
    if (event.type === 'state' && language !== manager!.language) {
      language = manager!.language;
      send({ language });
    }
    send({
      event,
      desktopNotification: event.type === 'notice' && manager!.store.state.settings.desktopNotifications
    });
  });
  await manager.init();
  api = await startApi(manager);
  syncTray();
  send({ ready: true, pid: process.pid, language });
})();

async function shutdown() {
  if (closing) return closing;
  closing = (async () => {
    await ready.catch(() => {});
    try {
      await manager?.shutdown();
      await api?.close();
    } finally {
      if (ownsLock) fs.rmSync(lock, { recursive: true, force: true });
    }
  })();
  return closing;
}

const lines = readline.createInterface({ input: process.stdin });
lines.on('line', (line) => {
  void (async () => {
    let id: number | undefined;
    try {
      if (Buffer.byteLength(line) > 2 * 1024 * 1024) throw new Error('Request too large.');
      const payload = JSON.parse(line);
      if (typeof payload.credentialReply === 'number') {
        requests.get(payload.credentialReply)?.(typeof payload.value === 'string' ? payload.value : undefined);
        return;
      }
      const message = z
        .object({ id: z.number().int().nonnegative(), method: z.string(), args: z.unknown().optional() })
        .parse(payload);
      id = message.id;
      await ready;
      if (message.method === 'engine.shutdown') {
        await shutdown();
        process.stdout.write(JSON.stringify({ id, result: null }) + '\n', () => process.exit(0));
        return;
      }
      if (closing) throw new Error('Application is shutting down.');
      send({ id, result: (await request(message.method, message.args)) ?? null });
    } catch (error) {
      send({ id, error: error instanceof Error ? error.message : String(error) });
    }
  })();
});
lines.once('close', () => void shutdown().finally(() => process.exit(0)));
process.once('SIGTERM', () => void shutdown().finally(() => process.exit(0)));
process.once('SIGINT', () => void shutdown().finally(() => process.exit(0)));
ready.catch((error) => {
  send({ fatal: error instanceof Error ? error.message : String(error) });
  void shutdown().finally(() => process.exit(1));
});
