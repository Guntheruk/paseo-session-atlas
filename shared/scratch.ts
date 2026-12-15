import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const DEFAULT_SCRATCH = "~/Documents/Agents/scratch";

/** Where sessions that belong to no project are started. Neutral on purpose: it serves every coding agent. */
export function scratchPath(configured: string, home: string): string {
  const raw = configured.trim() || DEFAULT_SCRATCH;
  const expanded = raw === "~" ? home : raw.startsWith("~/") ? home + raw.slice(1) : raw;
  return expanded.length > 1 ? expanded.replace(/\/+$/, "") : expanded;
}

export function scratchError(configured: string): string | null {
  const raw = configured.trim();
  if (!raw) return null;
  if (!(raw === "~" || raw.startsWith("~/") || raw.startsWith("/"))) return "需要以 / 或 ~/ 开头的路径";
  if (/[\r\n]/.test(raw)) return "路径不能换行";
  return null;
}

export const scratchInfo = defineRpc({
  name: "scratch.info",
  input: z.object({}),
  output: z.object({ path: z.string() }),
});

export const scratchEnsure = defineRpc({
  name: "scratch.ensure",
  input: z.object({}),
  output: z.object({ path: z.string(), error: z.string().optional() }),
});
