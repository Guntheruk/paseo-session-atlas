import type { CodexProject } from "../../shared/codex-projects.ts";
import { toSession, type AgentLike, type Session } from "./model.ts";
import { buildRegistry, resolveGroup, type WorkspaceInfo } from "./resolve.ts";
import { applyRules, movedTo, type Rules } from "./rules.ts";

/** Everything needed to place sessions in projects, before the user's own rules are applied. */
export interface SessionData {
  agents: AgentLike[];
  workspaces: [string, WorkspaceInfo][];
  known: CodexProject[];
  scratch: string;
}

/** Where each session belongs: what can be worked out, then the user's own merges, renames and marks on top. */
export function resolveSessions(data: SessionData, rules: Rules): Session[] {
  const workspaces = new Map(data.workspaces);
  const extra = rules.roots.map((r) => ({ name: r.name, roots: [r.path] }));
  const registry = buildRegistry(data.agents.map((a) => ({ labels: a.labels, cwd: a.cwd })), [...data.known, ...extra]);
  return data.agents.map((a) => {
    const workspace = a.workspaceId ? workspaces.get(a.workspaceId) : undefined;
    const group = movedTo(rules, a.id) ?? applyRules(resolveGroup({ labels: a.labels, cwd: a.cwd, workspace, scratch: data.scratch }, registry), rules);
    return toSession(a, group, workspace?.name ?? "");
  });
}

/**
 * A cheap fingerprint of what the sidebar shows, so an unchanged reload does not redraw anything.
 * It covers the fields that appear on screen or decide placement, not whole agent snapshots.
 */
export function dataSignature(data: SessionData): string {
  const parts: string[] = [data.scratch, String(data.known.length)];
  for (const a of data.agents) {
    parts.push(
      a.id,
      a.title ?? "",
      a.status ?? "",
      a.archivedAt ?? "",
      a.updatedAt ?? "",
      a.lastUserMessageAt ?? "",
      a.workspaceId ?? "",
      a.cwd ?? "",
      a.labels?.codexGroup ?? "",
      a.labels?.codexLastActive ?? "",
    );
  }
  for (const [id, w] of data.workspaces) parts.push(id, w.name ?? "", w.projectName, w.directory ?? "");
  return parts.join("\u0001");
}

const CACHE_VERSION = 1;
const KEPT_LABELS = ["codexGroup", "codexProject", "codexThread", "codexLastActive", "codexProjectAdded"] as const;

function compactAgent(a: AgentLike): AgentLike {
  const labels: Record<string, string> = {};
  for (const key of KEPT_LABELS) if (a.labels?.[key]) labels[key] = a.labels[key];
  return {
    id: a.id,
    title: a.title ?? null,
    labels,
    lastActivityAt: a.lastActivityAt ?? null,
    lastUserMessageAt: a.lastUserMessageAt ?? null,
    updatedAt: a.updatedAt ?? null,
    archivedAt: a.archivedAt ?? null,
    workspaceId: a.workspaceId ?? null,
    cwd: a.cwd ?? null,
    status: a.status ?? null,
    provider: a.provider ?? null,
    persistence: a.persistence?.sessionId ? { sessionId: a.persistence.sessionId } : null,
  };
}

/** What is kept between launches: only what the sidebar needs, so the saved copy stays small. */
export function encodeCache(hostId: string, data: SessionData): string {
  return JSON.stringify({
    v: CACHE_VERSION,
    host: hostId,
    agents: data.agents.map(compactAgent),
    workspaces: data.workspaces.map(([id, w]) => [id, { projectName: w.projectName, projectRoot: w.projectRoot, directory: w.directory ?? null, name: w.name, kind: w.kind }]),
    known: data.known,
    scratch: data.scratch,
  });
}

/** The saved copy for this host, or null when it is missing, from another host, an older format, or damaged. */
export function decodeCache(text: string, hostId: string): SessionData | null {
  if (!text) return null;
  try {
    const raw = JSON.parse(text) as { v?: number; host?: string; agents?: unknown; workspaces?: unknown; known?: unknown; scratch?: unknown };
    if (raw.v !== CACHE_VERSION || raw.host !== hostId) return null;
    if (!Array.isArray(raw.agents) || !Array.isArray(raw.workspaces) || !Array.isArray(raw.known) || typeof raw.scratch !== "string") return null;
    return { agents: raw.agents as AgentLike[], workspaces: raw.workspaces as [string, WorkspaceInfo][], known: raw.known as CodexProject[], scratch: raw.scratch };
  } catch {
    return null;
  }
}

export type AgentUpdateLike = { kind: "upsert"; agent: { id: string; title?: string | null } } | { kind: "remove"; agentId: string } | { kind: string };

/** Whether a live update changes what the list shows: a title that differs from ours, or a session we do not have yet. Status ticks do not count. */
export function updateChangesList(known: ReadonlyMap<string, string>, update: AgentUpdateLike): boolean {
  if (update.kind !== "upsert") return false;
  const agent = (update as { agent?: { id: string; title?: string | null } }).agent;
  if (!agent) return false;
  const have = known.get(agent.id);
  if (have === undefined) return true;
  return have !== (agent.title ?? "");
}

export function knownTitles(data: SessionData | null): Map<string, string> {
  return new Map((data?.agents ?? []).map((a) => [a.id, a.title ?? ""]));
}
