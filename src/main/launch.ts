import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { isWithin } from './config';
import type { Service } from '../shared/launch';

export function detectScripts(directory: string) {
  try {
    const root = fs.realpathSync(directory);
    const file = fs.realpathSync(path.join(root, 'package.json'));
    if (!isWithin(root, file)) return [];
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 1024 * 1024) return [];
    const { scripts, packageManager } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!scripts || typeof scripts !== 'object' || Array.isArray(scripts)) return [];
    const lock = (name: string) => fs.existsSync(path.join(root, name));
    const tool = /^(npm|pnpm|yarn|bun)@/.exec(String(packageManager))?.[1] ??
      (lock('pnpm-lock.yaml') ? 'pnpm' : lock('yarn.lock') ? 'yarn' : lock('bun.lock') || lock('bun.lockb') ? 'bun' : 'npm');
    return Object.keys(scripts).filter(name => /^[a-zA-Z0-9_][\w:.-]{0,119}$/.test(name) && typeof scripts[name] === 'string')
      .slice(0, 250).map(name => ({ name, command: tool + ' run ' + name }));
  } catch { return []; }
}

export function expectedPort(command: string, env: Record<string, string>, service?: Service) {
  const port = service?.port ?? Number(/(?:^|\s)--port(?:=|\s+)(\d+)(?=\s|$)/.exec(command)?.[1] ?? env.PORT);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : undefined;
}

// Only probe loopback. Never follow redirects or wait indefinitely on a silent service.
export function probe(port: number, urlPath?: string, host = '127.0.0.1'): Promise<boolean> {
  return new Promise(resolve => {
    const finish = (ok: boolean) => { clearTimeout(timer); resolve(ok); socket.destroy(); };
    const socket = urlPath
      ? http.get({ host, port, path: urlPath, agent: false }, response => {
          const code = response.statusCode || 0;
          response.destroy();
          finish(code >= 200 && code < 400);
        })
      : net.createConnection({ host, port }, () => finish(true));
    const timer = setTimeout(() => finish(false), 1000);
    socket.on('error', () => finish(false));
  });
}
export async function listening(port: number, path?: string) {
  return await probe(port, path) || await probe(port, path, '::1');
}
