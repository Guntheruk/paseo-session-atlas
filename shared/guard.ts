import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * The archive guard undoes a Paseo default: archiving a Codex agent in Paseo also archives its Codex
 * thread. It is off unless the user turns it on.
 */
export const guardSchema = z.object({
  enabled: z.boolean().default(false),
  scope: z.enum(["imported", "all"]).default("all"),
  codexPath: z.string().default(""),
});

export const guardSettings = defineSettings({
  id: "archive-guard",
  scope: "host",
  version: 1,
  schema: guardSchema,
});
