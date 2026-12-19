import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { coldArchiveCandidates, pruneRemovedIds } from "../client/model/cold-archive.ts";
import type { Session } from "../client/model/model.ts";
import { organizationSchema } from "../shared/organization.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);

function session(id: string, overrides: Partial<Session> = {}): Session {
  return {
    id,
    title: `Session ${id}`,
    group: "Alpha",
    lastActivityAt: NOW - 20 * DAY,
    paseoArchived: true,
    workspaceId: "wks_1",
    workspace: "Alpha",
    sessionId: `native-${id}`,
    status: "idle",
    managed: false,
    provider: "codex",
    added: 0,
    cwd: "/tmp/alpha",
    ...overrides,
  };
}

describe("coldArchiveCandidates", () => {
  const items = [
    session("hidden-old", { lastActivityAt: NOW - 20 * DAY }),
    session("hidden-recent", { lastActivityAt: NOW - 3 * DAY }),
    session("arch-old", { lastActivityAt: NOW - 18 * DAY, paseoArchived: true }),
    session("active-35d", { lastActivityAt: NOW - 35 * DAY, paseoArchived: false }),
    session("pinned-40d", { lastActivityAt: NOW - 40 * DAY, paseoArchived: true }),
    session("running-40d", { lastActivityAt: NOW - 40 * DAY, status: "running" }),
  ];
  const scope = {
    pinnedIds: new Set(["pinned-40d"]),
    hiddenIds: new Set(["hidden-old", "hidden-recent"]),
  };

  test("hidden_14d selects only hidden sessions older than 14 days and never running ones", () => {
    assert.deepEqual(
      coldArchiveCandidates(items, scope, "hidden_14d", NOW).map((s) => s.id),
      ["hidden-old"],
    );
  });

  test("archived_14d selects unpinned Paseo-archived sessions older than 14 days, oldest first", () => {
    assert.deepEqual(
      coldArchiveCandidates(items, scope, "archived_14d", NOW).map((s) => s.id),
      ["hidden-old", "arch-old"],
    );
  });

  test("inactive_30d selects unpinned non-running sessions older than 30 days", () => {
    assert.deepEqual(
      coldArchiveCandidates(items, scope, "inactive_30d", NOW).map((s) => s.id),
      ["active-35d"],
    );
  });
});

describe("pruneRemovedIds", () => {
  test("strips cold-archived agent ids from all organization lists", () => {
    const org = organizationSchema.parse({
      archived: ["a", "b"],
      pinnedSessions: ["b", "c"],
      pinnedOrder: ["b", "c"],
      projectSessionOrder: ["a", "d"],
      hiddenSessionOrder: ["a"],
    });
    const patch = pruneRemovedIds(org, ["a", "b"]);
    assert.deepEqual(patch.archived, []);
    assert.deepEqual(patch.pinnedSessions, ["c"]);
    assert.deepEqual(patch.pinnedOrder, ["c"]);
    assert.deepEqual(patch.projectSessionOrder, ["d"]);
    assert.deepEqual(patch.hiddenSessionOrder, []);
  });
});
