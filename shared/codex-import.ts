import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const NO_PROJECT = "(无项目)";

export const codexThread = z.object({
  id: z.string(),
  name: z.string(),
  cwd: z.string(),
  /** The directory to import into: `cwd` after the user's path mappings. */
  mappedCwd: z.string(),
  project: z.string(),
  group: z.string(),
  projectAdded: z.number(),
  recencyMs: z.number(),
  branch: z.string(),
  archived: z.boolean(),
  kind: z.string(),
  /** Whether `mappedCwd` exists; Paseo needs the directory to open a session. */
  cwdExists: z.boolean(),
  /** The Paseo agent this thread was already imported as, if any. */
  agentId: z.string().nullable(),
});

export type CodexThread = z.infer<typeof codexThread>;

export const codexThreads = defineRpc({
  name: "codex.threads",
  input: z.object({}),
  output: z.object({ threads: z.array(codexThread), error: z.string().optional() }),
});

export const importItem = z.object({ id: z.string(), cwd: z.string() });

export const codexImport = defineRpc({
  name: "codex.import",
  input: z.object({ items: z.array(importItem).max(200) }),
  output: z.object({
    results: z.array(z.object({ id: z.string(), ok: z.boolean(), agentId: z.string().optional(), error: z.string().optional(), renamed: z.boolean().optional() })),
  }),
});

/** Kinds that are the user's own conversations; guardian reviews and sub-agents are not. */
export const USER_KINDS: readonly string[] = ["user", "chatgpt_handoff", "automation"];

export function threadKind(source: string | null | undefined, threadSource: string | null | undefined): string {
  if (threadSource) return threadSource;
  if (source && source.trimStart().startsWith("{")) return "subagent";
  return source || "unknown";
}

/** The first non-empty line of the Codex name or title, which is what Codex shows. */
export function displayName(name: string | null | undefined, title: string | null | undefined, id: string): string {
  for (const candidate of [name, title]) {
    const line = (candidate ?? "").trim().split(/\r?\n/)[0]?.trim();
    if (line) return line.slice(0, 100);
  }
  return id.slice(0, 8);
}

interface StoredProject {
  name?: unknown;
  rootPaths?: unknown;
  createdAt?: unknown;
}

export interface CodexState {
  projects: Record<string, StoredProject>;
  assignments: Record<string, { projectId?: unknown }>;
  projectless: string[];
}

export function parseState(raw: unknown): CodexState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const object = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, never>) : {});
  return {
    projects: object(r["local-projects"]),
    assignments: object(r["thread-project-assignments"]),
    projectless: Array.isArray(r["projectless-thread-ids"]) ? (r["projectless-thread-ids"] as unknown[]).filter((x): x is string => typeof x === "string") : [],
  };
}

function trimPath(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/** The project Codex puts a thread in: an explicit assignment, else the project with the longest root above its directory. */
export function findProject(threadId: string, cwd: string, state: CodexState): StoredProject | null {
  const assigned = state.assignments[threadId]?.projectId;
  if (typeof assigned === "string" && state.projects[assigned]) return state.projects[assigned] as StoredProject;
  if (state.projectless.includes(threadId)) return null;
  let best: StoredProject | null = null;
  let bestLength = -1;
  for (const project of Object.values(state.projects)) {
    const roots = Array.isArray(project.rootPaths) ? project.rootPaths : [];
    for (const root of roots) {
      if (typeof root !== "string") continue;
      const r = trimPath(root);
      if ((cwd === r || cwd.startsWith(r + "/")) && r.length > bestLength) {
        best = project;
        bestLength = r.length;
      }
    }
  }
  return best;
}

export function projectName(project: StoredProject | null): string {
  return typeof project?.name === "string" && project.name ? project.name : NO_PROJECT;
}

export function projectAddedMs(project: StoredProject | null): number {
  const v = project?.createdAt;
  return typeof v === "number" && v > 0 ? Math.trunc(v) : 0;
}

/** A thread with no Codex project is grouped under its git repository's name when it has one. */
export function groupName(project: string, repoName: string | null): string {
  return project !== NO_PROJECT ? project : (repoName ?? NO_PROJECT);
}

const clean = (value: string) => value.replace(/[,=]/g, " ");

/** The labels the sidebar and the guard read. `,` and `=` would break `--label key=value`, so they are replaced. */
export function labelsFor(t: Pick<CodexThread, "id" | "project" | "group" | "recencyMs" | "projectAdded">): Record<string, string> {
  const labels: Record<string, string> = {
    source: "codex",
    codexProject: clean(t.project),
    codexGroup: clean(t.group),
    codexThread: t.id,
    codexLastActive: String(t.recencyMs),
  };
  if (t.projectAdded) labels.codexProjectAdded = String(t.projectAdded);
  return labels;
}

/** Labels the sidebar and the guard cannot do without. Activity times drift on their own and are not checked. */
export const REQUIRED_LABELS = ["source", "codexProject", "codexGroup", "codexThread"] as const;

export interface AgentInfo {
  id: string;
  title: string;
  labels: Record<string, string>;
}

export interface RepairNeeds {
  labels: boolean;
  title: boolean;
}

/** What an imported agent is missing compared with its Codex thread. */
export function repairNeeds(thread: Pick<CodexThread, "name">, agent: AgentInfo): RepairNeeds {
  return {
    labels: REQUIRED_LABELS.some((key) => !agent.labels[key]),
    title: agent.title !== thread.name,
  };
}

export const repairItem = z.object({
  threadId: z.string(),
  agentId: z.string(),
  /** The name Codex shows. */
  name: z.string(),
  currentTitle: z.string(),
  project: z.string(),
  labels: z.boolean(),
  title: z.boolean(),
});

export type RepairItem = z.infer<typeof repairItem>;

export const codexRepairs = defineRpc({
  name: "codex.repairs",
  input: z.object({}),
  output: z.object({ items: z.array(repairItem), error: z.string().optional() }),
});

export const codexRepair = defineRpc({
  name: "codex.repair",
  input: z.object({ items: z.array(z.object({ threadId: z.string(), fixLabels: z.boolean(), fixTitle: z.boolean() })).max(200) }),
  output: z.object({ results: z.array(z.object({ threadId: z.string(), ok: z.boolean(), error: z.string().optional() })) }),
});

export const logItem = z.object({
  threadId: z.string(),
  agentId: z.string(),
  name: z.string(),
  /** Whether Codex already had the thread archived when it was imported, so undoing does not unarchive what the user archived. */
  codexArchived: z.boolean(),
  undone: z.boolean(),
});

export const logBatch = z.object({ id: z.string(), at: z.number(), items: z.array(logItem) });

export type LogItem = z.infer<typeof logItem>;
export type LogBatch = z.infer<typeof logBatch>;

export const codexLog = defineRpc({
  name: "codex.log",
  input: z.object({}),
  output: z.object({ batches: z.array(logBatch) }),
});

export const codexUndo = defineRpc({
  name: "codex.undo",
  input: z.object({ batchId: z.string() }),
  output: z.object({
    results: z.array(z.object({ threadId: z.string(), ok: z.boolean(), error: z.string().optional(), codexRestored: z.boolean().optional() })),
    error: z.string().optional(),
  }),
});
