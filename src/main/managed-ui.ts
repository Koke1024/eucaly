import { workspaceIndex } from '../shared/state-index';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Manager } from './manager';
import {
  desktopUpdate,
  layoutUpdate,
  workspaceInput,
  type UiRequest,
  type DesktopSettings,
  type TabLayout
} from '../shared/managed-ui';

// Only the private Tauri channel can reply. A timeout must never retry a write.
export class ManagedUi {
  private pending = new Map<string, (result?: unknown, error?: string) => void>();
  constructor(private manager: Manager) {}

  private request<T>(request: UiRequest) {
    return new Promise<T>((resolve, reject) => {
      const requestId = randomUUID();
      const timer = setTimeout(
        () =>
          this.pending.get(requestId)?.(undefined, 'Desktop window did not respond. Check settings before retrying.'),
        8000
      );
      this.pending.set(requestId, (result, error) => {
        clearTimeout(timer);
        this.pending.delete(requestId);
        if (error) reject(new Error(error));
        else resolve(result as T);
      });
      this.manager.emitEvent({ type: 'uiRequest', requestId, request });
    });
  }

  reply(input: unknown) {
    const { requestId, result, error } = z
      .object({ requestId: z.string().uuid(), result: z.unknown(), error: z.string().optional() })
      .parse(input);
    this.pending.get(requestId)?.(result, error);
  }

  async layout(input: unknown, update: boolean) {
    const { workspaceId, patch } = update
      ? layoutUpdate.parse(input)
      : { ...workspaceInput.parse(input), patch: undefined };
    const state = this.manager.store.state;
    if (!state.workspaces.some((w) => w.id === workspaceId)) throw new Error('Workspace not found.');
    const workspace = workspaceIndex(state, workspaceId);
    const projects = workspace.projects.map((p) => p.id);
    const available = workspace.processes.map((p) => p.id);
    const layout = await this.request<TabLayout>({ target: 'layout', workspaceId, available, projects, patch });
    if (patch) this.manager.emitEvent({ type: 'layoutChanged', workspaceId, layout });
    return { workspaceId, ...layout, available };
  }

  async desktop(input: unknown, update: boolean) {
    const patch = update ? desktopUpdate.parse(input) : undefined;
    const settings = await this.request<DesktopSettings>({ target: 'desktop', patch });
    if (patch) this.manager.emitEvent({ type: 'desktopChanged', settings });
    return settings;
  }
}
