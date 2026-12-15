import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { titleError } from "../shared/agent-rename.ts";
import { findPaseo, paseoCandidates } from "../server/agent-rename.ts";

describe("titleError", () => {
  test("accepts ordinary titles and rejects blanks, line breaks and very long ones", () => {
    assert.equal(titleError("261214 检查 [签证]"), null);
    assert.match(titleError("   ") ?? "", /不能为空/);
    assert.match(titleError("a\nb") ?? "", /换行/);
    assert.match(titleError("x".repeat(201)) ?? "", /200/);
  });
});

describe("findPaseo", () => {
  test("prefers the usual install location, then walks the PATH", () => {
    const exists = (set: string[]) => ({ exists: (p: string) => set.includes(p) });
    assert.equal(findPaseo("/h", "/a:/b", exists(["/h/.local/bin/paseo", "/a/paseo"])), "/h/.local/bin/paseo");
    assert.equal(findPaseo("/h", "/a:/b", exists(["/b/paseo"])), "/b/paseo");
    assert.equal(findPaseo("/h", "/a", exists([])), null);
  });
  test("an empty PATH adds no candidates", () => {
    assert.equal(paseoCandidates("/h", "").length, 3);
  });
});

import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { findTool, runTool, type Child } from "../server/agent-rename.ts";

function fakeProcess(behave: (child: { stderr: PassThrough; events: EventEmitter }) => void) {
  const stderr = new PassThrough();
  const events = new EventEmitter();
  let killed = false;
  const child: Child = {
    stderr,
    on(event, listener) {
      events.on(event, listener as (...a: unknown[]) => void);
    },
    kill() {
      killed = true;
    },
  };
  setImmediate(() => behave({ stderr, events }));
  return { child, wasKilled: () => killed };
}

describe("findTool", () => {
  const has = (set: string[]) => ({ exists: (p: string) => set.includes(p) });
  test("finds a tool in the usual places or on the PATH, by name", () => {
    assert.equal(findTool("opencode", "/h", "/a", has(["/opt/homebrew/bin/opencode"])), "/opt/homebrew/bin/opencode");
    assert.equal(findTool("opencode", "/h", "/a:/b", has(["/b/opencode"])), "/b/opencode");
    assert.equal(findTool("opencode", "/h", "/a", has(["/a/paseo"])), null);
  });
});

describe("runTool", () => {
  test("a zero exit is ok", async () => {
    const f = fakeProcess(({ events }) => events.emit("exit", 0));
    assert.deepEqual(await runTool("x", [], () => f.child), { ok: true });
  });
  test("a non-zero exit reports stderr, or the exit code when there is none", async () => {
    const a = fakeProcess(({ stderr, events }) => {
      stderr.write("session not found\n");
      setImmediate(() => events.emit("exit", 1));
    });
    assert.deepEqual(await runTool("x", [], () => a.child), { ok: false, error: "session not found" });
    const b = fakeProcess(({ events }) => events.emit("exit", 3));
    assert.deepEqual(await runTool("x", [], () => b.child), { ok: false, error: "命令退出码 3" });
  });
  test("a spawn error is reported", async () => {
    const f = fakeProcess(({ events }) => events.emit("error", new Error("spawn ENOENT")));
    assert.deepEqual(await runTool("x", [], () => f.child), { ok: false, error: "spawn ENOENT" });
  });
  test("a process that never answers is killed and reported as a timeout", async () => {
    const f = fakeProcess(() => undefined);
    const r = await runTool("x", [], () => f.child, 30);
    assert.deepEqual(r, { ok: false, error: "改名超时" });
    assert.equal(f.wasKilled(), true);
  });
});
