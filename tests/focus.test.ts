import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildFocusLayout, inFocusLayout, isBucketCollapsed, parseFocusBuckets } from "../client/model/focus.ts";
import { buildLayout, EMPTY_STATE, type Session } from "../client/model/model.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);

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

describe("buildFocusLayout (Scheme B mutually exclusive time buckets)", () => {
  const items = [
    session("pin-1d", { group: "Alpha", lastActivityAt: NOW - 1 * DAY }),
    session("pin-40d", { group: "Alpha", lastActivityAt: NOW - 40 * DAY }),
    session("s-2d", { group: "Beta", lastActivityAt: NOW - 2 * DAY }),
    session("s-5d", { group: "Alpha", lastActivityAt: NOW - 5 * DAY }),
    session("s-10d", { group: "Gamma", lastActivityAt: NOW - 10 * DAY }),
    session("s-20d", { group: "Gamma", lastActivityAt: NOW - 20 * DAY }),
    session("s-45d", { group: "Gamma", lastActivityAt: NOW - 45 * DAY }),
    session("hidden-1d", { group: "Beta", lastActivityAt: NOW - 1 * DAY }),
  ];

  const layout = buildLayout(items, {
    ...EMPTY_STATE,
    pinnedSessions: ["pin-1d", "pin-40d"],
    archived: ["hidden-1d"],
  });

  test("places non-pinned non-hidden sessions into strictly mutually exclusive 3d/7d/14d/30d buckets and counts >30d", () => {
    const focus = buildFocusLayout(layout, { now: NOW, includePinned: false });
    const byKey = new Map(focus.buckets.map((b) => [b.key, b.group.items.map((s) => s.id)]));
    assert.deepEqual(byKey.get("3d"), ["s-2d"]);
    assert.deepEqual(byKey.get("7d"), ["s-5d"]);
    assert.deepEqual(byKey.get("14d"), ["s-10d"]);
    assert.deepEqual(byKey.get("30d"), ["s-20d"]);
    assert.equal(focus.olderTotal, 1);
    assert.equal(inFocusLayout(focus, "pin-1d"), true);
    assert.equal(inFocusLayout(focus, "s-20d"), true);
    assert.equal(inFocusLayout(focus, "s-45d"), false);
    assert.equal(inFocusLayout(focus, "hidden-1d"), false);
  });

  test("includePinned=true includes pinned sessions in their matching time buckets without counting >30d pinned in olderTotal", () => {
    const focus = buildFocusLayout(layout, { now: NOW, includePinned: true });
    const byKey = new Map(focus.buckets.map((b) => [b.key, b.group.items.map((s) => s.id)]));
    assert.deepEqual(byKey.get("3d"), ["pin-1d", "s-2d"]);
    assert.deepEqual(byKey.get("7d"), ["s-5d"]);
    assert.equal(focus.olderTotal, 1);
  });

  test("isBucketCollapsed defaults to 3d/7d expanded and 14d/30d collapsed, and flips on toggle", () => {
    const focus = buildFocusLayout(layout, { now: NOW });
    const b3 = focus.buckets.find((b) => b.key === "3d")!;
    const b14 = focus.buckets.find((b) => b.key === "14d")!;
    assert.equal(isBucketCollapsed(b3, []), false);
    assert.equal(isBucketCollapsed(b3, ["3d"]), true);
    assert.equal(isBucketCollapsed(b14, []), true);
    assert.equal(isBucketCollapsed(b14, ["14d"]), false);
  });

  test("parseFocusBuckets parses custom day lists and falls back cleanly on blank or invalid input", () => {
    assert.deepEqual(parseFocusBuckets("14, 1, 7, 3, 7"), [1, 3, 7, 14]);
    assert.deepEqual(parseFocusBuckets("7，30，90"), [7, 30, 90]);
    assert.deepEqual(parseFocusBuckets("   "), [3, 7, 14, 30]);
    assert.deepEqual(parseFocusBuckets("abc, 0, -5"), [3, 7, 14, 30]);

    const custom = buildFocusLayout(layout, { now: NOW, bucketDays: [7, 90] });
    assert.equal(custom.maxDays, 90);
    assert.deepEqual(
      custom.buckets.map((b) => ({ key: b.key, ids: b.group.items.map((s) => s.id) })),
      [
        { key: "7d", ids: ["s-2d", "s-5d"] },
        { key: "90d", ids: ["s-10d", "s-20d", "s-45d"] },
      ],
    );
    assert.equal(custom.olderTotal, 0);
  });
});
