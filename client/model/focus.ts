import type { Group, Layout, Session } from "./model.ts";

export type SidebarViewMode = "focus" | "all";
export type FocusBucketKey = string;

const DAY_MS = 86_400_000;
const MAX_BUCKETS = 8;
const MAX_DAYS = 3650;

export const DEFAULT_FOCUS_BUCKETS: readonly number[] = [3, 7, 14, 30];
export const DEFAULT_FOCUS_BUCKETS_TEXT = "3, 7, 14, 30";

export interface FocusOptions {
  now: number;
  includePinned?: boolean;
  bucketDays?: readonly number[];
}

export interface FocusBucket {
  key: FocusBucketKey;
  days: number;
  defaultCollapsed: boolean;
  group: Group;
}

export interface FocusLayout {
  pinned: Group | null;
  buckets: FocusBucket[];
  /** Largest bucket boundary in days (e.g. 30 for default 3,7,14,30). */
  maxDays: number;
  /** Non-pinned, non-hidden sessions older than maxDays (not shown in any Focus bucket). */
  olderTotal: number;
}

/**
 * Parses a comma/space-separated list of positive day boundaries (e.g. "1, 3, 7, 14"),
 * deduplicated and sorted ascending. Falls back to [3, 7, 14, 30] when blank or invalid.
 */
export function parseFocusBuckets(raw: string | null | undefined): number[] {
  const nums = new Set<number>();
  for (const part of (raw ?? "").split(/[\s,，、;]+/)) {
    if (!part) continue;
    const n = Math.floor(Number(part));
    if (Number.isFinite(n) && n >= 1 && n <= MAX_DAYS) nums.add(n);
  }
  const sorted = [...nums].sort((a, b) => a - b).slice(0, MAX_BUCKETS);
  return sorted.length > 0 ? sorted : [...DEFAULT_FOCUS_BUCKETS];
}

/**
 * Computes whether a Focus bucket is collapsed given its default and the set of user-toggled keys.
 * XOR semantics ensure existing users get the first 2 buckets expanded and the rest collapsed.
 */
export function isBucketCollapsed(bucket: Pick<FocusBucket, "key" | "defaultCollapsed">, toggledKeys: readonly string[]): boolean {
  const flipped = toggledKeys.includes(bucket.key);
  return flipped ? !bucket.defaultCollapsed : bucket.defaultCollapsed;
}

/**
 * Builds the Focus sidebar view (Scheme B):
 * - Top: Pinned zone (unchanged).
 * - Middle: Mutually exclusive time buckets (default 3d / 7d / 14d / 30d), strictly excluding Hidden.
 *   When `includePinned` is true, pinned sessions also participate in the time buckets; otherwise
 *   they appear only in Pinned.
 * - No project tree duplication: each non-pinned session appears in at most one bucket.
 */
export function buildFocusLayout(layout: Layout, options: FocusOptions): FocusLayout {
  const includePinned = Boolean(options.includePinned);
  const daysList =
    options.bucketDays && options.bucketDays.length > 0
      ? [...new Set(options.bucketDays.filter((n) => Number.isFinite(n) && n >= 1))].sort((a, b) => a - b).slice(0, MAX_BUCKETS)
      : [...DEFAULT_FOCUS_BUCKETS];
  const defs = daysList.map((days, index) => ({
    key: `${days}d`,
    days,
    defaultCollapsed: index >= 2,
  }));

  const pinnedIds = new Set((layout.pinned?.items ?? []).map((s) => s.id));
  const pool: Session[] = [];
  for (const g of layout.groups) {
    for (const s of g.items) pool.push(s);
  }
  if (includePinned && layout.pinned) {
    for (const s of layout.pinned.items) pool.push(s);
  }

  pool.sort((a, b) => b.lastActivityAt - a.lastActivityAt || a.title.localeCompare(b.title));

  const perBucket = new Map<string, Session[]>(defs.map((b) => [b.key, []]));
  let olderTotal = 0;

  for (const s of pool) {
    const age = s.lastActivityAt > 0 ? Math.max(0, options.now - s.lastActivityAt) : Infinity;
    let placed = false;
    for (const b of defs) {
      if (age <= b.days * DAY_MS) {
        perBucket.get(b.key)!.push(s);
        placed = true;
        break;
      }
    }
    if (!placed && !pinnedIds.has(s.id)) {
      olderTotal += 1;
    }
  }

  const buckets: FocusBucket[] = defs.map((b) => {
    const items = perBucket.get(b.key)!;
    return {
      key: b.key,
      days: b.days,
      defaultCollapsed: b.defaultCollapsed,
      group: {
        key: `__focus_${b.key}__`,
        title: `__focus_${b.key}__`,
        items,
        latest: items[0]?.lastActivityAt ?? 0,
        added: 0,
        pinned: false,
      },
    };
  });

  return {
    pinned: layout.pinned,
    buckets,
    maxDays: defs[defs.length - 1]?.days ?? 30,
    olderTotal,
  };
}

/** Whether a session id is visible inside the Focus view's Pinned or time-bucket zones. */
export function inFocusLayout(focus: FocusLayout, id: string): boolean {
  if (focus.pinned?.items.some((s) => s.id === id)) return true;
  return focus.buckets.some((b) => b.group.items.some((s) => s.id === id));
}
