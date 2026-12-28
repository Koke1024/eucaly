import { Channel, invoke } from '@tauri-apps/api/core';
import type { AppEvent } from '../shared/types';
import { handleUiRequest } from './managed-ui';

export async function initializeTauri() {
  const listeners = new Set<(event: AppEvent) => void>();
  const channel = new Channel<AppEvent>();
  channel.onmessage = event => {
    if (event.type === 'uiRequest') {
      const { requestId } = event;
      void handleUiRequest(event.request).then(
        result => window.eucaly.call('ui.reply', { requestId, result }),
        error => window.eucaly.call('ui.reply', { requestId, error: String(error), result: null })
      ).catch(() => { /* Engine disconnected. Pending requests expire there. */ });
      return;
    }
    for (const listener of listeners) listener(event);
  };
  const platform = await invoke<string>('eucaly_subscribe', { channel });
  window.eucaly = {
    platform,
    call: <T>(method: string, args?: unknown) => invoke<T>('eucaly_call', { method, args: args ?? {} }).catch(error => { throw new Error(String(error)); }),
    onEvent: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }
  };
}
