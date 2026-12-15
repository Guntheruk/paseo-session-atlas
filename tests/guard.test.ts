import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, test } from "node:test";
import { codexCandidates, decide, findCodex, isCodexProvider, type FsApi } from "../server/guard-logic.ts";
import { unarchiveThreads, type ChildLike } from "../server/codex-rpc.ts";
import { guardSchema } from "../shared/guard.ts";
import { Restorer } from "../server/restorer.ts";

describe("isCodexProvider", () => {
  test("codex and codex/<model>, nothing else", () => {
    assert.equal(isCodexProvider("codex"), true);
    assert.equal(isCodexProvider("codex/gpt-6-luna"), true);
    for (const p of ["claude", "opencode/github-copilot/x", "copilot", "codexish", ""]) assert.equal(isCodexProvider(p), false, p);
  });
});

describe("decide", () => {
  const on = { enabled: true, scope: "imported" as const };
  const imported = { provider: "codex", labels: { source: "codex", codexThread: "T1" }, sessionId: "S1" };
  const native = { provider: "codex", labels: {}, sessionId: "S2" };

  test("off by default: nothing is restored whatever the agent", () => {
    assert.deepEqual(decide(imported, { enabled: false, scope: "all" }), { restore: false, reason: "guard is off" });
  });
  test("imported scope restores imported sessions, using the label's thread id", () => {
    assert.deepEqual(decide(imported, on), { restore: true, threadId: "T1" });
  });
  test("imported scope leaves a native Codex session alone, so Paseo's default still applies", () => {
    const d = decide(native, on);
    assert.equal(d.restore, false);
  });
  test("all scope also restores native sessions via the provider session id", () => {
    assert.deepEqual(decide(native, { enabled: true, scope: "all" }), { restore: true, threadId: "S2" });
    assert.equal(decide({ ...native, sessionId: null }, { enabled: true, scope: "all" }).restore, false);
  });
  test("non-Codex agents are never touched", () => {
    for (const scope of ["imported", "all"] as const) {
      assert.equal(decide({ provider: "claude", labels: { source: "codex", codexThread: "T" }, sessionId: "S" }, { enabled: true, scope }).restore, false);
    }
  });
  test("a label without a thread id does not count as imported", () => {
    assert.equal(decide({ provider: "codex", labels: { source: "codex" }, sessionId: "S" }, on).restore, false);
  });
});

describe("guard defaults and messages", () => {
  test("off by default, and a fresh install covers all Codex sessions", () => {
    assert.deepEqual(guardSchema.parse({}), { enabled: false, scope: "all", codexPath: "" });
  });
  test("an old stored value is kept as it is", () => {
    assert.equal(guardSchema.parse({ enabled: true, scope: "imported" }).scope, "imported");
  });
  test("a skipped hand-imported session tells the user how to include it", () => {
    const d = decide({ provider: "codex", labels: {}, sessionId: "S" }, { enabled: true, scope: "imported" });
    assert.equal(d.restore, false);
    if (!d.restore) assert.match(d.reason, /scope to "all Codex sessions"/);
  });
  test("with scope all, a hand-imported session (no labels) is restored via its session id", () => {
    assert.deepEqual(decide({ provider: "codex", labels: {}, sessionId: "01a26fe5" }, { enabled: true, scope: "all" }), {
      restore: true,
      threadId: "01a26fe5",
    });
  });
});

describe("finding the codex binary", () => {
  const fsOf = (tree: Record<string, string[]>, files: string[]): FsApi => ({
    exists: (p) => files.includes(p),
    list: (p) => tree[p] ?? [],
  });

  test("a configured path always wins, even if it does not exist", () => {
    assert.equal(findCodex("  /custom/codex ", "/h", fsOf({}, [])), "/custom/codex");
  });
  test("finds the vendor binary under nvm, newest node version first", () => {
    const base = "/h/.nvm/versions/node";
    const tree = {
      [base]: ["v20.1.0", "v22.17.1"],
      [`${base}/v22.17.1/lib/node_modules/@openai/codex/node_modules/@openai`]: ["codex-darwin-arm64", "other"],
      [`${base}/v22.17.1/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor`]: ["aarch64-apple-darwin"],
    };
    const want = `${base}/v22.17.1/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex`;
    assert.equal(findCodex("", "/h", fsOf(tree, [want, "/usr/local/bin/codex"])), want);
  });
  test("falls back to common locations and the bundled app, then to nothing", () => {
    assert.equal(findCodex("", "/h", fsOf({}, ["/opt/homebrew/bin/codex"])), "/opt/homebrew/bin/codex");
    const app = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";
    assert.equal(findCodex("", "/h", fsOf({}, [app])), app);
    assert.equal(findCodex("", "/h", fsOf({}, [])), null);
  });
  test("a home without nvm still produces the fixed candidates", () => {
    assert.ok(codexCandidates("/nowhere", fsOf({}, [])).includes("/usr/local/bin/codex"));
  });
});

/** A stand-in for `codex app-server` that answers JSON lines the way the real one does. */
function fakeChild(handle: (msg: { id?: number; method: string; params?: Record<string, unknown> }) => (object | string)[] | "silence" | "exit") {
  const stdout = new PassThrough();
  const events = new EventEmitter();
  const received: { id?: number; method: string; params?: Record<string, unknown> }[] = [];
  let killed = false;
  const child: ChildLike = {
    stdin: {
      write(chunk: string) {
        for (const line of chunk.split("\n").filter(Boolean)) {
          const msg = JSON.parse(line);
          received.push(msg);
          if (msg.id === undefined) continue;
          const out = handle(msg);
          if (out === "silence") continue;
          if (out === "exit") {
            stdout.end();
            events.emit("exit");
            continue;
          }
          for (const o of out) stdout.write((typeof o === "string" ? o : JSON.stringify(o)) + "\n");
        }
        return true;
      },
      end() {},
    },
    stdout,
    kill() {
      killed = true;
    },
    on(event, listener) {
      events.on(event, listener as (...a: unknown[]) => void);
    },
  };
  return { child, received, wasKilled: () => killed };
}

describe("unarchiveThreads", () => {
  const ok = (id: number) => ({ id, result: {} });

  test("initializes, announces itself, then unarchives each thread in order", async () => {
    const f = fakeChild((m) => [{ method: "noise/notification", params: {} }, "not json at all", ok(m.id!)]);
    const r = await unarchiveThreads("codex", ["A", "B"], () => f.child, 1000);
    assert.deepEqual(r, [{ threadId: "A", ok: true }, { threadId: "B", ok: true }]);
    assert.deepEqual(f.received.map((m) => m.method), ["initialize", "initialized", "thread/unarchive", "thread/unarchive"]);
    assert.deepEqual(f.received.filter((m) => m.method === "thread/unarchive").map((m) => m.params), [{ threadId: "A" }, { threadId: "B" }]);
    assert.equal(f.wasKilled(), true);
  });

  test("a thread Codex refuses is reported and the rest still run", async () => {
    const f = fakeChild((m) =>
      m.method === "thread/unarchive" && m.params?.threadId === "BAD"
        ? [{ id: m.id, error: { code: -32600, message: "thread is not archived" } }]
        : [ok(m.id!)],
    );
    const r = await unarchiveThreads("codex", ["A", "BAD", "C"], () => f.child, 1000);
    assert.deepEqual(r.map((x) => x.ok), [true, false, true]);
    assert.match(r[1].error!, /not archived/);
  });

  test("the process dying part-way is an error for the remaining threads, not a hang", async () => {
    const f = fakeChild((m) => (m.method === "thread/unarchive" ? "exit" : [ok(m.id!)]));
    const r = await unarchiveThreads("codex", ["A", "B"], () => f.child, 1000);
    assert.deepEqual(r.map((x) => x.ok), [false, false]);
  });

  test("a server that never answers times out", async () => {
    const f = fakeChild(() => "silence");
    const r = await unarchiveThreads("codex", ["A"], () => f.child, 50);
    assert.equal(r[0].ok, false);
    assert.match(r[0].error!, /timed out/);
    assert.equal(f.wasKilled(), true);
  });

  test("responses for other ids and server-initiated requests are ignored", async () => {
    const f = fakeChild((m) => [{ id: 9999, result: {} }, { id: 1, method: "server/request" }, ok(m.id!)]);
    const r = await unarchiveThreads("codex", ["A"], () => f.child, 1000);
    assert.deepEqual(r, [{ threadId: "A", ok: true }]);
  });

  test("a binary that cannot start is reported for every thread", async () => {
    const stdout = new PassThrough();
    const events = new EventEmitter();
    const child: ChildLike = {
      stdin: { write: () => true, end() {} },
      stdout,
      kill() {},
      on(e, l) {
        events.on(e, l as (...a: unknown[]) => void);
      },
    };
    const p = unarchiveThreads("nope", ["A", "B"], () => child, 1000);
    setImmediate(() => events.emit("error", new Error("spawn nope ENOENT")));
    const r = await p;
    assert.deepEqual(r.map((x) => x.ok), [false, false]);
    assert.match(r[0].error!, /ENOENT/);
  });
});

describe("Restorer", () => {
  function harness() {
    const timers: { fn: () => void; ms: number; cancelled: boolean }[] = [];
    const runs: string[][] = [];
    const restorer = new Restorer(
      async (ids) => {
        runs.push(ids);
      },
      [500, 3000, 8000],
      (fn, ms) => {
        const t = { fn, ms, cancelled: false };
        timers.push(t);
        return t;
      },
      (h) => {
        (h as { cancelled: boolean }).cancelled = true;
      },
    );
    const fire = (ms: number) => timers.filter((t) => t.ms === ms && !t.cancelled).forEach((t) => t.fn());
    return { restorer, timers, runs, fire };
  }

  test("the first id schedules three passes; each pass restores what is collected", () => {
    const h = harness();
    h.restorer.add("A");
    assert.deepEqual(h.timers.map((t) => t.ms), [500, 3000, 8000]);
    h.fire(500);
    h.fire(3000);
    h.fire(8000);
    assert.deepEqual(h.runs, [["A"], ["A"], ["A"]]);
  });
  test("ids added during a burst join the same passes without scheduling more", () => {
    const h = harness();
    h.restorer.add("A");
    h.restorer.add("B");
    h.restorer.add("A");
    assert.equal(h.timers.length, 3);
    h.fire(500);
    assert.deepEqual(h.runs[0].sort(), ["A", "B"]);
  });
  test("after the last pass a new burst starts fresh", () => {
    const h = harness();
    h.restorer.add("A");
    h.fire(500);
    h.fire(3000);
    h.fire(8000);
    h.restorer.add("B");
    assert.equal(h.timers.length, 6);
    h.fire(500);
    assert.deepEqual(h.runs[h.runs.length - 1], ["B"]);
  });
  test("a failing run does not break later passes", async () => {
    const h = harness();
    const bad = new Restorer(async () => { throw new Error("boom"); }, [1], (fn) => { fn(); return 0; });
    assert.doesNotThrow(() => bad.add("A"));
    await new Promise((r) => setImmediate(r));
    h.restorer.dispose();
  });
  test("disposing cancels pending passes and ignores later ids", () => {
    const h = harness();
    h.restorer.add("A");
    h.restorer.dispose();
    h.fire(500);
    assert.deepEqual(h.runs, []);
    h.restorer.add("B");
    assert.equal(h.timers.length, 3);
  });
});

import { setThreadName } from "../server/codex-rpc.ts";

describe("setThreadName", () => {
  test("sends thread/name/set with the thread id and the new name", async () => {
    const f = fakeChild((m) => [{ id: m.id, result: {} }]);
    await setThreadName("codex", "01a-thread", "新标题 [x]", () => f.child);
    const call = f.received.find((m) => m.method === "thread/name/set");
    assert.deepEqual(call?.params, { threadId: "01a-thread", name: "新标题 [x]" });
    assert.equal(f.wasKilled(), true);
  });

  test("an error answer from Codex rejects, and the process is still cleaned up", async () => {
    const f = fakeChild((m) => (m.method === "thread/name/set" ? [{ id: m.id, error: { message: "thread not found" } }] : [{ id: m.id, result: {} }]));
    await assert.rejects(() => setThreadName("codex", "nope", "x", () => f.child), /thread not found/);
    assert.equal(f.wasKilled(), true);
  });
});
