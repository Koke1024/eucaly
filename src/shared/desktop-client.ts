import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { z } from 'zod';
import { API_VERSION } from './types';

const connectionSchema = z.object({
  port: z.number().int().min(1).max(65535),
  token: z.string().regex(/^[a-f0-9]{64}$/),
  apiVersion: z.number().int(),
  pid: z.number().int().positive()
});

export class DesktopClient {
  constructor(
    public directory = process.env.EUCALY_HOME || path.join(os.homedir(), '.eucaly'),
    private readonly options: { readOnly?: boolean } = {}
  ) {}

  async call<T = unknown>(method: string, args: unknown = {}): Promise<T> {
    // Reload discovery on every request so an app restart rotates credentials cleanly.
    let connection: z.infer<typeof connectionSchema>;
    const file = this.options.readOnly ? 'connection-readonly.json' : 'connection.json';
    try {
      connection = connectionSchema.parse(JSON.parse(await fs.readFile(path.join(this.directory, file), 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('Eucaly desktop is not running. Launch the app and check EUCALY_HOME.');
      throw new Error('Invalid Eucaly connection file. Restart the desktop app to regenerate it.');
    }
    if (connection.apiVersion !== API_VERSION) throw new Error('Eucaly API version mismatch. Update the desktop app and MCP server together.');

    let response: Response;
    try {
      response = await fetch(`http://127.0.0.1:${connection.port}/rpc`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${connection.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, args }),
        redirect: 'error',
        signal: AbortSignal.timeout(30000)
      });
    } catch {
      // Never retry mutations: the first request may have already committed.
      throw new Error('Could not reach Eucaly, or the request timed out. Check the app, then read its state before retrying a change.');
    }
    let data: { result?: T; error?: string };
    try { data = await response.json() as typeof data; }
    catch { throw new Error('Eucaly returned an invalid API response.'); }
    if (!response.ok || data.error) {
      if (response.status === 403) throw new Error('Eucaly authentication failed. The app may have restarted; read its state again.');
      if (data.error?.startsWith('Unknown method:')) throw new Error('Unsupported action. Update both the Eucaly desktop app and MCP server to 1.9.0 or newer and reconnect.');
      throw new Error(data.error || `Eucaly API error (${response.status}).`);
    }
    return data.result as T;
  }
}
