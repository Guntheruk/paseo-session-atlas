import { GROUP_LIMIT, type Layout } from "./model.ts";

export type ZoneKey = "pinned" | "projects" | "hidden";

export interface Place {
  zone: ZoneKey;
  /** The key the device settings use for this project's collapsed and expanded state; null for the pinned group, which is always open. */
  key: string | null;
  index: number;
}

/** Where a session is drawn: pinned, in its project, or among the hidden ones. */
export function locate(id: string, layout: Layout): Place | null {
  const pinned = layout.pinned?.items.findIndex((s) => s.id === id) ?? -1;
  if (pinned >= 0) return { zone: "pinned", key: null, index: pinned };
  for (const g of layout.groups) {
    const index = g.items.findIndex((s) => s.id === id);
    if (index >= 0) return { zone: "projects", key: g.key, index };
  }
  for (const g of layout.hidden) {
    const index = g.items.findIndex((s) => s.id === id);
    if (index >= 0) return { zone: "hidden", key: `hidden:${g.key}`, index };
  }
  return null;
}

export interface Folding {
  zonesCollapsed: readonly string[];
  collapsed: readonly string[];
  expanded: readonly string[];
}

export interface RevealPlan {
  found: boolean;
  changed: boolean;
  next: Folding;
}

/**
 * What has to be opened for a session's row to be on screen: its zone, its project, and the rest of
 * the project when the row falls past the few a project shows by default. Nothing that is already
 * open is touched, and the session itself keeps its pinned or hidden state.
 */
export function revealPlan(id: string, layout: Layout, state: Folding, limit = GROUP_LIMIT): RevealPlan {
  const place = locate(id, layout);
  if (!place) return { found: false, changed: false, next: state };
  const without = (list: readonly string[], key: string) => list.filter((k) => k !== key);
  let { zonesCollapsed, collapsed, expanded } = state;
  if (zonesCollapsed.includes(place.zone)) zonesCollapsed = without(zonesCollapsed, place.zone);
  if (place.key) {
    if (collapsed.includes(place.key)) collapsed = without(collapsed, place.key);
    if (place.index >= limit && !expanded.includes(place.key)) expanded = [...expanded, place.key];
  }
  const changed = zonesCollapsed !== state.zonesCollapsed || collapsed !== state.collapsed || expanded !== state.expanded;
  return { found: true, changed, next: changed ? { zonesCollapsed, collapsed, expanded } : state };
}
