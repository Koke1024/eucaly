import { z } from 'zod';
import { MAX_TAG_COUNT, MAX_TAG_LENGTH } from './tags';

export const tagsSchema = z.array(z.string().trim().min(1).max(MAX_TAG_LENGTH).regex(/^[^\x00-\x1f\x7f]+$/, 'Tags cannot contain control characters.'))
  .max(MAX_TAG_COUNT).transform(tags => [...new Set(tags)]);

export const settingsSchema = z.object({
  density: z.enum(['normal', 'compact', 'roomy']).optional(),
  theme: z.enum(['dark', 'light']).optional(),
  accent: z.enum(['mint', 'blue', 'violet', 'amber']).optional(),
  language: z.enum(['system', 'ja', 'en']).optional(),
  notifications: z.enum(['Important', 'All', 'None']),
  desktopNotifications: z.boolean(),
  bell: z.boolean(),
  maxConcurrent: z.number().int().min(1).max(256),
  fontSize: z.number().min(10).max(28),
  editor: z.string(),
  editorArgs: z.array(z.string()),
  externalTerminal: z.string(),
  externalTerminalArgs: z.array(z.string()),
  shortcuts: z.record(z.string(), z.string().min(1))
}).strict();

export const settingsPatchSchema = settingsSchema.partial().refine(
  patch => Object.keys(patch).length > 0,
  'Provide at least one setting to update.'
);

export const mcpSettingsPatchSchema = settingsSchema
  .omit({ editor: true, editorArgs: true, externalTerminal: true, externalTerminalArgs: true })
  .partial()
  .strict()
  .refine(patch => Object.keys(patch).length > 0, 'Provide at least one setting to update.');

export const commandFields = {
  name: z.string().trim().min(1).max(120),
  command: z.string().trim().min(1).max(65536),
  working_dir: z.string().nullable(),
  auto_start: z.boolean(),
  auto_restart: z.boolean(),
  restart_when_changed: z.array(z.string().max(512)).max(100),
  env: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string()),
  favorite: z.boolean(),
  lesser: z.boolean(),
  tags: tagsSchema,
  order: z.number()
};

export const commandCreateSchema = z.object({
  projectId: z.string().uuid(),
  ...commandFields,
  working_dir: commandFields.working_dir.default(null),
  auto_start: commandFields.auto_start.default(false),
  auto_restart: commandFields.auto_restart.default(false),
  restart_when_changed: commandFields.restart_when_changed.default([]),
  env: commandFields.env.default({}),
  favorite: commandFields.favorite.default(false),
  lesser: commandFields.lesser.default(false),
  tags: commandFields.tags.default([]),
  order: commandFields.order.optional()
}).strict();

export const commandPatchSchema = z.object(commandFields).partial().strict().refine(
  patch => Object.keys(patch).length > 0,
  'Provide at least one command field to update.'
);

export const commandUpdateSchema = z.object({
  id: z.string().uuid(),
  expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
  patch: commandPatchSchema
}).strict();
