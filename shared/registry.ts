import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * Corrections the user makes on top of what the sidebar works out by itself. Stored on the host, so
 * every client sees the same projects. Only project names and directories are kept, never titles or
 * session contents. Names inside `aliases` and `notProject` are the original ("base") names, the ones
 * resolution produces before a rename is applied.
 */
export const registrySchema = z.object({
  renames: z.record(z.string(), z.string()).default({}),
  aliases: z.record(z.string(), z.string()).default({}),
  notProject: z.array(z.string()).default([]),
  roots: z.array(z.object({ path: z.string(), name: z.string() })).default([]),
  /** Sessions the user moved by hand: session id to the project's original name. Wins over everything else. */
  moves: z.record(z.string(), z.string()).default({}),
});

export type RegistrySettings = z.infer<typeof registrySchema>;

export const registrySettings = defineSettings({
  id: "registry",
  scope: "host",
  version: 1,
  schema: registrySchema,
});
