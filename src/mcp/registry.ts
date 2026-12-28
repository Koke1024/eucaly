import type { CallToolResult, Tool, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { DesktopClient } from '../shared/desktop-client';
import type { AppState } from '../shared/types';

export const id = z.string().uuid();
export const idInput = z.object({ id }).strict();
export const empty = z.object({}).strict();
export const read: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false
};
export const change: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false
};
export const create: ToolAnnotations = { ...change, idempotentHint: false };
export const execute: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true
};

function result(data: unknown): CallToolResult {
  const value = data ?? { ok: true };
  const structuredContent =
    typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : { result: value };
  return { content: [{ type: 'text', text: JSON.stringify(structuredContent, null, 2) }], structuredContent };
}

export function createRegistry(client: DesktopClient, options: { readOnly?: boolean }) {
  const tools = new Map<string, { definition: Tool; invoke: (args: unknown) => Promise<CallToolResult> }>();
  function register<T>(
    name: string,
    description: string,
    schema: z.ZodType<T>,
    annotations: ToolAnnotations,
    action: (args: T) => Promise<unknown>
  ) {
    if (options.readOnly && !annotations.readOnlyHint) return;
    if (tools.has(name)) throw new Error('Duplicate tool: ' + name);
    tools.set(name, {
      definition: {
        name,
        description,
        inputSchema: z.toJSONSchema(schema, { target: 'draft-7', io: 'input' }) as Tool['inputSchema'],
        annotations
      },
      invoke: async (args) => {
        try {
          return result(await action(schema.parse(args ?? {})));
        } catch (error) {
          return {
            isError: true,
            content: [{ type: 'text', text: error instanceof Error ? error.message : 'Eucaly operation failed.' }]
          };
        }
      }
    });
  }

  const state = () => client.call<AppState>('state');
  return { client, state, tools, register };
}

export type ToolContext = Pick<ReturnType<typeof createRegistry>, 'client' | 'state' | 'register'>;
