import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { haystack, matches, parseQuery, searchSessions, squash } from "../client/model/search.ts";
import type { Session } from "../client/model/model.ts";

const s = (id: string, over: Partial<Session> = {}): Session => ({
  id,
  title: `会话 ${id}`,
  group: "P",
  lastActivityAt: 1,
  paseoArchived: false,
  workspaceId: null,
  workspace: "",
  sessionId: "",
  status: "",
  managed: false,
  provider: "prov",
  added: 0,
  cwd: "",
  ...over,
});

describe("parseQuery / squash", () => {
  test("splits on any whitespace and drops empties", () => {
    assert.deepEqual(parseQuery("  a   b\tc "), ["a", "b", "c"]);
    assert.deepEqual(parseQuery("   "), []);
  });
  test("separators and case are ignored", () => {
    assert.equal(squash("PT-002_x.y /z"), "pt002xyz");
  });
});

describe("matches", () => {
  test("finds by title, project, workspace, directory, provider and both ids", () => {
    const x = s("ag1", { title: "升级评估", group: "Alpha-Docs", workspace: "ws-env", cwd: "/Users/alice/Docs", provider: "claude", sessionId: "01a26fe5-b34a" });
    for (const q of ["升级", "Alpha", "ws-env", "docs", "claude", "ag1", "01a26fe5"]) assert.ok(matches(x, parseQuery(q)), q);
    assert.ok(!matches(x, parseQuery("不存在")));
  });
  test("every word must match, in any order", () => {
    const x = s("a", { title: "AgentsView 升级", group: "Alpha-Docs" });
    assert.ok(matches(x, parseQuery("升级 Alpha")));
    assert.ok(matches(x, parseQuery("Alpha agentsview")));
    assert.ok(!matches(x, parseQuery("升级 kubecon")));
  });
  test("a word matches with separators ignored, in either direction", () => {
    assert.ok(matches(s("a", { group: "PT-002" }), parseQuery("pt002")));
    assert.ok(matches(s("a", { group: "pt002" }), parseQuery("PT-002")));
    assert.ok(matches(s("a", { group: "notes-repo" }), parseQuery("notes repo")));
  });
  test("a query of only separators matches nothing by squashing, but an empty list matches all", () => {
    assert.ok(!matches(s("a"), ["---"]));
    assert.ok(matches(s("a"), []));
  });
  test("an empty session id or directory does not match by accident", () => {
    assert.ok(!matches(s("a", { sessionId: "", cwd: "" }), ["undefined"]));
    assert.ok(!haystack(s("a")).includes("undefined"));
  });
});

describe("searchSessions", () => {
  const list = [
    s("1", { title: "A 调研", group: "X", lastActivityAt: 5 }),
    s("2", { title: "B 调研", group: "Y", lastActivityAt: 9 }),
    s("3", { title: "C 调研", group: "X", lastActivityAt: 7, paseoArchived: true }),
    s("4", { title: "无关", group: "Z" }),
  ];
  test("groups the matches by project, newest project first, newest session first", () => {
    const r = searchSessions(list, "调研");
    assert.equal(r.total, 3);
    assert.deepEqual(r.groups.map((g) => g.title), ["Y", "X"]);
    assert.deepEqual(r.groups[1]?.items.map((x) => x.id), ["3", "1"]);
  });
  test("archived sessions are found too", () => {
    assert.ok(searchSessions(list, "C 调研").groups.some((g) => g.items.some((x) => x.id === "3" && x.paseoArchived)));
  });
  test("searching by a project name returns the whole project", () => {
    assert.deepEqual(searchSessions(list, "x").groups[0]?.items.map((i) => i.id).sort(), ["1", "3"]);
  });
  test("an empty or blank query returns nothing, and no match returns nothing", () => {
    assert.deepEqual(searchSessions(list, "  "), { groups: [], total: 0 });
    assert.deepEqual(searchSessions(list, "zzzz"), { groups: [], total: 0 });
  });
  test("each group carries a stable key and is never pinned", () => {
    const g = searchSessions(list, "调研").groups[0];
    assert.equal(g?.key, "search:Y");
    assert.equal(g?.pinned, false);
  });
});

import { listing, RECENT_LIMIT } from "../client/model/search.ts";

describe("listing", () => {
  const many = Array.from({ length: 60 }, (_, i) => s(`m${i}`, { title: `调研 ${i}`, group: `G${i % 3}`, lastActivityAt: i }));
  test("a query lists the matches and says it is a search", () => {
    const l = listing(many, "调研 5");
    assert.equal(l.heading, "搜索结果");
    assert.ok(l.total >= 1);
    assert.ok(l.flat.every((x) => x.title.includes("5") || x.id.includes("5")));
  });
  test("the flat list follows the order of the groups as shown", () => {
    const l = listing(many, "调研");
    assert.deepEqual(l.flat.map((x) => x.id), l.groups.flatMap((g) => g.items.map((x) => x.id)));
  });
  test("a long result is cut at the limit and says so", () => {
    const l = listing(many, "调研", 20);
    assert.equal(l.flat.length, 20);
    assert.equal(l.total, 60);
    assert.equal(l.truncated, true);
    assert.equal(l.groups.reduce((n, g) => n + g.items.length, 0), 20);
  });
  test("a short result is not marked as cut", () => {
    assert.equal(listing(many, "调研 1", 50).truncated, false);
  });
  test("an empty box lists the most recently active sessions, newest first", () => {
    const l = listing(many, "  ");
    assert.equal(l.heading, "最近活跃");
    assert.equal(l.flat.length, RECENT_LIMIT);
    assert.equal(l.flat[0]?.id, "m59");
    assert.equal(l.truncated, false);
  });
  test("no sessions and no match both give an empty listing", () => {
    assert.deepEqual(listing([], "").flat, []);
    assert.equal(listing(many, "不存在").total, 0);
  });
});
