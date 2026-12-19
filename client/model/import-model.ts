import { USER_KINDS, type CodexThread } from "../../shared/codex-import.ts";

export interface ImportFilter {
  query: string;
  includeArchived: boolean;
  /** Hide threads that already exist in Paseo. */
  onlyNew: boolean;
}

export const DEFAULT_FILTER: ImportFilter = { query: "", includeArchived: false, onlyNew: true };

/** A thread can be imported when it is not in Paseo yet and its directory exists; Paseo needs the directory to open it. */
export function importable(t: CodexThread): boolean {
  return !t.agentId && t.cwdExists;
}

function matchesQuery(t: CodexThread, q: string): boolean {
  return !q || `${t.name}\n${t.project}\n${t.group}\n${t.cwd}\n${t.id}`.toLowerCase().includes(q);
}

/** The user's own conversations that match the filter. Guardian reviews and sub-agents are never offered. */
export function visibleThreads(threads: readonly CodexThread[], filter: ImportFilter): CodexThread[] {
  const q = filter.query.trim().toLowerCase();
  return threads.filter((t) => {
    if (!USER_KINDS.includes(t.kind)) return false;
    if (t.archived && !filter.includeArchived) return false;
    if (filter.onlyNew && t.agentId) return false;
    if (!matchesQuery(t, q)) return false;
    return true;
  });
}

/**
 * When "onlyNew" is enabled alongside a search query, counts already-imported user threads that
 * match the query so the UI can explain why a thread the user searched for is hidden.
 */
export function hiddenImportedMatchCount(threads: readonly CodexThread[], filter: ImportFilter): number {
  const q = filter.query.trim().toLowerCase();
  if (!filter.onlyNew || !q) return 0;
  let count = 0;
  for (const t of threads) {
    if (!USER_KINDS.includes(t.kind)) continue;
    if (t.archived && !filter.includeArchived) continue;
    if (!t.agentId) continue;
    if (matchesQuery(t, q)) count += 1;
  }
  return count;
}

export interface ThreadGroup {
  project: string;
  threads: CodexThread[];
}

/** Threads grouped by Codex project, the project with the most recent activity first. */
export function groupThreads(threads: readonly CodexThread[]): ThreadGroup[] {
  const groups = new Map<string, CodexThread[]>();
  for (const t of threads) {
    const list = groups.get(t.project);
    if (list) list.push(t);
    else groups.set(t.project, [t]);
  }
  const newest = (g: CodexThread[]) => Math.max(...g.map((t) => t.recencyMs));
  return [...groups]
    .map(([project, list]) => ({ project, threads: [...list].sort((a, b) => b.recencyMs - a.recencyMs) }))
    .sort((a, b) => newest(b.threads) - newest(a.threads));
}

export function toggle(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Selects every importable thread in `threads`, or clears them all when they are already all selected. */
export function toggleAll(selected: ReadonlySet<string>, threads: readonly CodexThread[]): Set<string> {
  const ids = threads.filter(importable).map((t) => t.id);
  const next = new Set(selected);
  if (ids.length && ids.every((id) => next.has(id))) for (const id of ids) next.delete(id);
  else for (const id of ids) next.add(id);
  return next;
}

/** What is still selected after the list changed: only threads that can still be imported. */
export function pruneSelection(selected: ReadonlySet<string>, threads: readonly CodexThread[]): Set<string> {
  const ok = new Set(threads.filter(importable).map((t) => t.id));
  return new Set([...selected].filter((id) => ok.has(id)));
}

export interface ImportResult {
  id: string;
  ok: boolean;
  error?: string;
  renamed?: boolean;
}

export function summarize(results: readonly ImportResult[]): { done: number; failed: ImportResult[]; unnamed: number } {
  const failed = results.filter((r) => !r.ok);
  return { done: results.length - failed.length, failed, unnamed: results.filter((r) => r.ok && r.renamed === false).length };
}

export function summaryText(results: readonly ImportResult[], nameOf: (id: string) => string): string {
  const { done, failed, unnamed } = summarize(results);
  const parts = [`已导入 ${done} 条`];
  if (unnamed) parts.push(`其中 ${unnamed} 条没能改成 Codex 里的标题`);
  if (failed.length) parts.push(`${failed.length} 条失败：${failed.slice(0, 3).map((f) => `${nameOf(f.id)}（${f.error ?? "未知原因"}）`).join("；")}${failed.length > 3 ? "…" : ""}`);
  return parts.join("，");
}

export function formatWhen(ms: number, now: number = Date.now()): string {
  if (!ms) return "";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return d.getFullYear() === new Date(now).getFullYear() ? day : `${d.getFullYear()}-${day}`;
}

export interface RepairRow {
  threadId: string;
  name: string;
  labels: boolean;
  title: boolean;
}

/** What each ticked row will change. A title is only touched when the user asked for it; a row with nothing left to change is dropped. */
export function repairRequests(rows: readonly RepairRow[], selected: ReadonlySet<string>, fixTitles: boolean): { threadId: string; fixLabels: boolean; fixTitle: boolean }[] {
  return rows
    .filter((r) => selected.has(r.threadId))
    .map((r) => ({ threadId: r.threadId, fixLabels: r.labels, fixTitle: r.title && fixTitles }))
    .filter((r) => r.fixLabels || r.fixTitle);
}

/** Rows that are ticked by default: the ones missing labels. A title that differs may be the user's own rename. */
export function defaultRepairSelection(rows: readonly RepairRow[]): Set<string> {
  return new Set(rows.filter((r) => r.labels).map((r) => r.threadId));
}

export function repairSummary(results: readonly { threadId: string; ok: boolean; error?: string }[], nameOf: (id: string) => string): string {
  const failed = results.filter((r) => !r.ok);
  const parts = [`已修复 ${results.length - failed.length} 条`];
  if (failed.length) parts.push(`${failed.length} 条失败：${failed.slice(0, 3).map((f) => `${nameOf(f.threadId)}（${f.error ?? "未知原因"}）`).join("；")}${failed.length > 3 ? "…" : ""}`);
  return parts.join("，");
}

export interface BatchLike {
  id: string;
  at: number;
  items: readonly { name: string; undone: boolean }[];
}

export function batchTitle(batch: BatchLike, now: number = Date.now()): string {
  const d = new Date(batch.at);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${formatWhen(batch.at, now)} ${pad(d.getHours())}:${pad(d.getMinutes())} · 导入 ${batch.items.length} 条`;
}

export function batchNames(batch: BatchLike, shown = 3): string {
  const names = batch.items.map((i) => i.name);
  return names.slice(0, shown).join("、") + (names.length > shown ? ` 等 ${names.length} 条` : "");
}

export function remaining(batch: BatchLike): number {
  return batch.items.filter((i) => !i.undone).length;
}

export interface UndoResultLike {
  threadId: string;
  ok: boolean;
  error?: string;
  codexRestored?: boolean;
}

/** `codexRestored` is false only when Codex still shows a thread as archived after Paseo's archive carried over. */
export function undoSummary(results: readonly UndoResultLike[], nameOf: (id: string) => string, error?: string): string {
  if (error) return error;
  const failed = results.filter((r) => !r.ok);
  const stuck = results.filter((r) => r.ok && r.codexRestored === false);
  const parts = [`已在 Paseo 归档 ${results.length - failed.length} 条`];
  if (stuck.length) parts.push(`${stuck.length} 条在 Codex 里仍显示为已归档，需要你在 Codex 里手动恢复：${stuck.slice(0, 3).map((r) => nameOf(r.threadId)).join("、")}${stuck.length > 3 ? "…" : ""}`);
  if (failed.length) parts.push(`${failed.length} 条失败：${failed.slice(0, 3).map((f) => `${nameOf(f.threadId)}（${f.error ?? "未知原因"}）`).join("；")}${failed.length > 3 ? "…" : ""}`);
  return parts.join("，");
}

export interface MissingDir {
  path: string;
  count: number;
}

/** Directories that no longer exist, with how many not-yet-imported sessions of the user's own ran in each, most sessions first. */
export function missingDirs(threads: readonly CodexThread[], limit = 5): MissingDir[] {
  const counts = new Map<string, number>();
  for (const t of threads) {
    if (t.agentId || t.cwdExists || !USER_KINDS.includes(t.kind) || !t.cwd) continue;
    counts.set(t.cwd, (counts.get(t.cwd) ?? 0) + 1);
  }
  return [...counts]
    .map(([path, count]) => ({ path, count }))
    .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path))
    .slice(0, limit);
}

export function missingCount(threads: readonly CodexThread[]): number {
  return threads.filter((t) => !t.agentId && !t.cwdExists && USER_KINDS.includes(t.kind)).length;
}
