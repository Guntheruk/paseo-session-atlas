import { sortSessions, type Group, type Session } from "./model.ts";

/** Case, `-`, `_`, `.`, `/` and spaces are ignored, so `pt002` finds `PT-002` and `kevin brain` finds `kevin-brain`. */
export function squash(text: string): string {
  return text.toLowerCase().replace(/[\s_\-./]+/g, "");
}

export function parseQuery(query: string): string[] {
  return query
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** Everything a session can be found by: its title, project, workspace, directory, agent, and the ids of both the Paseo agent and the underlying session. */
export function haystack(s: Session): string {
  return [s.title, s.group, s.workspace, s.cwd, s.provider, s.id, s.sessionId].filter(Boolean).join("\n");
}

/** Every word has to appear, in any order. A word matches the text as written or with separators ignored. */
export function matches(session: Session, terms: readonly string[]): boolean {
  if (!terms.length) return true;
  const raw = haystack(session).toLowerCase();
  const flat = squash(raw);
  return terms.every((t) => raw.includes(t.toLowerCase()) || (squash(t).length > 0 && flat.includes(squash(t))));
}

export interface SearchResult {
  groups: Group[];
  total: number;
}

/**
 * Sessions matching the query, by project, newest project first. Pinned, hidden and archived
 * sessions are included: the point is to find what the list itself does not show.
 */
export function searchSessions(sessions: readonly Session[], query: string): SearchResult {
  const terms = parseQuery(query);
  if (!terms.length) return { groups: [], total: 0 };
  const byGroup = new Map<string, Session[]>();
  for (const s of sessions) {
    if (!matches(s, terms)) continue;
    const list = byGroup.get(s.group);
    if (list) list.push(s);
    else byGroup.set(s.group, [s]);
  }
  const groups = [...byGroup].map(([title, items]): Group => {
    const sorted = sortSessions(items, "activity");
    return { key: `search:${title}`, title, items: sorted, latest: Math.max(...sorted.map((x) => x.lastActivityAt)), added: 0, pinned: false };
  });
  groups.sort((a, b) => b.latest - a.latest || a.title.localeCompare(b.title));
  return { groups, total: groups.reduce((n, g) => n + g.items.length, 0) };
}

export const RESULT_LIMIT = 50;
export const RECENT_LIMIT = 10;

export interface Listing {
  /** Shown as the heading: what the list is. */
  heading: string;
  groups: Group[];
  /** The sessions in the order they are shown, which is the order Enter walks. */
  flat: Session[];
  total: number;
  truncated: boolean;
}

function cut(groups: Group[], limit: number): { groups: Group[]; flat: Session[] } {
  const out: Group[] = [];
  const flat: Session[] = [];
  for (const g of groups) {
    const room = limit - flat.length;
    if (room <= 0) break;
    const items = g.items.slice(0, room);
    out.push({ ...g, items });
    flat.push(...items);
  }
  return { groups: out, flat };
}

/** What the search popup shows: the matches for a query, or the most recently active sessions while the box is empty. */
export function listing(sessions: readonly Session[], query: string, limit = RESULT_LIMIT): Listing {
  if (!parseQuery(query).length) {
    const recent = sortSessions(sessions, "activity").slice(0, RECENT_LIMIT);
    const groups = new Map<string, Session[]>();
    for (const s of recent) groups.set(s.group, [...(groups.get(s.group) ?? []), s]);
    const list = [...groups].map(([title, items]): Group => ({ key: `search:${title}`, title, items, latest: Math.max(...items.map((x) => x.lastActivityAt)), added: 0, pinned: false }));
    return { heading: "最近活跃", groups: list, flat: list.flatMap((g) => g.items), total: recent.length, truncated: false };
  }
  const found = searchSessions(sessions, query);
  const shown = cut(found.groups, limit);
  return { heading: "搜索结果", groups: shown.groups, flat: shown.flat, total: found.total, truncated: found.total > shown.flat.length };
}
