import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const codexProject = z.object({
  name: z.string(),
  roots: z.array(z.string()),
});

export type CodexProject = z.infer<typeof codexProject>;

export const codexProjects = defineRpc({
  name: "codex.projects",
  input: z.object({}),
  output: z.object({ projects: z.array(codexProject) }),
});

/**
 * Reads the project list out of Codex's desktop state file. That file is Codex's own and its shape
 * can change, so anything unexpected yields fewer projects instead of an error.
 */
export function parseCodexProjects(raw: unknown): CodexProject[] {
  const table = (raw as { "local-projects"?: unknown } | null)?.["local-projects"];
  if (!table || typeof table !== "object") return [];
  const entries = Array.isArray(table) ? table : Object.values(table as Record<string, unknown>);
  const projects: CodexProject[] = [];
  for (const entry of entries) {
    const e = entry as { name?: unknown; rootPaths?: unknown } | null;
    if (!e || typeof e.name !== "string" || !e.name.trim()) continue;
    const roots = Array.isArray(e.rootPaths) ? e.rootPaths.filter((r): r is string => typeof r === "string" && r.length > 0) : [];
    projects.push({ name: e.name.trim(), roots });
  }
  return projects;
}
