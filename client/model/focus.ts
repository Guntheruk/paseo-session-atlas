import type { Group, Layout, Session } from "./model.ts";

export type SidebarViewMode = "focus" | "all";

export const RECENT_GROUP = "__recent__";
export const DEFAULT_FOCUS_DAYS = 7;
export const DEFAULT_FOCUS_LIMIT = 10;
export const FOCUS_DAY_OPTIONS = [3, 7, 14, 30] as const;

const DAY_MS = 86_400_000;

export interface FocusOptions {
  now: number;
  windowDays?: number;
  recentLimit?: number;
  activeId?: string | null;
}

export interface FocusGroup extends Group {
  /** Number of older sessions in this project that were auto-folded out of Focus view. */
  olderCount: number;
}

export interface FocusLayout {
  pinned: Group | null;
  recent: Group | null;
  groups: FocusGroup[];
  /** Total non-pinned, non-hidden sessions folded out of Focus across all projects. */
  olderTotal: number;
}

/**
 * A session stays in the Focus working set when it is still active in Paseo (not Paseo-archived),
 * currently open, or had activity within the configured time window.
 */
export function isFocusSession(session: Session, now: number, windowDays: number = DEFAULT_FOCUS_DAYS, activeId?: string | null): boolean {
  if (activeId && session.id === activeId) return true;
  if (!session.paseoArchived) return true;
  const days = Math.max(1, windowDays);
  return session.lastActivityAt > 0 && now - session.lastActivityAt <= days * DAY_MS;
}

/**
 * Builds the Focus sidebar view from the full layout:
 * - Pinned sessions stay unchanged at the top.
 * - Recent shows a flat cross-project list of the top recent Focus sessions.
 * - Projects keeps pinned projects and projects with Focus sessions, tracking how many older
 *   sessions were auto-folded so the user can jump to All view in one click.
 */
export function buildFocusLayout(layout: Layout, options: FocusOptions): FocusLayout {
  const windowDays = options.windowDays ?? DEFAULT_FOCUS_DAYS;
  const recentLimit = options.recentLimit ?? DEFAULT_FOCUS_LIMIT;
  const activeId = options.activeId ?? null;

  const focusSessions: Session[] = [];
  const groups: FocusGroup[] = [];
  let olderTotal = 0;

  for (const group of layout.groups) {
    const kept: Session[] = [];
    let olderCount = 0;
    for (const s of group.items) {
      if (isFocusSession(s, options.now, windowDays, activeId)) {
        kept.push(s);
        focusSessions.push(s);
      } else {
        olderCount += 1;
        olderTotal += 1;
      }
    }
    if (kept.length > 0 || group.pinned) {
      groups.push({
        ...group,
        items: kept,
        latest: kept.reduce((m, s) => Math.max(m, s.lastActivityAt), 0),
        olderCount,
      });
    }
  }

  const recentItems = [...focusSessions]
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt || a.title.localeCompare(b.title))
    .slice(0, Math.max(1, recentLimit));

  const recent: Group | null =
    recentItems.length > 0
      ? {
          key: RECENT_GROUP,
          title: RECENT_GROUP,
          items: recentItems,
          latest: recentItems[0]?.lastActivityAt ?? 0,
          added: 0,
          pinned: false,
        }
      : null;

  return {
    pinned: layout.pinned,
    recent,
    groups,
    olderTotal,
  };
}

/** Whether a session id is visible inside the Focus view's Pinned / Recent / Projects zones. */
export function inFocusLayout(focus: FocusLayout, id: string): boolean {
  if (focus.pinned?.items.some((s) => s.id === id)) return true;
  if (focus.recent?.items.some((s) => s.id === id)) return true;
  return focus.groups.some((g) => g.items.some((s) => s.id === id));
}
