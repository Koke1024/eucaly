import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Manager } from './manager';

export type Credential = (action: 'set' | 'get' | 'remove', reference: string, value?: string) => Promise<string>;
export const protectedInput = z
  .object({
    id: z.string().uuid(),
    key: z.string().regex(/^[a-zA-Z_][a-zA-Z_0-9]{0,127}$/),
    value: z
      .string()
      .min(1)
      .max(1000)
      .regex(/^[^\0]+$/)
      .optional()
  })
  .strict();

// The store contains opaque references. Only the launch path resolves their values.
export class ProtectedVariables {
  constructor(
    private host: Pick<Manager, 'store' | 'definition' | 'launch' | 'changed'>,
    private credential: Credential | undefined,
    private removalFailed: () => void
  ) {}

  forget(id: string) {
    const saved = this.host.store.state.secrets;
    if (!saved?.[id]) return;
    for (const ref of Object.values(saved[id])) void this.credential?.('remove', ref).catch(this.removalFailed);
    delete saved[id];
  }
  async save({ id, key, value }: z.infer<typeof protectedInput>) {
    const p = this.host.definition(id);
    if (!this.credential || p.kind !== 'command') throw new Error('Credential store unavailable.');
    const saved = (this.host.store.state.secrets ??= {});
    const keys = saved[id] ?? {};
    if (value !== undefined) {
      if (Object.keys(keys).some((k) => k !== key && k.toUpperCase() === key.toUpperCase()))
        throw new Error('Protected variable already exists.');
      if (
        [p.env, ...Object.values(this.host.launch(p.projectId).profiles)].some(
          (env) => env && Object.keys(env).some((k) => k.toUpperCase() === key.toUpperCase())
        )
      )
        throw new Error('Remove the plain-text variable first.');
      const ref = Object.hasOwn(keys, key) ? keys[key] : randomUUID();
      await this.credential('set', ref, value);
      if (!this.host.store.state.processes.includes(p)) {
        await this.credential('remove', ref);
        throw new Error('Process not found.');
      }
      saved[id] = { ...keys, [key]: ref };
    } else if (Object.hasOwn(keys, key)) {
      await this.credential('remove', keys[key]);
      delete keys[key];
    }
    this.host.changed();
  }
  async values(id: string) {
    const env: Record<string, string> = Object.create(null);
    for (const [key, ref] of Object.entries(this.host.store.state.secrets?.[id] ?? {})) {
      if (!this.credential) throw new Error('Credential store unavailable.');
      env[key] = await this.credential('get', ref);
    }
    return env;
  }
}
