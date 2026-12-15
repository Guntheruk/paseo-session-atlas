import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeProjectsDir, findSessionFile, isClaudeProvider, renameClaudeSession, titleLine, type ClaudeFs } from "../server/claude-title.ts";
import { claudeRenamer, syncProviderName } from "../server/rename-sync.ts";

const ID = "f54a858d-df4d-4aae-aa6e-99a50f6b9cf8";

describe("provider and paths", () => {
  test("matches claude providers with a model suffix only", () => {
    assert.equal(isClaudeProvider("claude/copilot/claude-sonnet-5-5"), true);
    assert.equal(isClaudeProvider("claude"), true);
    assert.equal(isClaudeProvider("claudex"), false);
    assert.equal(isClaudeProvider("codex"), false);
  });
  test("the config directory can be overridden", () => {
    assert.equal(claudeProjectsDir({}, "/h"), "/h/.claude/projects");
    assert.equal(claudeProjectsDir({ CLAUDE_CONFIG_DIR: "/c" }, "/h"), "/c/projects");
    assert.equal(claudeProjectsDir({ CLAUDE_CONFIG_DIR: "  " }, "/h"), "/h/.claude/projects");
  });
});

describe("titleLine", () => {
  test("is one JSON line in the shape Claude's own /rename writes", () => {
    const line = titleLine(ID, '新 "标题"\n二');
    assert.equal(line.endsWith("\n"), true);
    assert.equal(line.trimEnd().includes("\n"), false);
    assert.deepEqual(JSON.parse(line), { type: "custom-title", customTitle: '新 "标题"\n二', sessionId: ID });
  });
});

describe("renameClaudeSession on real files", () => {
  const setup = () => {
    const root = mkdtempSync(join(tmpdir(), "claude-"));
    mkdirSync(join(root, "-Users-k-proj"));
    mkdirSync(join(root, "-other"));
    const file = join(root, "-Users-k-proj", `${ID}.jsonl`);
    writeFileSync(file, '{"type":"user"}\n');
    return { root, file };
  };
  test("appends a title line to the session's file, whichever folder it is in", () => {
    const { root, file } = setup();
    renameClaudeSession(ID, "新标题", { projectsDir: root });
    const lines = readFileSync(file, "utf8").trimEnd().split("\n");
    assert.equal(lines.length, 2);
    assert.equal(lines[0], '{"type":"user"}');
    assert.equal(JSON.parse(lines[1]).customTitle, "新标题");
  });
  test("renaming twice leaves both lines, the last one wins", () => {
    const { root, file } = setup();
    renameClaudeSession(ID, "一", { projectsDir: root });
    renameClaudeSession(ID, "二", { projectsDir: root });
    const titles = readFileSync(file, "utf8").trimEnd().split("\n").slice(1).map((l) => JSON.parse(l).customTitle);
    assert.deepEqual(titles, ["一", "二"]);
  });
  test("a session without a file is an error and creates nothing", () => {
    const { root } = setup();
    assert.throws(() => renameClaudeSession("11111111-1111-1111-1111-111111111111", "x", { projectsDir: root }), /没有找到/);
  });
  test("an id that could escape the folder is refused", () => {
    const { root } = setup();
    assert.throws(() => renameClaudeSession("../../etc/passwd", "x", { projectsDir: root }), /格式/);
    assert.equal(findSessionFile(root, "../x"), null);
  });
  test("a missing projects directory finds nothing", () => {
    assert.equal(findSessionFile("/nonexistent/dir", ID), null);
  });
});

describe("through the adapter", () => {
  test("a Claude session is synced, a write failure is reported as failed", async () => {
    const written: string[] = [];
    const ok = await syncProviderName({ provider: "claude/x", sessionId: ID, name: "n" }, [claudeRenamer(async (i) => void written.push(i))]);
    assert.equal(ok.status, "synced");
    assert.deepEqual(written, [ID]);
    const bad = await syncProviderName({ provider: "claude", sessionId: ID, name: "n" }, [claudeRenamer(async () => { throw new Error("disk full"); })]);
    assert.deepEqual(bad, { status: "failed", error: "disk full" });
  });
  test("with an injected fs nothing real is touched", () => {
    const calls: string[] = [];
    const fs: ClaudeFs = { list: () => ["p"], exists: () => true, append: (p) => void calls.push(p) };
    renameClaudeSession(ID, "t", { projectsDir: "/d", fs });
    assert.deepEqual(calls, [`/d/p/${ID}.jsonl`]);
  });
});
