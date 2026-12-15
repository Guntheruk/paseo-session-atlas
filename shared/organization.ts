import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

const projectSort = z.enum(["name", "manual", "recent"]);
const sessionSort = z.enum(["name", "activity", "manual"]);
const list = () => z.array(z.string()).default([]);

/**
 * How the user has organized the list: what is pinned or hidden, and how each zone is sorted and
 * ordered. Stored on the host, so every client connected to this daemon (desktop and phone) sees the
 * same arrangement. Titles and session contents are never stored here, only ids and project names.
 */
export const organizationSchema = z.object({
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

  /** Set once the arrangement kept on a single device has been copied here. */
  migrated: z.boolean().default(false),
});

export type OrganizationSettings = z.infer<typeof organizationSchema>;

export const organizationSettings = defineSettings({
  id: "organization",
  scope: "host",
  version: 1,
  schema: organizationSchema,
});
