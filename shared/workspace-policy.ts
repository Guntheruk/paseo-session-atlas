import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** Off by default: it changes what Paseo's own "new workspace" does. */
export const workspacePolicySchema = z.object({
  blockDuplicates: z.boolean().default(false),
  /** Notify when a newly created workspace shares the same name as an existing one. */
  notifyDuplicateNames: z.boolean().default(false),
  /** Where sessions with no project start; empty means the default. */
  scratchDir: z.string().default(""),
});

export type WorkspacePolicy = z.infer<typeof workspacePolicySchema>;

export const workspacePolicySettings = defineSettings({
  id: "workspace-policy",
  scope: "host",
  version: 1,
  schema: workspacePolicySchema,
});

export interface KnownWorkspace {
  id: string;
  name: string;
  directory: string;
  kind: string;
}

function trimPath(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/** The plain workspace already backing this directory, if any. Worktree workspaces are a deliberate extra and never count. */
export function duplicateWorkspace(path: string, workspaces: readonly KnownWorkspace[]): KnownWorkspace | null {
  const target = trimPath(path);
  return workspaces.find((w) => w.kind !== "worktree" && trimPath(w.directory) === target) ?? null;
}

/** The older plain workspace a new one duplicates: same directory, created earlier (ids sort by creation is not guaranteed, so the new one is excluded by id). */
export function originalOf(created: { id: string; cwd: string }, workspaces: readonly KnownWorkspace[]): KnownWorkspace | null {
  return duplicateWorkspace(created.cwd, workspaces.filter((w) => w.id !== created.id));
}

export function noticeBody(existing: KnownWorkspace): string {
  return `这个目录已经有 workspace「${existing.name}」。建议直接用它，新建的这个可以归档。点这条通知打开已有的。`;
}

export function duplicateMessage(existing: KnownWorkspace): string {
  return `这个目录已经有 workspace「${existing.name}」，请直接使用它：在“Session Atlas”侧边栏的项目行点 +，或在它的标签栏里新建会话。（可在设置 → 插件 → 新建 workspace 里关闭这项限制）`;
}

/** Another workspace that already has the same display name (case-insensitive, trimmed), or null. */
export function sameNameWorkspace(created: { id: string; name: string }, workspaces: readonly KnownWorkspace[]): KnownWorkspace | null {
  const target = created.name.trim().toLowerCase();
  if (!target) return null;
  return workspaces.find((w) => w.id !== created.id && w.name.trim().toLowerCase() === target) ?? null;
}

export function sameNameNoticeBody(existing: KnownWorkspace): string {
  return `已有同名 workspace「${existing.name}」。建议修改名称以便区分，或点这条通知打开已有的。`;
}
