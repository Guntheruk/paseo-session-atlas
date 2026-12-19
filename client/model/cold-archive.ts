import type { OrganizationSettings } from "../../shared/organization.ts";
import type { Session } from "./model.ts";

export type CleanupPreset = "hidden_14d" | "archived_14d" | "inactive_30d";

const DAY_MS = 86_400_000;

export interface CleanupScope {
  pinnedIds: ReadonlySet<string>;
  hiddenIds: ReadonlySet<string>;
}

/**
 * Selects sessions eligible for Bulk Cold Archive under a given preset.
 * Running sessions are never offered. Oldest sessions appear first.
 */
export function coldArchiveCandidates(
  sessions: readonly Session[],
  scope: CleanupScope,
  preset: CleanupPreset,
  now: number,
): Session[] {
  const cutoffMs = preset === "inactive_30d" ? 30 * DAY_MS : 14 * DAY_MS;
  return sessions
    .filter((s) => {
      if (s.status === "running") return false;
      const age = s.lastActivityAt > 0 ? Math.max(0, now - s.lastActivityAt) : Infinity;
      if (age < cutoffMs) return false;
      if (preset === "hidden_14d") return scope.hiddenIds.has(s.id);
      if (scope.pinnedIds.has(s.id)) return false;
      if (preset === "archived_14d") return s.paseoArchived;
      return true;
    })
    .sort((a, b) => a.lastActivityAt - b.lastActivityAt || a.title.localeCompare(b.title));
}

/** Removes cold-archived agent ids from organization lists so no stale ids accumulate. */
export function pruneRemovedIds(org: OrganizationSettings, removedIds: readonly string[]): Partial<OrganizationSettings> {
  if (!removedIds.length) return {};
  const gone = new Set(removedIds);
  const keep = (list: readonly string[]) => list.filter((id) => !gone.has(id));
  return {
    archived: keep(org.archived),
    pinnedSessions: keep(org.pinnedSessions),
    pinnedOrder: keep(org.pinnedOrder),
    projectSessionOrder: keep(org.projectSessionOrder),
    hiddenSessionOrder: keep(org.hiddenSessionOrder),
  };
}
