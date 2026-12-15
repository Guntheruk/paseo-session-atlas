import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { addBatch, EMPTY_LOG, LogStore, markUndone, parseLog, type LogFile } from "../server/import-log.ts";
import { newBatch, undoBatch, type UndoDeps } from "../server/codex-import.ts";
import type { CodexThread, LogBatch } from "../shared/codex-import.ts";

const item = (id: string, over: Record<string, unknown> = {}) => ({ threadId: id, agentId: `ag-${id}`, name: `N${id}`, codexArchived: false, undone: false, ...over });
const batch = (id: string, ids: string[] = ["a"]): LogBatch => ({ id, at: 1, items: ids.map((i) => item(i)) });

describe("parseLog", () => {
  test("a missing, damaged or unknown file is an empty log", () => {
    for (const raw of [null, "", "{", "[]", '{"version":2,"batches":[]}', '{"version":1,"batches":[{"id":1}]}']) assert.deepEqual(parseLog(raw), EMPTY_LOG);
  });
  test("a stored log reads back", () => {
    const log: LogFile = { version: 1, batches: [batch("x")] };
    assert.deepEqual(parseLog(JSON.stringify(log)), log);
  });
});

describe("addBatch / markUndone", () => {
  test("newest first, the same id replaces, and only the latest 50 are kept", () => {
    let log: LogFile = EMPTY_LOG;
    for (let i = 0; i < 55; i++) log = addBatch(log, batch(`b${i}`));
    assert.equal(log.batches.length, 50);
    assert.equal(log.batches[0]?.id, "b54");
    assert.equal(addBatch(log, batch("b54", ["z"])).batches.length, 50);
    assert.deepEqual(addBatch(log, batch("b54", ["z"])).batches[0]?.items.map((i) => i.threadId), ["z"]);
  });
  test("marks only the named threads of the named batch", () => {
    const log = addBatch(addBatch(EMPTY_LOG, batch("one", ["a", "b"])), batch("two", ["a"]));
    const next = markUndone(log, "one", ["a"]);
    assert.deepEqual(next.batches.find((b) => b.id === "one")?.items.map((i) => i.undone), [true, false]);
    assert.equal(next.batches.find((b) => b.id === "two")?.items[0]?.undone, false);
  });
});

describe("LogStore", () => {
  const memory = () => {
    const files = new Map<string, string>();
    return { files, fs: { read: (p: string) => files.get(p) ?? null, write: (p: string, d: string) => void files.set(p, d) } };
  };
  test("updates are written and read back", async () => {
    const { fs, files } = memory();
    const store = new LogStore("/log.json", fs);
    await store.update((l) => addBatch(l, batch("a")));
    assert.equal(store.read().batches[0]?.id, "a");
    assert.ok(files.get("/log.json")?.includes('"version":1'));
  });
  test("simultaneous updates all land, none overwrites another", async () => {
    const { fs } = memory();
    const store = new LogStore("/log.json", fs);
    await Promise.all(["a", "b", "c", "d"].map((id) => store.update((l) => addBatch(l, batch(id)))));
    assert.deepEqual(store.read().batches.map((b) => b.id).sort(), ["a", "b", "c", "d"]);
  });
  test("a failed write rejects that update but does not block the next", async () => {
    let fail = true;
    const store = new LogStore("/l", { read: () => null, write: () => { if (fail) throw new Error("disk"); } });
    await assert.rejects(store.update((l) => l), /disk/);
    fail = false;
    await store.update((l) => l);
  });
});

const thread = (id: string, over: Partial<CodexThread> = {}): CodexThread => ({ id, name: `N${id}`, cwd: "/p", mappedCwd: "/p", project: "P", group: "P", projectAdded: 0, recencyMs: 1, branch: "", archived: false, kind: "user", cwdExists: true, agentId: null, ...over });

describe("newBatch", () => {
  test("logs the successes with the agent id, the title and Codex's archived state", () => {
    const b = newBatch([{ id: "a", ok: true, agentId: "ag" }, { id: "b", ok: false, error: "x" }, { id: "c", ok: true }], [thread("a", { archived: true }), thread("b"), thread("c")], "id1", 9);
    assert.deepEqual(b, { id: "id1", at: 9, items: [{ threadId: "a", agentId: "ag", name: "Na", codexArchived: true, undone: false }] });
  });
  test("nothing to undo means no batch", () => {
    assert.equal(newBatch([{ id: "a", ok: false }], [thread("a")], "i", 1), null);
  });
});

describe("undoBatch", () => {
  const base = (over: Partial<UndoDeps> = {}): UndoDeps & { archived: string[]; restored: string[][] } => {
    const archived: string[] = [];
    const restored: string[][] = [];
    return {
      archived,
      restored,
      paseo: "paseo",
      run: async (_c, args) => { archived.push(args[1] ?? ""); return { ok: true, stdout: "" }; },
      threads: async () => ({ threads: [thread("a"), thread("b")] }),
      restore: async (ids) => { restored.push(ids); return ids.map((threadId) => ({ threadId, ok: true })); },
      sleep: async () => {},
      ...over,
    };
  };
  test("archives each agent and, when Codex was not touched, leaves Codex alone", async () => {
    const deps = base();
    const r = await undoBatch(batch("x", ["a", "b"]), deps);
    assert.deepEqual(deps.archived, ["ag-a", "ag-b"]);
    assert.deepEqual(deps.restored, []);
    assert.deepEqual(r.map((x) => [x.threadId, x.ok, x.codexRestored]), [["a", true, true], ["b", true, true]]);
  });
  test("restores a thread that Paseo's archive carried into Codex, then confirms it", async () => {
    let restoredYet = false;
    const deps = base({
      threads: async () => ({ threads: [thread("a", { archived: !restoredYet })] }),
      restore: async (ids) => { restoredYet = true; return ids.map((threadId) => ({ threadId, ok: true })); },
    });
    const r = await undoBatch(batch("x", ["a"]), deps);
    assert.equal(r[0]?.codexRestored, true);
  });
  test("keeps trying when the Codex archive lands late", async () => {
    let reads = 0;
    let restores = 0;
    let archivedInCodex = false;
    const deps = base({
      threads: async () => {
        reads++;
        if (reads === 2) archivedInCodex = true;
        return { threads: [thread("a", { archived: archivedInCodex })] };
      },
      restore: async (ids) => { restores++; archivedInCodex = false; return ids.map((threadId) => ({ threadId, ok: true })); },
    });
    const r = await undoBatch(batch("x", ["a"]), deps);
    assert.equal(r[0]?.codexRestored, true);
    assert.equal(restores, 1);
  });
  test("a thread the user had archived in Codex is never unarchived", async () => {
    const deps = base({ threads: async () => ({ threads: [thread("a", { archived: true })] }) });
    const b: LogBatch = { id: "x", at: 1, items: [item("a", { codexArchived: true })] };
    const r = await undoBatch(b, deps);
    assert.deepEqual(deps.restored, []);
    assert.deepEqual(r[0], { threadId: "a", ok: true });
  });
  test("a thread that stays archived in Codex is reported as not restored", async () => {
    const deps = base({ threads: async () => ({ threads: [thread("a", { archived: true })] }) });
    const r = await undoBatch(batch("x", ["a"]), deps);
    assert.equal(r[0]?.ok, true);
    assert.equal(r[0]?.codexRestored, false);
  });
  test("when Codex cannot be read afterwards the restore is not claimed", async () => {
    const deps = base({ threads: async () => ({ threads: [], error: "locked" }) });
    const r = await undoBatch(batch("x", ["a"]), deps);
    assert.equal(r[0]?.codexRestored, false);
  });
  test("a failed archive is reported, skips the Codex step for it, and does not stop the others", async () => {
    const deps = base({ run: async (_c, args) => (args[1] === "ag-a" ? { ok: false, stdout: "", error: "no" } : { ok: true, stdout: "" }) });
    const r = await undoBatch(batch("x", ["a", "b"]), deps);
    assert.deepEqual(r.find((x) => x.threadId === "a"), { threadId: "a", ok: false, error: "no" });
    assert.equal(r.find((x) => x.threadId === "b")?.ok, true);
    assert.ok(!deps.restored.flat().includes("a"));
  });
  test("items already undone are skipped", async () => {
    const deps = base();
    const b: LogBatch = { id: "x", at: 1, items: [item("a", { undone: true }), item("b")] };
    await undoBatch(b, deps);
    assert.deepEqual(deps.archived, ["ag-b"]);
  });
});
