import type { CodexProject } from "../../shared/codex-projects.ts";
import { normalizeName } from "./resolve.ts";
import { baseName, rootsOf, type Rules } from "./rules.ts";

export const DEFAULT_KEY = "session-atlas";
export const LEGACY_DEFAULT_KEY = "codex-sidebar";

export interface WorkspaceLite {
  id: string;
  name: string;
  directory: string;
  kind: string;
  metadata?: Record<string, unknown> | null;
  /** How many sessions live in it. */
  agents: number;
}

function trimPath(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

export function isMarkedDefault(ws: WorkspaceLite): boolean {
  const current = ws.metadata?.[DEFAULT_KEY] as { default?: unknown } | undefined;
  const legacy = ws.metadata?.[LEGACY_DEFAULT_KEY] as { default?: unknown } | undefined;
  return current?.default === true || legacy?.default === true;
}

/**
 * The directory a project's default workspace lives in: one the user added, else the first root
 * Codex knows, else the directory most of its sessions ran in.
 */
export function primaryRoot(input: { project: string; rules: Rules; known: readonly CodexProject[]; cwds: readonly string[] }): string | null {
  const added = rootsOf(input.rules, input.project)[0];
  if (added) return trimPath(added);
  const key = normalizeName(baseName(input.project, input.rules));
  const codex = input.known.find((p) => normalizeName(p.name) === key)?.roots[0];
  if (codex) return trimPath(codex);
  const counts = new Map<string, number>();
  for (const cwd of input.cwds) if (cwd.startsWith("/")) counts.set(trimPath(cwd), (counts.get(trimPath(cwd)) ?? 0) + 1);
  const best = [...counts].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0];
  return best ? best[0] : null;
}

/** An existing plain workspace for the directory, preferring the one marked default, then the one named like the project, then the busiest. */
export function pickDefaultWorkspace(root: string, projectName: string, workspaces: readonly WorkspaceLite[]): WorkspaceLite | null {
  const target = trimPath(root);
  const candidates = workspaces.filter((w) => w.kind !== "worktree" && trimPath(w.directory) === target);
  if (!candidates.length) return null;
  return (
    candidates.find(isMarkedDefault) ??
    candidates.find((w) => w.name === projectName) ??
    [...candidates].sort((a, b) => b.agents - a.agents)[0]
  );
}

/** Finds an open draft or new-tab panel in a workspace layout, preferring a draft tab. */
export function findNewSessionTabId(tabs: readonly { id: string; panelId: string }[]): string | null {
  const draft = tabs.find((tab) => tab.panelId === "paseo/draft");
  if (draft) return draft.id;
  const newTab = tabs.find((tab) => tab.panelId === "paseo/new_tab");
  return newTab?.id ?? null;
}
