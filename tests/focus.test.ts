import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildFocusLayout, inFocusLayout, isFocusSession, RECENT_GROUP } from "../client/model/focus.ts";
import { buildLayout, EMPTY_STATE, type Session } from "../client/model/model.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 19, 12, 0, 0);

function session(id: string, overrides: Partial<Session> = {}): Session {
  return {
    id,
    title: `Session ${id}`,
    group: "Alpha",
    lastActivityAt: NOW - DAY,
    paseoArchived: false,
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

describe("isFocusSession", () => {
  test("keeps active (non-Paseo-archived) sessions regardless of age", () => {
    const oldActive = session("old-active", { paseoArchived: false, lastActivityAt: NOW - 60 * DAY });
    assert.equal(isFocusSession(oldActive, NOW, 7), true);
  });

  test("keeps Paseo-archived sessions within the rolling window and folds older ones", () => {
    const recentArchived = session("recent-arch", { paseoArchived: true, lastActivityAt: NOW - 3 * DAY });
    const oldArchived = session("old-arch", { paseoArchived: true, lastActivityAt: NOW - 10 * DAY });
    assert.equal(isFocusSession(recentArchived, NOW, 7), true);
    assert.equal(isFocusSession(oldArchived, NOW, 7), false);
  });

  test("always keeps the currently open activeId session", () => {
    const oldOpen = session("open-old", { paseoArchived: true, lastActivityAt: NOW - 90 * DAY });
    assert.equal(isFocusSession(oldOpen, NOW, 7, "open-old"), true);
  });
});

describe("buildFocusLayout", () => {
  test("preserves pinned, builds cross-project recent list, and folds older archived sessions", () => {
    const items = [
      session("pin-old", { group: "Alpha", paseoArchived: true, lastActivityAt: NOW - 40 * DAY }),
      session("hot-1", { group: "Alpha", paseoArchived: false, lastActivityAt: NOW - 1 * DAY }),
      session("hot-2", { group: "Beta", paseoArchived: true, lastActivityAt: NOW - 2 * DAY }),
      session("cold-1", { group: "Alpha", paseoArchived: true, lastActivityAt: NOW - 20 * DAY }),
      session("cold-2", { group: "Gamma", paseoArchived: true, lastActivityAt: NOW - 30 * DAY }),
      session("hidden-1", { group: "Beta", paseoArchived: false, lastActivityAt: NOW }),
    ];
    const layout = buildLayout(items, {
      ...EMPTY_STATE,
      pinnedSessions: ["pin-old"],
      archived: ["hidden-1"],
    });

    const focus = buildFocusLayout(layout, { now: NOW, windowDays: 7, recentLimit: 10 });
    assert.deepEqual(
      focus.pinned?.items.map((s) => s.id),
      ["pin-old"],
    );
    assert.equal(focus.recent?.key, RECENT_GROUP);
    assert.deepEqual(
      focus.recent?.items.map((s) => s.id),
      ["hot-1", "hot-2"],
    );
    assert.deepEqual(
      focus.groups.map((g) => ({ title: g.title, ids: g.items.map((s) => s.id), older: g.olderCount })),
      [
        { title: "Beta", ids: ["hot-2"], older: 0 },
        { title: "Alpha", ids: ["hot-1"], older: 1 },
      ],
    );
    assert.equal(focus.olderTotal, 2);
    assert.equal(inFocusLayout(focus, "pin-old"), true);
    assert.equal(inFocusLayout(focus, "hot-1"), true);
    assert.equal(inFocusLayout(focus, "cold-1"), false);
  });

  test("respects recentLimit and keeps pinned projects even when all their sessions are older", () => {
    const items = [
      session("s1", { group: "A", lastActivityAt: NOW - 1000 }),
      session("s2", { group: "A", lastActivityAt: NOW - 2000 }),
      session("s3", { group: "A", lastActivityAt: NOW - 3000 }),
      session("old-pin-proj", { group: "PinnedProj", paseoArchived: true, lastActivityAt: NOW - 30 * DAY }),
    ];
    const layout = buildLayout(items, {
      ...EMPTY_STATE,
      pinnedProjects: ["PinnedProj"],
    });

    const focus = buildFocusLayout(layout, { now: NOW, windowDays: 7, recentLimit: 2 });
    assert.deepEqual(
      focus.recent?.items.map((s) => s.id),
      ["s1", "s2"],
    );
    const pinnedProj = focus.groups.find((g) => g.title === "PinnedProj");
    assert.ok(pinnedProj);
    assert.equal(pinnedProj.items.length, 0);
    assert.equal(pinnedProj.olderCount, 1);
  });
});
