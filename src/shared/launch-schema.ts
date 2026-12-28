import { z } from 'zod';
import { environments } from './launch';

const id = z.string().uuid();
const variable = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/);
const value = z
  .string()
  .max(32768)
  .regex(/^[^\0]*$/);
const variables = z.record(variable, value);
const service = z
  .object({
    dependencies: z.array(id),
    check: z.enum(['off', 'tcp', 'http']),
    port: z.number().int().min(1).max(65535).optional(),
    path: z.string().regex(/^\/[!-~]{0,1023}$/)
  })
  .strict();
export const launchSchema = z
  .object({
    projectId: id,
    environment: z.enum(environments),
    profiles: z
      .object({ development: variables.optional(), test: variables.optional(), production: variables.optional() })
      .strict(),
    services: z.record(id, service)
  })
  .strict();

const revision = z.string().regex(/^[a-f0-9]{64}$/);
export const editLaunch = { projectId: id, expectedRevision: revision };
export const serviceChange = z
  .object({
    ...editLaunch,
    commandId: id,
    patch: service
      .partial()
      .extend({ port: service.shape.port.nullable() })
      .strict()
      .refine((v) => Object.keys(v).length > 0, 'Provide a service setting.')
  })
  .strict();
export const groupChange = z
  .object({
    projectId: id,
    id: id.optional(),
    name: z.string().trim().min(1).max(80),
    ids: z.array(id).min(1)
  })
  .strict();
export const groupControl = z
  .object({
    projectId: id,
    groupId: id,
    action: z.enum(['start', 'stop', 'restart'])
  })
  .strict();
export const selectEnvironment = z.object({ ...editLaunch, environment: z.enum(environments) }).strict();
export const profileChange = z
  .object({
    ...editLaunch,
    profile: z.enum(['development', 'test', 'production']),
    patch: z
      .record(variable, value.nullable())
      .refine((v) => Object.keys(v).length > 0, 'Provide at least one variable.')
  })
  .strict();
