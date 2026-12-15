export interface OrgData {
  archived: readonly string[];
  pinnedSessions: readonly string[];
  pinnedProjects: readonly string[];
  hiddenProjects: readonly string[];
  pinnedSessionSort: string;
  pinnedOrder: readonly string[];
  projectSort: string;
  projectOrder: readonly string[];
  projectSessionSort: string;
  projectSessionOrder: readonly string[];
  hiddenProjectSort: string;
  hiddenProjectOrder: readonly string[];
  hiddenSessionSort: string;
  hiddenSessionOrder: readonly string[];
}

export const ORG_DEFAULTS: OrgData = {
  archived: [],
  pinnedSessions: [],
  pinnedProjects: [],
  hiddenProjects: [],
  pinnedSessionSort: "activity",
  pinnedOrder: [],
  projectSort: "recent",
  projectOrder: [],
  projectSessionSort: "activity",
  projectSessionOrder: [],
  hiddenProjectSort: "recent",
  hiddenProjectOrder: [],
  hiddenSessionSort: "activity",
  hiddenSessionOrder: [],
};

export const ORG_KEYS = Object.keys(ORG_DEFAULTS) as (keyof OrgData)[];

/** Just the organization fields of a larger settings object. */
export function pickOrg(values: Partial<OrgData>): OrgData {
  const out: Record<string, unknown> = {};
  for (const key of ORG_KEYS) out[key] = values[key] ?? ORG_DEFAULTS[key];
  return out as unknown as OrgData;
}

/** Whether anything differs from a fresh start: something pinned or hidden, or a non-default sort or order. */
export function hasOrganization(values: Partial<OrgData>): boolean {
  const v = pickOrg(values);
  return ORG_KEYS.some((key) => {
    const a = v[key];
    const b = ORG_DEFAULTS[key];
    return Array.isArray(a) ? a.length > 0 : a !== b;
  });
}

export type Migration =
  | { action: "none" }
  | { action: "mark" }
  | { action: "copy"; values: OrgData };

/**
 * Moving an arrangement kept on one device to the host, once.
 *  - host already marked: nothing to do.
 *  - host already has an arrangement (another device got there first): just mark it, never overwrite.
 *  - host is empty and this device has one: copy it and mark.
 *  - both empty: do nothing and do not mark, so a device with data that opens later can still migrate.
 */
export function planMigration(device: Partial<OrgData>, host: Partial<OrgData> & { migrated?: boolean }): Migration {
  if (host.migrated) return { action: "none" };
  if (hasOrganization(host)) return { action: "mark" };
  if (hasOrganization(device)) return { action: "copy", values: pickOrg(device) };
  return { action: "none" };
}
