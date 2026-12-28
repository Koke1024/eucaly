import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Manager } from '../src/main/manager';
import { Store } from '../src/main/store';
import type { CommandConfig } from '../src/shared/types';
export function temporary() { return fs.mkdtempSync(path.join(os.tmpdir(), 'eucaly-test-')); }
export async function fixture(yaml?: string) {
  const directory = temporary(); const root = path.join(directory, 'project'); fs.mkdirSync(root);
  if (yaml) fs.writeFileSync(path.join(root, 'eucaly.yml'), yaml);
  const manager = new Manager(new Store(path.join(directory, 'state')));
  const project = await manager.addProject({ root, workspaceId: manager.store.state.workspaces[0].id });
  return { manager, project, root, directory, async cleanup() { await manager.shutdown(); for (const r of manager.runtimes.values()) { await r.output.flush(); r.output.dispose(); } fs.rmSync(directory, { recursive: true, force: true }); } };
}
export async function waitFor(check: () => boolean | Promise<boolean>, timeout = 8000) { const deadline = Date.now() + timeout; while (Date.now() < deadline) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 35)); } throw new Error('Timed out waiting for condition'); }
export async function addCommand(f: Awaited<ReturnType<typeof fixture>>, command: string, config: Partial<CommandConfig> = {}) { return f.manager.saveProcess({ projectId: f.project.id, name: 'Test command', command, auto_start: false, ...config }); }
export const nodeCommand = (source: string) => `${JSON.stringify(process.execPath)} -e '${source.replaceAll("'", "'\\''")}'`;
export const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
