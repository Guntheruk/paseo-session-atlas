import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildLayout, EMPTY_STATE, GROUP_LIMIT, type LayoutState, type Session } from "../client/model/model.ts";
import { locate, revealPlan, type Folding } from "../client/model/reveal.ts";

const s = (id: string, group: string, at: number): Session => ({
  id, title: id, group, lastActivityAt: at, paseoArchived: false, workspaceId: null, workspace: "", sessionId: "", status: "", managed: false, provider: "codex", added: 0, cwd: "",
});

const many = Array.from({ length: 9 }, (_, i) => s(`a${i}`, "A", 100 - i));
const sessions = [...many, s("b0", "B", 50), s("c0", "C", 40)];
const open: Folding = { zonesCollapsed: [], collapsed: [], expanded: [] };
const lay = (state: Partial<LayoutState> = {}) => buildLayout(sessions, { ...EMPTY_STATE, ...state });

describe("locate", () => {
  test("finds a session in its project, with its place in that project", () => {
    assert.deepEqual(locate("a7", lay()), { zone: "projects", key: "A", index: 7 });
  });
  test("a pinned session is in the pinned zone and has no group key", () => {
    assert.deepEqual(locate("b0", lay({ pinnedSessions: ["b0"] })), { zone: "pinned", key: null, index: 0 });
  });
  test("a hidden session, or one in a hidden project, is among the hidden ones with the hidden key", () => {
    assert.deepEqual(locate("c0", lay({ archived: ["c0"] })), { zone: "hidden", key: "hidden:C", index: 0 });
    assert.equal(locate("b0", lay({ hiddenProjects: ["B"] }))?.key, "hidden:B");
  });
  test("an unknown session is nowhere", () => {
    assert.equal(locate("zzz", lay()), null);
  });
});

describe("revealPlan", () => {
  test("a row that is already on screen changes nothing", () => {
    const plan = revealPlan("a0", lay(), open);
    assert.deepEqual([plan.found, plan.changed], [true, false]);
    assert.equal(plan.next, open);
  });
  test("a row past the visible few opens the rest of its project", () => {
    const plan = revealPlan(`a${GROUP_LIMIT}`, lay(), open);
    assert.deepEqual(plan.next.expanded, ["A"]);
    assert.equal(plan.changed, true);
  });
  test("a row inside the visible few does not expand the project", () => {
    assert.deepEqual(revealPlan(`a${GROUP_LIMIT - 1}`, lay(), open).next.expanded, []);
  });
  test("a collapsed project and a collapsed zone are opened", () => {
    const plan = revealPlan("a0", lay(), { zonesCollapsed: ["projects", "pinned"], collapsed: ["A", "B"], expanded: [] });
    assert.deepEqual(plan.next, { zonesCollapsed: ["pinned"], collapsed: ["B"], expanded: [] });
  });
  test("a hidden session opens the hidden zone and its hidden group, and stays hidden", () => {
    const layout = lay({ archived: ["c0"] });
    const plan = revealPlan("c0", layout, { zonesCollapsed: ["hidden"], collapsed: ["hidden:C"], expanded: [] });
    assert.deepEqual(plan.next, { zonesCollapsed: [], collapsed: [], expanded: [] });
    assert.equal(locate("c0", layout)?.zone, "hidden");
  });
  test("a pinned session opens only the pinned zone", () => {
    const plan = revealPlan("b0", lay({ pinnedSessions: ["b0"] }), { zonesCollapsed: ["pinned", "projects"], collapsed: ["B"], expanded: [] });
    assert.deepEqual(plan.next, { zonesCollapsed: ["projects"], collapsed: ["B"], expanded: [] });
  });
  test("an expanded project is not listed twice", () => {
    const plan = revealPlan(`a${GROUP_LIMIT}`, lay(), { ...open, expanded: ["A"] });
    assert.deepEqual(plan.next.expanded, ["A"]);
    assert.equal(plan.changed, false);
  });
  test("the input is never mutated", () => {
    const state: Folding = { zonesCollapsed: ["projects"], collapsed: ["A"], expanded: [] };
    revealPlan(`a${GROUP_LIMIT}`, lay(), state);
    assert.deepEqual(state, { zonesCollapsed: ["projects"], collapsed: ["A"], expanded: [] });
  });
  test("an unknown session is reported as not found and nothing changes", () => {
    const plan = revealPlan("zzz", lay(), open);
    assert.deepEqual([plan.found, plan.changed], [false, false]);
  });
});
