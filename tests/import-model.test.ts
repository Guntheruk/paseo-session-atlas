import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DEFAULT_FILTER, formatWhen, groupThreads, importable, pruneSelection, summarize, summaryText, toggle, toggleAll, visibleThreads } from "../client/model/import-model.ts";
import type { CodexThread } from "../shared/codex-import.ts";

const t = (id: string, over: Partial<CodexThread> = {}): CodexThread => ({ id, name: `会话 ${id}`, cwd: "/p", mappedCwd: "/p", project: "P", group: "P", projectAdded: 0, recencyMs: 1, branch: "", archived: false, kind: "user", cwdExists: true, agentId: null, ...over });

describe("visibleThreads", () => {
  const all = [t("a"), t("b", { archived: true }), t("c", { agentId: "x" }), t("d", { kind: "subagent" }), t("e", { kind: "guardian_review" }), t("f", { kind: "automation" })];
  test("by default shows only new, unarchived conversations of the user's own kinds", () => {
    assert.deepEqual(visibleThreads(all, DEFAULT_FILTER).map((x) => x.id), ["a", "f"]);
  });
  test("archived and already-imported ones come back on request, sub-agents never do", () => {
    const ids = visibleThreads(all, { query: "", includeArchived: true, onlyNew: false }).map((x) => x.id);
    assert.deepEqual(ids, ["a", "b", "c", "f"]);
  });
  test("the query matches name, project and directory, ignoring case", () => {
    const some = [t("a", { name: "Kubernetes 笔记" }), t("b", { project: "KubeCon" }), t("c", { cwd: "/x/kube-dir" }), t("d")];
    assert.deepEqual(visibleThreads(some, { ...DEFAULT_FILTER, query: " KUBE " }).map((x) => x.id), ["a", "b", "c"]);
  });
});

describe("groupThreads", () => {
  test("groups by project, newest project first, newest thread first inside", () => {
    const groups = groupThreads([t("a", { project: "A", recencyMs: 5 }), t("b", { project: "B", recencyMs: 9 }), t("c", { project: "A", recencyMs: 7 })]);
    assert.deepEqual(groups.map((g) => g.project), ["B", "A"]);
    assert.deepEqual(groups[1]?.threads.map((x) => x.id), ["c", "a"]);
  });
  test("no threads, no groups", () => assert.deepEqual(groupThreads([]), []));
});

describe("selection", () => {
  test("a thread is importable only when new and its directory exists", () => {
    assert.equal(importable(t("a")), true);
    assert.equal(importable(t("a", { agentId: "x" })), false);
    assert.equal(importable(t("a", { cwdExists: false })), false);
  });
  test("toggle adds and removes without changing the original", () => {
    const base = new Set(["a"]);
    assert.deepEqual([...toggle(base, "b")], ["a", "b"]);
    assert.deepEqual([...toggle(base, "a")], []);
    assert.deepEqual([...base], ["a"]);
  });
  test("select all skips what cannot be imported, and a second press clears them", () => {
    const list = [t("a"), t("b", { agentId: "x" }), t("c", { cwdExists: false }), t("d")];
    const first = toggleAll(new Set(), list);
    assert.deepEqual([...first], ["a", "d"]);
    assert.deepEqual([...toggleAll(first, list)], []);
    assert.deepEqual([...toggleAll(new Set(["a"]), list)].sort(), ["a", "d"]);
  });
  test("pruning drops ids that are gone or no longer importable", () => {
    assert.deepEqual([...pruneSelection(new Set(["a", "b", "z"]), [t("a"), t("b", { agentId: "x" })])], ["a"]);
  });
});

describe("results", () => {
  const results = [{ id: "a", ok: true, renamed: true }, { id: "b", ok: true, renamed: false }, { id: "c", ok: false, error: "boom" }];
  test("counts imported, failed and unrenamed", () => {
    const s = summarize(results);
    assert.equal(s.done, 2);
    assert.equal(s.unnamed, 1);
    assert.equal(s.failed.length, 1);
  });
  test("the text names failures and says when a title could not be set", () => {
    const text = summaryText(results, (id) => `N${id}`);
    assert.match(text, /已导入 2 条/);
    assert.match(text, /1 条没能改成/);
    assert.match(text, /Nc（boom）/);
  });
  test("long failure lists are cut", () => {
    const many = ["a", "b", "c", "d", "e"].map((id) => ({ id, ok: false, error: "x" }));
    assert.match(summaryText(many, (id) => id), /…$/);
  });
});

describe("formatWhen", () => {
  const now = new Date(2026, 11, 16).getTime();
  test("this year shows month and day, other years add the year, none is empty", () => {
    assert.equal(formatWhen(new Date(2026, 2, 5).getTime(), now), "03-05");
    assert.equal(formatWhen(new Date(2025, 10, 30).getTime(), now), "2025-11-30");
    assert.equal(formatWhen(0, now), "");
  });
});

import { defaultRepairSelection, repairRequests, repairSummary } from "../client/model/import-model.ts";

describe("repair", () => {
  const rows = [
    { threadId: "a", name: "A", labels: true, title: true },
    { threadId: "b", name: "B", labels: false, title: true },
    { threadId: "c", name: "C", labels: true, title: false },
  ];
  test("only rows missing labels are ticked by default", () => {
    assert.deepEqual([...defaultRepairSelection(rows)], ["a", "c"]);
  });
  test("titles are left alone unless asked for", () => {
    const all = new Set(["a", "b", "c"]);
    assert.deepEqual(repairRequests(rows, all, false), [{ threadId: "a", fixLabels: true, fixTitle: false }, { threadId: "c", fixLabels: true, fixTitle: false }]);
  });
  test("asking for titles adds them, including rows that need nothing else", () => {
    const all = new Set(["a", "b", "c"]);
    assert.deepEqual(repairRequests(rows, all, true), [
      { threadId: "a", fixLabels: true, fixTitle: true },
      { threadId: "b", fixLabels: false, fixTitle: true },
      { threadId: "c", fixLabels: true, fixTitle: false },
    ]);
  });
  test("unticked rows are never touched", () => {
    assert.deepEqual(repairRequests(rows, new Set(["c"]), true), [{ threadId: "c", fixLabels: true, fixTitle: false }]);
  });
  test("the summary counts successes and names the first failures", () => {
    const text = repairSummary([{ threadId: "a", ok: true }, { threadId: "b", ok: false, error: "boom" }], (id) => `N${id}`);
    assert.match(text, /已修复 1 条/);
    assert.match(text, /Nb（boom）/);
  });
});

import { batchNames, batchTitle, remaining, undoSummary } from "../client/model/import-model.ts";

describe("log display", () => {
  const at = new Date(2026, 11, 16, 9, 5).getTime();
  const b = (names: string[], undone = false) => ({ id: "x", at, items: names.map((name) => ({ name, undone })) });
  test("the title has the date, the time and the count", () => {
    assert.equal(batchTitle(b(["a", "b"]), new Date(2026, 11, 20).getTime()), "12-16 09:05 · 导入 2 条");
  });
  test("names are cut after three", () => {
    assert.equal(batchNames(b(["a", "b"])), "a、b");
    assert.equal(batchNames(b(["a", "b", "c", "d", "e"])), "a、b、c 等 5 条");
  });
  test("remaining counts what is not undone yet", () => {
    assert.equal(remaining({ id: "x", at, items: [{ name: "a", undone: true }, { name: "b", undone: false }] }), 1);
    assert.equal(remaining(b(["a"], true)), 0);
  });
  test("the summary warns about threads Codex still shows as archived", () => {
    const text = undoSummary([{ threadId: "a", ok: true, codexRestored: true }, { threadId: "b", ok: true, codexRestored: false }, { threadId: "c", ok: false, error: "x" }], (id) => `N${id}`);
    assert.match(text, /已在 Paseo 归档 2 条/);
    assert.match(text, /手动恢复：Nb/);
    assert.match(text, /Nc（x）/);
  });
  test("a clean undo says only what was archived, and an overall error wins", () => {
    assert.equal(undoSummary([{ threadId: "a", ok: true }], (id) => id), "已在 Paseo 归档 1 条");
    assert.equal(undoSummary([], (id) => id, "找不到记录"), "找不到记录");
  });
});

import { missingCount, missingDirs } from "../client/model/import-model.ts";

describe("missing directories", () => {
  const list = [
    t("a", { cwd: "/gone/x", cwdExists: false }),
    t("b", { cwd: "/gone/x", cwdExists: false }),
    t("c", { cwd: "/gone/y", cwdExists: false }),
    t("d", { cwd: "/here", cwdExists: true }),
    t("e", { cwd: "/gone/z", cwdExists: false, agentId: "x" }),
    t("f", { cwd: "/gone/w", cwdExists: false, kind: "subagent" }),
  ];
  test("counts only user sessions that are not imported and have no directory", () => {
    assert.equal(missingCount(list), 3);
  });
  test("lists each directory once, the one with most sessions first", () => {
    assert.deepEqual(missingDirs(list), [{ path: "/gone/x", count: 2 }, { path: "/gone/y", count: 1 }]);
  });
  test("is cut at the limit", () => {
    const many = ["a", "b", "c", "d"].map((x) => t(x, { cwd: `/gone/${x}`, cwdExists: false }));
    assert.equal(missingDirs(many, 2).length, 2);
  });
  test("nothing missing gives nothing", () => {
    assert.deepEqual(missingDirs([t("a")]), []);
    assert.equal(missingCount([]), 0);
  });
});
