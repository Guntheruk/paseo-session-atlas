import type { OrganizationSettings } from "../../shared/organization.ts";
import { mergeProject, renameError, renameInList, renameProject, type Rules } from "./rules.ts";

export interface Plan {
  rules: Rules;
  org: Partial<OrganizationSettings>;
}

const without = (list: readonly string[], name: string) => list.filter((x) => x !== name);

/** Renaming changes the project's title, which pins, hides and ordering are keyed by, so they follow it. */
export function planRename(rules: Rules, org: OrganizationSettings, current: string, typed: string, existing: readonly string[]): Plan | { error: string } {
  const error = renameError(typed, current, existing);
  if (error) return { error };
  const next = typed.trim();
  if (next === current) return { error: "名称没有变化" };
  return {
    rules: renameProject(rules, current, next),
    org: {
      pinnedProjects: renameInList(org.pinnedProjects, current, next),
      hiddenProjects: renameInList(org.hiddenProjects, current, next),
      projectOrder: renameInList(org.projectOrder, current, next),
      hiddenProjectOrder: renameInList(org.hiddenProjectOrder, current, next),
    },
  };
}

export function planMerge(rules: Rules, org: OrganizationSettings, from: string, into: string): Plan {
  return {
    rules: mergeProject(rules, from, into),
    org: {
      pinnedProjects: without(org.pinnedProjects, from),
      hiddenProjects: without(org.hiddenProjects, from),
      projectOrder: without(org.projectOrder, from),
      hiddenProjectOrder: without(org.hiddenProjectOrder, from),
    },
  };
}
