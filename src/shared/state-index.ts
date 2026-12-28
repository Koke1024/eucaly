import type { AppState, RuntimeView } from './types';

export function runtimeIndex(runtimes: RuntimeView[] = []) {
  return new Map(runtimes.map((runtime) => [runtime.id, runtime]));
}

export function workspaceIndex(state: Pick<AppState, 'projects' | 'processes'> | null, workspaceId: string) {
  const projects = (state?.projects ?? [])
    .filter((p) => p.workspaceId === workspaceId)
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  const byId = new Map(projects.map((p) => [p.id, p]));
  const processes = (state?.processes ?? []).filter((p) => byId.has(p.projectId));
  return { projects, byId, processes };
}
