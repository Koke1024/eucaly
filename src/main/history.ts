import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { ProcessDefinition } from '../shared/types';
import type { RunList, RunRecord, RunTrigger } from '../shared/monitor';
import { atomicJSON } from './store';

const records = z.array(z.object({
  source: z.string().uuid(), projectId: z.string().uuid(), name: z.string(),
  startedAt: z.number(), endedAt: z.number().optional(), pid: z.number().optional(),
  exitCode: z.number().optional(), restarts: z.number(),
  trigger: z.enum(['start', 'restart', 'watch', 'auto']),
  status: z.enum(['running', 'stopped', 'failed', 'exited', 'interrupted', 'adopted'])
}));

// Never persist PTY output, shell arguments, working directories or environment.
export class RunHistory {
  private file: string;
  private runs: RunRecord[] = [];
  private warning?: string;
  private readOnly = false;
  constructor(directory: string) {
    this.file = path.join(directory, 'history.json');
    if (!fs.existsSync(this.file)) return;
    try {
      this.runs = records.parse(JSON.parse(fs.readFileSync(this.file, 'utf8')));
      for (const run of this.runs) {
        if (run.status === 'running' || run.status === 'adopted') run.status = 'interrupted';
      }
    } catch {
      this.readOnly = true;
      this.warning = 'Could not read history.json. New runs are in memory only.';
    }
  }
  private save() {
    if (this.readOnly) return;
    try { atomicJSON(this.file, this.runs); this.warning = undefined; }
    catch { this.warning = 'Could not save history.json. Recent runs are in memory only.'; }
  }
  start(p: ProcessDefinition, trigger: RunTrigger, startedAt: number, pid?: number) {
    if (p.kind !== 'command') return;
    const previous = this.runs.find(run => run.source === p.id);
    const restarts = trigger === 'start' ? 0 : (previous?.restarts ?? 0) + 1;
    const entry: RunRecord = { source: p.id, projectId: p.projectId, name: p.name, startedAt, pid, trigger, restarts, status: 'running' };
    this.runs.unshift(entry);
    if (pid === undefined) { entry.status = 'failed'; entry.endedAt = Date.now(); }
    this.trim(p.projectId);
    this.save();
  }
  recover(source: string, pid: number, startedAt: string) {
    const entry = this.runs.find(run => run.source === source && run.pid === pid && run.startedAt === Date.parse(startedAt));
    if (entry?.status === 'interrupted') entry.status = 'adopted';
  }
  finish(source: string, status: 'stopped' | 'failed' | 'exited', exitCode?: number) {
    const entry = this.runs.find(run => run.source === source && (run.status === 'running' || run.status === 'adopted'));
    if (!entry) return;
    Object.assign(entry, { status, endedAt: Math.max(Date.now(), entry.startedAt), exitCode });
    this.trim(entry.projectId);
    this.save();
  }
  private trim(projectId: string) {
    let completed = 0;
    this.runs = this.runs.filter(run => run.projectId !== projectId || run.status === 'running' || run.status === 'adopted' || ++completed <= 200);
  }
  remove(projectId: string) {
    this.runs = this.runs.filter(run => run.projectId !== projectId);
    this.save();
  }
  read(projectId: string): RunList {
    return { runs: this.runs.filter(run => run.projectId === projectId).map(run => ({ ...run })), warning: this.warning };
  }
}
