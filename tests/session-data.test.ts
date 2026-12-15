import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { dataSignature, decodeCache, encodeCache, resolveSessions, type SessionData } from "../client/model/session-data.ts";
import { EMPTY_RULES } from "../client/model/rules.ts";

const data = (over: Partial<SessionData> = {}): SessionData => ({
  agents: [
    { id: "a", title: "甲", labels: { codexGroup: "P", codexLastActive: "1700", other: "x" }, status: "idle", archivedAt: null, updatedAt: "t1", workspaceId: "w1", cwd: "/p", provider: "codex", persistence: { sessionId: "s1" } },
    { id: "b", title: "乙", labels: {}, status: "closed", archivedAt: "t0", updatedAt: "t2", workspaceId: "w1", cwd: "/p/sub", provider: "claude" },
  ],
  workspaces: [["w1", { projectName: "P", projectRoot: "/p", directory: "/p", name: "P" }]],
  known: [{ name: "P", roots: ["/p"] }],
  scratch: "/s",
  ...over,
});

describe("cache", () => {
  test("round-trips what the sidebar needs", () => {
    const back = decodeCache(encodeCache("h1", data()), "h1");
    assert.ok(back);
    assert.equal(back.agents.length, 2);
    assert.equal(back.agents[0].persistence?.sessionId, "s1");
    assert.equal(back.scratch, "/s");
    assert.deepEqual(resolveSessions(back, EMPTY_RULES).map((s) => [s.id, s.group]), [["a", "P"], ["b", "P"]]);
  });
  test("keeps only the labels it uses, so the saved copy stays small", () => {
    const back = decodeCache(encodeCache("h1", data()), "h1");
    assert.deepEqual(Object.keys(back?.agents[0].labels ?? {}).sort(), ["codexGroup", "codexLastActive"]);
  });
  test("a copy from another host, an old format or garbage is ignored", () => {
    const text = encodeCache("h1", data());
    assert.equal(decodeCache(text, "h2"), null);
    assert.equal(decodeCache(text.replace('"v":1', '"v":0'), "h1"), null);
    assert.equal(decodeCache("{oops", "h1"), null);
    assert.equal(decodeCache("", "h1"), null);
    assert.equal(decodeCache(JSON.stringify({ v: 1, host: "h1", agents: 5 }), "h1"), null);
  });
});

describe("dataSignature", () => {
  test("is stable for equal data and changes when something on screen changes", () => {
    assert.equal(dataSignature(data()), dataSignature(data()));
    const renamed = data();
    renamed.agents[0] = { ...renamed.agents[0], title: "新" };
    assert.notEqual(dataSignature(data()), dataSignature(renamed));
    const moved = data({ scratch: "/other" });
    assert.notEqual(dataSignature(data()), dataSignature(moved));
    const fewer = data();
    fewer.agents = fewer.agents.slice(0, 1);
    assert.notEqual(dataSignature(data()), dataSignature(fewer));
  });
});

import { knownTitles, updateChangesList } from "../client/model/session-data.ts";

describe("updateChangesList", () => {
  const known = knownTitles(data());
  test("a new title or an unknown session changes the list", () => {
    assert.equal(updateChangesList(known, { kind: "upsert", agent: { id: "a", title: "改名了" } }), true);
    assert.equal(updateChangesList(known, { kind: "upsert", agent: { id: "zzz", title: "新" } }), true);
  });
  test("a status-only update with the same title does not", () => {
    assert.equal(updateChangesList(known, { kind: "upsert", agent: { id: "a", title: "甲" } }), false);
  });
  test("removals and unknown kinds are ignored; a missing title counts as empty", () => {
    assert.equal(updateChangesList(known, { kind: "remove", agentId: "a" }), false);
    assert.equal(updateChangesList(known, { kind: "other" }), false);
    assert.equal(updateChangesList(new Map([["a", ""]]), { kind: "upsert", agent: { id: "a", title: null } }), false);
  });
});
