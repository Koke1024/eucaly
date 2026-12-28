import { z } from 'zod';

const id = z.string().uuid();
const ids = z.array(id).max(1000);
const split = z.object({ ids: ids.length(2), direction: z.enum(['right', 'down']) }).strict();
export const workspaceInput = z.object({ workspaceId: id }).strict();
export const layoutPatch = z
  .object({
    open: ids.optional(),
    pinned: ids.optional(),
    selected: id.nullable().optional(),
    split: split.nullable().optional(),
    ratio: z.number().int().min(20).max(80).optional(),
    reopen: z.literal(true).optional()
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Provide at least one layout change.');
export const layoutUpdate = workspaceInput.extend({ patch: layoutPatch });
const shortcut = z.string().trim().max(100);
export const desktopUpdate = z
  .object({
    confirm: z.literal(true),
    login: z.boolean().optional(),
    showShortcut: shortcut.optional(),
    paletteShortcut: shortcut.optional()
  })
  .strict()
  .refine((p) => Object.keys(p).length > 1, 'Provide a desktop setting.');
export type TabLayout = {
  open: string[];
  pinned: string[];
  closed: string[];
  selected: string | null;
  ratio: number;
  split?: z.infer<typeof split>;
};
export type UiRequest =
  | {
      target: 'layout';
      workspaceId: string;
      available: string[];
      projects: string[];
      patch?: z.infer<typeof layoutPatch>;
    }
  | { target: 'desktop'; patch?: z.infer<typeof desktopUpdate> };
export type DesktopSettings = { login: boolean; showShortcut: string; paletteShortcut: string; failed: boolean };
