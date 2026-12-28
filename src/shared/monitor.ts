export interface LogLine {
  id: number; source: string; time: number; text: string; revision: number;
}
export interface LogUpdate {
  cursor: number; first: number; reset: boolean; lines: LogLine[];
}

export function mergeLogs(previous: LogLine[], update: LogUpdate) {
  if (update.reset || !previous.length) return update.lines;
  const edits = new Map(update.lines.map(line => [line.id, line]));
  const lines = previous.filter(line => line.id >= update.first).map(line => edits.get(line.id) || line);
  const last = previous.at(-1)!.id;
  return [...lines, ...update.lines.filter(line => line.id > last)];
}

export type RunTrigger = 'start' | 'restart' | 'watch' | 'auto';
export interface RunRecord {
  source: string; name: string; projectId: string; startedAt: number; endedAt?: number;
  pid?: number; exitCode?: number; restarts: number; trigger: RunTrigger;
  status: 'running' | 'failed' | 'stopped' | 'exited' | 'interrupted' | 'adopted';
}
export interface RunList { runs: RunRecord[]; warning?: string }

export function severity(text: string) {
  if (/\b(?:error|fatal|panic|failed|exception)\b|エラー|失敗|例外/i.test(text)) return 'error';
  if (/\bwarn(?:ing)?\b|警告/i.test(text)) return 'warn';
  return 'info';
}

export interface ResourceSample { time: number; cpu?: number; memory: number }
