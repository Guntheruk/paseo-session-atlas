import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { codexRenamer, syncProviderName } from "../server/rename-sync.ts";

const target = (over: Partial<{ provider: string; sessionId: string }> = {}) => ({ provider: "codex", sessionId: "01a-x", name: "新标题", ...over });

describe("syncProviderName", () => {
  test("a Codex session is renamed through its thread id", async () => {
    const calls: [string, string][] = [];
    const r = await syncProviderName(target(), [codexRenamer(async (id, name) => void calls.push([id, name]))]);
    assert.deepEqual(r, { status: "synced" });
    assert.deepEqual(calls, [["01a-x", "新标题"]]);
  });
  test("provider ids with a model suffix still match Codex", async () => {
    const r = await syncProviderName(target({ provider: "codex/auto/gpt-6" }), [codexRenamer(async () => {})]);
    assert.equal(r.status, "synced");
  });
  test("an agent without an adapter is skipped, not failed", async () => {
    const r = await syncProviderName(target({ provider: "claude" }), [codexRenamer(async () => {})]);
    assert.equal(r.status, "skipped");
  });
  test("a missing session id is skipped", async () => {
    const r = await syncProviderName(target({ sessionId: "" }), [codexRenamer(async () => {})]);
    assert.equal(r.status, "skipped");
  });
  test("an adapter error becomes a failed result carrying its message", async () => {
    const r = await syncProviderName(target(), [codexRenamer(async () => { throw new Error("thread not found"); })]);
    assert.deepEqual(r, { status: "failed", error: "thread not found" });
  });
});

import { isOpencodeProvider, opencodeRenameArgs, opencodeRenamer } from "../server/rename-sync.ts";

describe("opencode", () => {
  test("matches opencode providers with a model suffix, not others", () => {
    assert.equal(isOpencodeProvider("opencode/github-copilot/x"), true);
    assert.equal(isOpencodeProvider("opencode"), true);
    assert.equal(isOpencodeProvider("codex"), false);
  });
  test("builds a PATCH of the title with the session id escaped and the title as JSON", () => {
    assert.deepEqual(opencodeRenameArgs("ses_a/b", '新 "标题"'), ["api", "PATCH", "/api/session/ses_a%2Fb", "-d", '{"title":"新 \\"标题\\""}']);
  });
  test("syncs an opencode session through its adapter", async () => {
    const calls: string[][] = [];
    const r = await syncProviderName({ provider: "opencode/x", sessionId: "ses_1", name: "n" }, [opencodeRenamer(async (i, n) => void calls.push([i, n]))]);
    assert.equal(r.status, "synced");
    assert.deepEqual(calls, [["ses_1", "n"]]);
  });
});

describe("opencode failure paths", () => {
  test("an adapter error becomes a failed result carrying its message", async () => {
    const r = await syncProviderName({ provider: "opencode/x", sessionId: "ses_1", name: "n" }, [opencodeRenamer(async () => { throw new Error("找不到 opencode 命令行工具"); })]);
    assert.deepEqual(r, { status: "failed", error: "找不到 opencode 命令行工具" });
  });
  test("a missing session id is skipped without calling the adapter", async () => {
    let called = false;
    const r = await syncProviderName({ provider: "opencode", sessionId: "", name: "n" }, [opencodeRenamer(async () => { called = true; })]);
    assert.equal(r.status, "skipped");
    assert.equal(called, false);
  });
  test("with both adapters present, each agent goes to its own", async () => {
    const seen: string[] = [];
    const both = [opencodeRenamer(async () => void seen.push("opencode")), codexRenamer(async () => void seen.push("codex"))];
    await syncProviderName({ provider: "codex/auto", sessionId: "s", name: "n" }, both);
    await syncProviderName({ provider: "opencode/x", sessionId: "s", name: "n" }, both);
    assert.deepEqual(seen, ["codex", "opencode"]);
  });
  test("Codex adapter falls back to labels.codexThread when persistence.sessionId is absent", async () => {
    const calls: [string, string][] = [];
    const r = await syncProviderName(
      { provider: "codex/gpt-5", sessionId: "", labels: { codexThread: "thr_from_label" }, name: "重命名" },
      [codexRenamer(async (id, name) => void calls.push([id, name]))],
    );
    assert.deepEqual(r, { status: "synced" });
    assert.deepEqual(calls, [["thr_from_label", "重命名"]]);
  });
});
