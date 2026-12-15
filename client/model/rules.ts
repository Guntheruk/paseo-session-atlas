import { NO_PROJECT } from "./model.ts";
import { normalizeName } from "./resolve.ts";
import type { RegistrySettings } from "../../shared/registry.ts";

export type Rules = RegistrySettings;

export const EMPTY_RULES: Rules = { renames: {}, aliases: {}, notProject: [], roots: [], moves: {} };

const MAX_HOPS = 5;

/** The name a project goes by in the sidebar, after the user's merges, "not a project" marks and renames. */
export function applyRules(group: string, rules: Rules): string {
  let name = group;
  for (let i = 0; i < MAX_HOPS; i++) {
    const target = rules.aliases[normalizeName(name)];
    if (!target || target === name) break;
    name = target;
  }
  if (rules.notProject.some((n) => normalizeName(n) === normalizeName(name))) return NO_PROJECT;
  return rules.renames[name] ?? name;
}

/** The original name behind a displayed one. */
export function baseName(display: string, rules: Rules): string {
  return Object.keys(rules.renames).find((k) => rules.renames[k] === display) ?? display;
}

export function renameError(next: string, current: string, existing: readonly string[]): string | null {
  const name = next.trim();
  if (!name) return "名称不能为空";
  if (/[\r\n]/.test(name)) return "名称不能换行";
  if (name.length > 60) return "名称不能超过 60 个字";
  if (name === NO_PROJECT) return `「${NO_PROJECT}」是保留名称`;
  if (name !== current && existing.some((e) => normalizeName(e) === normalizeName(name))) return "已有同名项目，请使用「合并」";
  return null;
}

export function renameProject(rules: Rules, current: string, next: string): Rules {
  const name = next.trim();
  const base = baseName(current, rules);
  const renames = { ...rules.renames };
  if (name === base) delete renames[base];
  else renames[base] = name;
  return { ...rules, renames };
}

/** Folds `from` into `into`: its sessions, names and directories now belong to `into`. */
export function mergeProject(rules: Rules, from: string, into: string): Rules {
  const fromBase = baseName(from, rules);
  const intoBase = baseName(into, rules);
  if (fromBase === intoBase) return rules;
  const aliases: Record<string, string> = {};
  for (const [alias, target] of Object.entries(rules.aliases)) aliases[alias] = target === fromBase ? intoBase : target;
  aliases[normalizeName(fromBase)] = intoBase;
  const renames = { ...rules.renames };
  delete renames[fromBase];
  return {
    ...rules,
    aliases,
    renames,
    notProject: rules.notProject.filter((n) => n !== fromBase),
    roots: rules.roots.map((r) => (r.name === fromBase ? { ...r, name: intoBase } : r)),
    moves: Object.fromEntries(Object.entries(rules.moves).map(([id, target]) => [id, target === fromBase ? intoBase : target])),
  };
}

export function aliasesOf(rules: Rules, display: string): string[] {
  const base = baseName(display, rules);
  return Object.entries(rules.aliases)
    .filter(([, target]) => target === base)
    .map(([alias]) => alias);
}

export function aliasError(alias: string, display: string, existing: readonly string[], rules: Rules): string | null {
  const key = normalizeName(alias);
  if (!key) return "别名不能为空";
  if (key === normalizeName(display)) return "别名与项目名相同";
  if (existing.some((e) => normalizeName(e) === key)) return "已有同名项目，请使用「合并」";
  const taken = rules.aliases[key];
  if (taken && taken !== baseName(display, rules)) return `这个别名已属于「${taken}」`;
  return null;
}

export function addAlias(rules: Rules, display: string, alias: string): Rules {
  return { ...rules, aliases: { ...rules.aliases, [normalizeName(alias)]: baseName(display, rules) } };
}

export function removeAlias(rules: Rules, alias: string): Rules {
  const aliases = { ...rules.aliases };
  delete aliases[normalizeName(alias)];
  return { ...rules, aliases };
}

export function rootsOf(rules: Rules, display: string): string[] {
  const base = baseName(display, rules);
  return rules.roots.filter((r) => r.name === base).map((r) => r.path);
}

export function rootError(path: string, rules: Rules): string | null {
  const p = path.trim();
  if (!p.startsWith("/")) return "需要以 / 开头的绝对路径";
  if (/[\r\n]/.test(p)) return "路径不能换行";
  if (rules.roots.some((r) => r.path === p.replace(/\/+$/, ""))) return "这个目录已经添加过";
  return null;
}

export function addRoot(rules: Rules, display: string, path: string): Rules {
  const clean = path.trim().replace(/\/+$/, "") || "/";
  return { ...rules, roots: [...rules.roots, { path: clean, name: baseName(display, rules) }] };
}

export function removeRoot(rules: Rules, path: string): Rules {
  return { ...rules, roots: rules.roots.filter((r) => r.path !== path) };
}

export function setNotProject(rules: Rules, display: string, on: boolean): Rules {
  const base = baseName(display, rules);
  const rest = rules.notProject.filter((n) => n !== base);
  return { ...rules, notProject: on ? [...rest, base] : rest };
}

export function isNotProject(rules: Rules, display: string): boolean {
  return rules.notProject.includes(baseName(display, rules));
}

/** A project title appears in pinned, hidden and ordering lists; a rename or merge has to follow it there. */
export function renameInList(list: readonly string[], from: string, to: string): string[] {
  const out: string[] = [];
  for (const item of list) {
    const next = item === from ? to : item;
    if (!out.includes(next)) out.push(next);
  }
  return out;
}

/** Where a hand-moved session now lives, or null when it was never moved. */
export function movedTo(rules: Rules, sessionId: string): string | null {
  const base = rules.moves[sessionId];
  return base ? applyRules(base, rules) : null;
}

export function moveSession(rules: Rules, sessionId: string, display: string): Rules {
  return { ...rules, moves: { ...rules.moves, [sessionId]: baseName(display, rules) } };
}

export function clearMove(rules: Rules, sessionId: string): Rules {
  const moves = { ...rules.moves };
  delete moves[sessionId];
  return { ...rules, moves };
}

/** Project names the user changed, as [original, shown]. */
export function renamedProjects(rules: Rules): [string, string][] {
  return Object.entries(rules.renames);
}

export function restoreName(rules: Rules, base: string): Rules {
  const renames = { ...rules.renames };
  delete renames[base];
  return { ...rules, renames };
}

/** The projects marked "not a project", under the names they show now. */
export function notProjectNames(rules: Rules): string[] {
  return rules.notProject.map((base) => rules.renames[base] ?? base);
}

/** Drops hand-made moves of sessions that no longer exist, so the list of rules does not collect dead entries. */
export function pruneMoves(rules: Rules, existing: ReadonlySet<string>): { rules: Rules; removed: number } {
  const kept = Object.entries(rules.moves).filter(([id]) => existing.has(id));
  const removed = Object.keys(rules.moves).length - kept.length;
  return removed ? { rules: { ...rules, moves: Object.fromEntries(kept) }, removed } : { rules, removed: 0 };
}

export function ruleCount(rules: Rules): number {
  return (
    Object.keys(rules.renames).length +
    Object.keys(rules.aliases).length +
    rules.notProject.length +
    rules.roots.length +
    Object.keys(rules.moves).length
  );
}
