import type { ProcessDefinition } from './types';

export const environments = ['default', 'development', 'test', 'production'] as const;
export type Environment = typeof environments[number];
export type Profiles = Partial<Record<Exclude<Environment, 'default'>, Record<string, string>>>;
export interface Service {
  dependencies: string[];
  check: 'off' | 'tcp' | 'http';
  port?: number;
  path: string;
}
export interface Launch { environment: Environment; services: Record<string, Service>; profiles: Profiles }
export const emptyService: Service = { dependencies: [], check: 'off', path: '/' };

// Sort only the requested IDs. Dependencies outside the selection are checked at launch.
export function orderedCommands(commands: ProcessDefinition[], services: Launch['services'] = {}) {
  const byId = new Map(commands.map(p => [p.id, p]));
  const seen = new Set<string>(), visiting = new Set<string>();
  const ordered: ProcessDefinition[] = [];
  function visit(p: ProcessDefinition) {
    if (visiting.has(p.id)) throw new Error('Circular command dependency.');
    if (seen.has(p.id)) return;
    visiting.add(p.id);
    for (const id of services[p.id]?.dependencies ?? []) {
      const dep = byId.get(id);
      if (dep) visit(dep);
    }
    visiting.delete(p.id);
    seen.add(p.id);
    ordered.push(p);
  }
  [...commands].sort((a, b) => a.order - b.order).forEach(visit);
  return ordered;
}

export function logLocation(text: string) {
  const match = /(?:^|[\s("'\[])([\w./\\@\u0080-\uffff-]*[a-zA-Z]:[\\/][^\r\n:()"]+?\.[\w-]+|[\w./\\@\u0080-\uffff-]+\.[\w-]+):(\d{1,8})(?::\d+)?(?=$|[\s):,\]])/u.exec(text);
  if (!match || !Number(match[2]) || match[1].startsWith('//') || match[1].split(/[\\/]/).includes('..')) return;
  return { path: match[1], line: Number(match[2]), label: match[0].trimStart().replace(/^[(\["']/, '') };
}
