import fs from 'node:fs';
import path from 'node:path';
import { descendants, listeningPorts, systemProcesses } from './activity';
import { resolveWorkingDir } from './config';
import { listening } from './launch';
import type { Preflight } from '../shared/diagnostics';
import type { ProcessDefinition } from '../shared/types';

const builtins = new Set('echo cd chdir dir set setlocal for if call start pause exit type title cls color copy del move mkdir md rd rmdir ren rem ver time date pushd popd path prompt shift assoc break export alias source test exec trap read printf eval true false unset pwd wait return command'.split(' '));
export function preflight(p: ProcessDefinition, root: string, env: Record<string, string>): Preflight {
  const check: Preflight = { directory: path.resolve(root, p.working_dir || '.') };
  try { check.directory = resolveWorkingDir(root, p.working_dir); }
  catch (e) { check.problem = (e as Error).message; return check; }
  const token = /^\s*(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/.exec(p.command)?.slice(1).find(Boolean);
  if (!token || builtins.has(token.toLowerCase()) || /[$`%=<>!(){}]/.test(token)) return check;
  const win = process.platform === 'win32';
  const extensions = win ? (env.PATHEXT || process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';') : [];
  const search = (env.PATH ?? env.Path ?? process.env.PATH ?? '').split(path.delimiter);
  if (win) search.unshift(check.directory);
  const dirs = /[\\/]/.test(token) ? [check.directory] : search;
  for (const dir of dirs) for (const ext of ['', ...extensions]) {
    const file = path.resolve(check.directory, dir.replace(/^"|"$/g, ''), token + ext);
    try { fs.accessSync(file, fs.constants.X_OK); if (fs.statSync(file).isFile()) { check.executable = file; return check; } } catch {}
  }
  check.missing = token;
  return check;
}

export async function checkPort(port: number, managed: { pid: number; name: string; project: string }[], result: Pick<Preflight, 'port' | 'busy' | 'owner'>) {
  result.port = port;
  result.busy = await listening(port);
  if (!result.busy) return;
  try {
    const rows = await systemProcesses();
    await listeningPorts(rows);
    const owner = rows.find(row => row.ports.some(endpoint => endpoint.endsWith(':' + port)));
    if (!owner) return;
    const tracked = managed.find(r => descendants(rows, r.pid).some(child => child.pid === owner.pid));
    const first = /^"([^"]+)"|^([^\s]+)/.exec(owner.command);
    result.owner = { pid: owner.pid, project: tracked?.project, name: tracked?.name || path.basename(first?.[1] || first?.[2] || '—') };
  } catch { /* Insufficient permissions can hide the owner, even on a busy port. */ }
}
