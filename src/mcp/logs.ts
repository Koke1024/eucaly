import { Worker } from 'node:worker_threads';
import { z } from 'zod';
import { severity, type LogUpdate } from '../shared/monitor';
import type { AppState } from '../shared/types';
import type { DesktopClient } from '../shared/desktop-client';

export const logQuery = z
  .object({
    projectId: z.string().uuid(),
    commandId: z.string().uuid().optional(),
    level: z.enum(['info', 'warn', 'error']).optional(),
    query: z.string().max(512).default(''),
    exclude: z.string().max(512).default(''),
    regex: z.boolean().default(false),
    caseSensitive: z.boolean().default(false),
    after: z.number().int().nonnegative().optional(),
    limit: z.number().int().min(1).max(500).default(100)
  })
  .strict();

// Keep patterns and output in workerData. Never interpolate them into executable source.
const matcher = `
  const { workerData, parentPort } = require('node:worker_threads');
  const { query, exclude, caseSensitive, rows } = workerData;
  const flags = caseSensitive ? 'u' : 'iu';
  const include = new RegExp(query, flags);
  const omit = exclude && new RegExp(exclude, flags);
  parentPort.postMessage(rows.map(([text, full]) => (include.test(text) || include.test(full)) &&
    !(omit && (omit.test(text) || omit.test(full)))));
`;
async function regexMatches(workerData: object) {
  const worker = new Worker(matcher, { eval: true, workerData, execArgv: [] });
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<boolean[]>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Regular expression timed out.')), 1000);
      worker.once('message', resolve);
      worker.once('error', () => reject(new Error('Invalid regular expression.')));
      worker.once('exit', () => reject(new Error('Log search interrupted.')));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

export async function searchLogs(client: DesktopClient, args: z.infer<typeof logQuery>) {
  const { projectId, commandId, level, query, exclude, regex, caseSensitive, after, limit } = args;
  const [{ processes }, update] = await Promise.all([
    client.call<AppState>('state'),
    client.call<LogUpdate>('logs.list', { projectId, after })
  ]);
  const names = new Map(
    processes.filter((p) => p.kind === 'command' && p.projectId === projectId).map((p) => [p.id, p.name])
  );
  const lines = update.lines.filter(
    (row) => (!commandId || row.source === commandId) && (!level || severity(row.text) === level)
  );
  const rows = lines.map((row) => [row.text, (names.get(row.source) ?? '') + ' ' + row.text]);
  const norm = (str: string) => (caseSensitive ? str : str.toLowerCase());
  const matches = regex
    ? await regexMatches({ query, exclude, caseSensitive, rows })
    : rows.map(([, full]) => norm(full).includes(norm(query)) && (!exclude || !norm(full).includes(norm(exclude))));
  const filtered = lines.filter((_, i) => matches[i]);
  const result = [];
  let size = 0;
  for (const line of filtered.reverse()) {
    size += line.text.length;
    if (size > 100000 || result.length === limit) break;
    result.push({ ...line, name: names.get(line.source), level: severity(line.text) });
  }
  return {
    cursor: update.cursor,
    reset: update.reset,
    matched: filtered.length,
    truncated: result.length < filtered.length,
    lines: result.reverse()
  };
}
