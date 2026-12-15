import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

const projectSort = z.enum(["name", "manual", "recent"]);
const sessionSort = z.enum(["name", "activity", "manual"]);
const list = () => z.array(z.string()).default([]);

/**
 * Per-device preferences: what is folded, and how the titles look. How the list is organized
 * (pins, hidden items, sorting) lives in the host-wide "organization" document. The fields marked
 * legacy are what earlier versions kept here; they are only read once, to be copied across.
 */
export const settingsSchema = z.object({
  collapsed: list(),
  expanded: list(),
  zonesCollapsed: z.array(z.string()).default(["hidden"]),
  showWorkspaces: z.boolean().default(false),
  /** A line at the top of the list saying how long each loading step took. */
  showTimings: z.boolean().default(false),
  /** The agent last chosen when starting a session from a project row. */
  lastProvider: z.string().default(""),

  zoneSize: z.number().default(15),
  zoneColor: z.string().default(""),
  projectSize: z.number().default(12),
  projectColor: z.string().default(""),
  sessionSize: z.number().default(12),
  sessionColor: z.string().default(""),
  zoneGap: z.number().default(9),
  projectGap: z.number().default(8),
  sessionGap: z.number().default(6),

  // legacy: organization data from before it was shared across devices
  archived: list(),
  pinnedSessions: list(),
  pinnedProjects: list(),
  hiddenProjects: list(),
  pinnedSessionSort: sessionSort.default("activity"),
  pinnedOrder: list(),
  projectSort: projectSort.default("recent"),
  projectOrder: list(),
  projectSessionSort: sessionSort.default("activity"),
  projectSessionOrder: list(),
  hiddenProjectSort: projectSort.default("recent"),
  hiddenProjectOrder: list(),
  hiddenSessionSort: sessionSort.default("activity"),
  hiddenSessionOrder: list(),
});

export type SidebarSettings = z.infer<typeof settingsSchema>;

export const preferences = defineSettings({
  id: "codex-sessions",
  scope: "device",
  version: 1,
  schema: settingsSchema,
});
