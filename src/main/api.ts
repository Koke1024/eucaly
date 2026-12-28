import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { Manager } from './manager';
import { atomicJSON } from './store';
import { API_VERSION, VERSION } from '../shared/types';
import { commandCreateSchema } from '../shared/settings-schema';
import { batchActions } from '../shared/batch';

const id = z.object({ id: z.string().uuid() });
export async function dispatch(manager: Manager, method: string, input: unknown = {}, confirmed = false) {
  switch (method) {
    case 'state':
      return manager.view();
    case 'doctor':
      return {
        connected: true,
        apiVersion: API_VERSION,
        appVersion: VERSION,
        platform: process.platform,
        pid: process.pid,
        processCount: manager.store.state.processes.length
      };
    case 'version':
      return { version: VERSION, apiVersion: API_VERSION };
    case 'projects.add':
      return manager.addProject(input);
    case 'projects.update':
      return manager.updateProject(input);
    case 'processes.move':
      return manager.moveProcess(input);
    case 'projects.move':
      return manager.moveProject(input);
    case 'projects.remove':
      return manager.removeProject(id.parse(input).id, confirmed);
    case 'projects.sync':
      return manager.syncConfig(id.parse(input).id);
    case 'groups.save':
      return manager.saveGroup(input);
    case 'groups.control':
      return manager.controlGroup(input);
    case 'launch.info':
      return manager.launchSettings.info(id.parse(input).id);
    case 'launch.service':
      return manager.launchSettings.updateService(input);
    case 'launch.select':
      return manager.launchSettings.selectEnvironment(input, confirmed);
    case 'layout.get':
      return manager.ui.layout(input, false);
    case 'layout.update':
      return manager.ui.layout(input, true);
    case 'preferences.desktop':
      return manager.ui.desktop(input, false);
    case 'preferences.updateDesktop':
      return manager.ui.desktop(input, true);
    case 'launch.profile':
      return manager.launchSettings.updateProfile(input);
    case 'library.list':
      return manager.library.list();
    case 'backups.create': {
      const saved = manager.library.backup();
      manager.emitEvent({ type: 'state' });
      return saved;
    }
    case 'backups.restore': {
      const v = id
        .extend({ confirm: z.literal(true) })
        .strict()
        .parse(input);
      manager.library.restore(v.id);
      manager.changed();
      return { restored: v.id };
    }
    case 'templates.create': {
      const v = z
        .object({ projectId: z.string().uuid(), name: z.string().trim().min(1).max(120) })
        .strict()
        .parse(input);
      const result = manager.library.createTemplate(v.projectId, v.name);
      manager.changed();
      return result;
    }
    case 'templates.apply': {
      const v = id.extend({ projectId: z.string().uuid() }).strict().parse(input);
      const result = manager.library.useTemplate(v.projectId, v.id);
      manager.changed();
      return result;
    }
    case 'templates.delete': {
      manager.library.removeTemplate(id.strict().parse(input).id);
      manager.changed();
      return;
    }
    case 'groups.remove':
      return manager.removeGroup(input);
    case 'diagnostics':
      return manager.diagnostics(id.parse(input).id);
    case 'ports.inspect':
      return manager.inspectPort(
        z
          .object({ port: z.number().int().min(1).max(65535) })
          .strict()
          .parse(input).port
      );
    case 'resources.list':
      return Object.fromEntries(manager.resources);
    case 'logs.ack': {
      const { id, cursor } = z
        .object({ id: z.string().uuid(), cursor: z.number().int().positive() })
        .strict()
        .parse(input);
      if (manager.projectLogs(manager.definition(id).projectId).acknowledge(id, cursor))
        manager.emitEvent({ type: 'state' });
      return;
    }
    case 'logs.list': {
      const v = z
        .object({ projectId: z.string().uuid(), after: z.number().int().nonnegative().optional() })
        .strict()
        .parse(input);
      return manager.projectLogs(v.projectId).read(v.after);
    }
    case 'history.list': {
      const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
      return manager.history.read(manager.project(projectId).id);
    }
    case 'workspaces.add':
    case 'workspaces.update':
    case 'workspaces.remove':
      return manager.workspace(method.split('.')[1], input);
    case 'processes.save':
      return manager.saveProcess(input);
    case 'processes.organize':
      return manager.organize(input);
    case 'processes.remove':
      return manager.removeProcess(id.parse(input).id, confirmed);
    case 'processes.review':
      return manager.review(id.parse(input).id);
    case 'processes.trust': {
      const v = id.extend({ hash: z.string().length(64) }).parse(input);
      return manager.trust(v.id, v.hash);
    }
    case 'processes.start':
      return manager.start(id.parse(input).id, confirmed);
    case 'processes.stop':
      return manager.stopRequested(id.parse(input).id, confirmed);
    case 'processes.restart':
      return manager.restart(id.parse(input).id, 'restart', confirmed);
    case 'processes.clear':
      return manager.clear(id.parse(input).id);
    case 'processes.snapshot':
      return manager.snapshot(id.parse(input).id);
    case 'processes.output':
      return { output: manager.runtime(id.parse(input).id).output.raw() };
    case 'processes.input': {
      const v = id.extend({ data: z.string().max(1024 * 1024) }).parse(input);
      return manager.input(v.id, v.data);
    }
    case 'processes.resize': {
      const v = id
        .extend({ cols: z.number().int().min(2).max(500), rows: z.number().int().min(1).max(200) })
        .parse(input);
      return manager.resize(v.id, v.cols, v.rows);
    }
    case 'terminals.add':
      return manager.terminal(z.object({ projectId: z.string().uuid() }).parse(input).projectId);
    case 'commands.batch': {
      const v = z
        .object({
          projectId: z.string().uuid(),
          action: z.enum(batchActions),
          ids: z.array(z.string().uuid()).optional()
        })
        .strict()
        .parse(input);
      return manager.batch(v.projectId, v.action, v.ids, confirmed);
    }
    case 'settings.save':
      return manager.settings(input);
    case 'settings.get':
      return manager.store.state.settings;
    case 'settings.update':
      return manager.updateSettings(input);
    case 'commands.get':
      return manager.getCommand(id.parse(input).id);
    case 'commands.create': {
      const p = await manager.saveProcess(commandCreateSchema.parse(input), false);
      return manager.getCommand(p.id);
    }
    case 'commands.update':
      return manager.updateCommand(input);
    case 'activity':
      return manager.activity();
    case 'activity.kill':
      return manager.killChild(z.object({ pid: z.number().int().positive() }).parse(input).pid, confirmed);
    case 'notify': {
      const v = z
        .object({
          title: z.string().max(150),
          body: z.string().max(2000),
          level: z.enum(['info', 'important']).default('important')
        })
        .parse(input);
      return manager.notice(v.title, v.body, v.level);
    }
    default:
      throw new Error(`Unknown method: ${method}`);
  }
}
export const READ_ONLY_METHODS = new Set([
  'state',
  'doctor',
  'version',
  'launch.info',
  'layout.get',
  'preferences.desktop',
  'library.list',
  'diagnostics',
  'ports.inspect',
  'resources.list',
  'logs.list',
  'history.list',
  'processes.review',
  'processes.snapshot',
  'processes.output',
  'settings.get',
  'commands.get',
  'activity'
]);
const matchesBearer = (received: Buffer, expected: Buffer) =>
  received.length === expected.length && timingSafeEqual(received, expected);

export async function startApi(manager: Manager) {
  const token = randomBytes(32).toString('hex');
  const readOnlyToken = randomBytes(32).toString('hex');
  const expectedFull = Buffer.from(`Bearer ${token}`);
  const expectedReadOnly = Buffer.from(`Bearer ${readOnlyToken}`);
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const received = Buffer.from(req.headers.authorization || '');
    const isFull = matchesBearer(received, expectedFull);
    const isReadOnly = matchesBearer(received, expectedReadOnly);
    if (
      req.headers.origin ||
      !/^127\.0\.0\.1:\d+$/.test(req.headers.host || '') ||
      (!isFull && !isReadOnly)
    ) {
      res.writeHead(403);
      res.end(JSON.stringify({ error: 'Forbidden' }));
      return;
    }
    if (req.method !== 'POST' || req.url !== '/rpc') {
      res.writeHead(404);
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }
    try {
      let size = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) throw new Error('Request too large');
        chunks.push(chunk);
      }
      const { method, args } = z
        .object({ method: z.string(), args: z.unknown().optional() })
        .parse(JSON.parse(Buffer.concat(chunks).toString()));
      if (!isFull && !READ_ONLY_METHODS.has(method)) {
        res.writeHead(403);
        res.end(JSON.stringify({ error: 'Read-only token cannot perform write actions.' }));
        return;
      }
      const result = await dispatch(manager, method, args);
      res.end(JSON.stringify({ result: result ?? null }));
    } catch (error) {
      res.writeHead(400);
      res.end(JSON.stringify({ error: (error as Error).message }));
    }
  });
  server.requestTimeout = 10000;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('API failed to bind.');
  const file = path.join(manager.store.directory, 'connection.json');
  const readOnlyFile = path.join(manager.store.directory, 'connection-readonly.json');
  atomicJSON(file, { port: address.port, token, apiVersion: API_VERSION, pid: process.pid });
  atomicJSON(readOnlyFile, { port: address.port, token: readOnlyToken, apiVersion: API_VERSION, pid: process.pid });
  return {
    port: address.port,
    close: async () => {
      fs.rmSync(file, { force: true });
      fs.rmSync(readOnlyFile, { force: true });
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };
}
