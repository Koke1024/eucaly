import type { ProcessDefinition, RuntimeView } from './types';

export const batchActions = ['start-all', 'start-auto', 'stop-all', 'restart-running', 'restart-all'] as const;
export type BatchAction = typeof batchActions[number];

// Shared by the counts in the UI and the engine when a selection is submitted.
export function canBatch(action: BatchAction, command: ProcessDefinition, runtime: RuntimeView | undefined, trusted: boolean) {
  if (command.kind !== 'command' || runtime?.status === 'adopted') return false;
  const active = runtime?.status === 'running' || runtime?.status === 'restarting';
  if (action === 'stop-all') return active;
  if (!trusted || command.removedFromConfig) return false;
  switch (action) {
    case 'start-auto': return command.auto_start && !active;
    case 'start-all': return !active;
    case 'restart-running': return runtime?.status === 'running' && runtime.owned;
    case 'restart-all': return true;
  }
}
