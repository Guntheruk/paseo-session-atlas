import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * A copy of the last session list, kept on this device so the sidebar can draw the whole list the
 * moment it opens while the fresh list loads. It holds only what the sidebar shows.
 */
export const sessionCacheSchema = z.object({
  json: z.string().default(""),
});

export const sessionCacheSettings = defineSettings({
  id: "session-cache",
  scope: "device",
  version: 1,
  schema: sessionCacheSchema,
});
