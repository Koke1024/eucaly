import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ActivityRow } from '../shared/types';
const exec = promisify(execFile);
// Windows reports cumulative execution time in 100 ns ticks. Key by start
// time as well as PID so that recycled PIDs cannot inherit a sample.
const samples = new Map<string, { at: number; ticks: number; cpu?: number }>();
export function sampleCpu(key: string, ticks: number, at: number) {
  if (!Number.isFinite(ticks)) return;
  const prev = samples.get(key);
  if (prev && at - prev.at < 500) return prev.cpu;
  const cpu = prev && ticks >= prev.ticks ? (ticks - prev.ticks) / (at - prev.at) / 100 : undefined;
  samples.set(key, { at, ticks, cpu });
  return cpu;
}
export async function systemProcesses(): Promise<ActivityRow[]> {
  if (process.platform === 'win32') {
    const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize,CommandLine,CreationDate,KernelModeTime,UserModeTime | ConvertTo-Json -Compress'], { maxBuffer: 16 * 1024 * 1024, timeout: 8000, windowsHide: true });
    const values = JSON.parse(stdout || '[]');
    const at = Date.now();
    for (const [key, sample] of samples) if (at - sample.at > 30000) samples.delete(key);
    return (Array.isArray(values) ? values : [values]).map(p => {
      const cpu = sampleCpu(p.ProcessId + '/' + p.CreationDate, Number(p.KernelModeTime) + Number(p.UserModeTime), at);
      return { pid: p.ProcessId, ppid: p.ParentProcessId, cpu: cpu ?? 0, cpuAvailable: cpu !== undefined, memory: Number(p.WorkingSetSize), command: p.CommandLine || '', identity: String(p.CreationDate), ports: [] };
    });
  }
  const { stdout } = await exec('ps', ['-axo', 'pid=,ppid=,%cpu=,rss=,lstart=,command='], { maxBuffer: 16 * 1024 * 1024, timeout: 5000, env: { ...process.env, LC_ALL: 'C' } });
  return stdout.split('\n').flatMap(line => {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s+(\S+\s+\S+\s+\d+\s+\S+\s+\d+)\s+(.*)$/);
    return m ? [{ pid: +m[1], ppid: +m[2], cpu: +m[3], memory: +m[4] * 1024, identity: m[5].replace(/\s+/g, ' '), command: m[6], ports: [] }] : [];
  });
}
export function descendants(rows: ActivityRow[], pid: number) {
  const result: ActivityRow[] = []; const seen = new Set<number>();
  const visit = (p: number, depth: number) => { if (seen.has(p)) return; seen.add(p); const row = rows.find(r => r.pid === p); if (row) result.push({ ...row, depth }); for (const child of rows.filter(r => r.ppid === p)) visit(child.pid, depth + 1); };
  visit(pid, 0); return result;
}
export async function listeningPorts(rows: ActivityRow[]) {
  const map = new Map(rows.map(r => [r.pid, r]));
  if (!rows.length) return;
  try {
    if (process.platform === 'win32') {
      const { stdout } = await exec('netstat', ['-ano'], { timeout: 4000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
      for (const line of stdout.split('\n')) { const m = line.trim().split(/\s+/); if (m[3] === 'LISTENING') map.get(+m[4])?.ports.push(m[1]); }
    } else {
      const { stdout } = await exec('lsof', ['-nP', '-a', '-p', rows.map(r => r.pid).join(','), '-iTCP', '-sTCP:LISTEN', '-Fp n'.replace(' ', '')], { timeout: 4000, maxBuffer: 4 * 1024 * 1024 });
      let pid = 0; for (const line of stdout.split('\n')) { if (line[0] === 'p') pid = +line.slice(1); if (line[0] === 'n') map.get(pid)?.ports.push(line.slice(1)); }
    }
  } catch { /* Ports are optional when lsof or permissions are unavailable. */ }
}
export async function terminateOwnedTree(pid: number, killPty: (signal?: string) => void) {
  if (process.platform === 'win32') { await exec('taskkill', ['/PID', String(pid), '/T', '/F'], { timeout: 5000, windowsHide: true }); return; }
  const owned = descendants(await systemProcesses(), pid);
  const signal = (target: number, sig: NodeJS.Signals) => { try { process.kill(target, sig); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e; } };
  for (const row of [...owned].reverse()) signal(row.pid, 'SIGTERM');
  try { killPty('SIGTERM'); } catch { /* It may already have exited. */ }
  await new Promise(resolve => setTimeout(resolve, 350));
  const current = await systemProcesses();
  for (const row of [...owned].reverse()) if (current.some(r => r.pid === row.pid && r.identity === row.identity)) signal(row.pid, 'SIGKILL');
}
