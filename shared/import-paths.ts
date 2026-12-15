import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const pathMap = z.object({ from: z.string(), to: z.string() });

export type PathMap = z.infer<typeof pathMap>;

/** Where a Codex session's directory moved to. Stored on the host, so the import list is the same from every client. */
export const importPathsSchema = z.object({ maps: z.array(pathMap).default([]) });

export type ImportPaths = z.infer<typeof importPathsSchema>;

export const importPathsSettings = defineSettings({
  id: "import-paths",
  scope: "host",
  version: 1,
  schema: importPathsSchema,
});

function trimPath(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/** `cwd` with the first matching prefix replaced; the longest prefix wins, and a prefix only matches whole path segments. */
export function applyMap(cwd: string, maps: readonly PathMap[]): string {
  const target = trimPath(cwd);
  const ordered = [...maps].sort((a, b) => trimPath(b.from).length - trimPath(a.from).length);
  for (const { from, to } of ordered) {
    const f = trimPath(from);
    if (target === f) return trimPath(to);
    if (target.startsWith(f === "/" ? "/" : f + "/")) return trimPath(to) + (f === "/" ? target : target.slice(f.length));
  }
  return cwd;
}

export function mapError(from: string, to: string, existing: readonly PathMap[]): string | null {
  const f = from.trim();
  const t = to.trim();
  if (!f.startsWith("/") || !t.startsWith("/")) return "两个路径都需要以 / 开头";
  if (/[\r\n]/.test(f + t)) return "路径不能换行";
  if (trimPath(f) === trimPath(t)) return "新旧路径相同";
  if (existing.some((m) => trimPath(m.from) === trimPath(f))) return "这个旧路径已经有映射了，请先删除原来的";
  return null;
}

export function addMap(maps: readonly PathMap[], from: string, to: string): PathMap[] {
  return [...maps, { from: trimPath(from.trim()), to: trimPath(to.trim()) }];
}

export function removeMap(maps: readonly PathMap[], from: string): PathMap[] {
  return maps.filter((m) => m.from !== from);
}
