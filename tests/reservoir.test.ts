import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildHandoffPrompt,
  cleanSnippet,
  extractNativeSessionId,
  normalizeBaseUrl,
  reservoirSchema,
  trimMessageContent,
  type ColdSessionSummary,
} from "../shared/reservoir.ts";
import {
  evaluateNativePromote,
  getAgentsViewMessages,
  probeAgentsView,
  searchAgentsView,
  type FetchLike,
} from "../server/reservoir-agentsview.ts";
import { filterColdSummaries, parseClaudeJsonlMessages, parseCodexRolloutMessages, scanNativeClaude, searchNativeCodex } from "../server/reservoir-native.ts";
import type { CodexThread } from "../shared/codex-import.ts";

describe("shared/reservoir helpers", () => {
  test("extractNativeSessionId handles both upstream and multi-machine fork AgentsView formats", () => {
    assert.equal(extractNativeSessionId({ id: "kevin-mac~codex:01a21391-5479", agent: "codex" }), "01a21391-5479");
    assert.equal(extractNativeSessionId({ id: "codex:01a21391-5479", agent: "codex" }), "01a21391-5479");
    assert.equal(extractNativeSessionId({ id: "kevin-mac~17b2f1f4-2b37", agent: "claude", sourceSessionId: "17b2f1f4-2b37" }), "17b2f1f4-2b37");
    assert.equal(extractNativeSessionId({ id: "17b2f1f4-2b37", agent: "claude" }), "17b2f1f4-2b37");
    assert.equal(extractNativeSessionId({ id: "kevin-mac~opencode:ses_abc", agent: "opencode" }), "ses_abc");
    assert.equal(extractNativeSessionId({ id: "opencode:ses_abc", agent: "opencode" }), "ses_abc");
  });

  test("reservoirSchema defaults to off so AgentsView is strictly opt-in", () => {
    const parsed = reservoirSchema.parse({});
    assert.equal(parsed.mode, "off");
    assert.equal(parsed.agentsviewUrl, "http://127.0.0.1:8080");
  });

  test("cleanSnippet, normalizeBaseUrl, trimMessageContent and buildHandoffPrompt work cleanly", () => {
    assert.equal(cleanSnippet("hello <mark>Volcano</mark>\n  world"), "hello Volcano world");
    assert.equal(normalizeBaseUrl("http://127.0.0.1:8080///"), "http://127.0.0.1:8080");
    const trimmed = trimMessageContent("a".repeat(20), 10);
    assert.equal(trimmed.truncated, true);
    assert.equal(trimmed.content.startsWith("aaaaaaaaaa"), true);
    const prompt = buildHandoffPrompt(
      { id: "kevin-mac~chatgpt:1", title: "GPU Plan", agent: "chatgpt", project: "chatgpt.com", machine: "local" },
      [{ ordinal: 0, role: "user", content: "Compare A100 and H100" }],
    );
    assert.ok(prompt.includes("GPU Plan"));
    assert.ok(prompt.includes("Compare A100 and H100"));
  });
});

describe("evaluateNativePromote (Scenario 1 vs Scenario 2)", () => {
  const base: ColdSessionSummary = {
    id: "kevin-mac~codex:01a2",
    nativeId: "01a2",
    title: "Test",
    agent: "codex",
    project: "Alpha",
    cwd: "/work/alpha",
    mappedCwd: "/work/alpha",
    machine: "mac",
    localSource: true,
    startedAt: 1,
    endedAt: 2,
    messageCount: 10,
    paseoAgentId: null,
  };

  test("allows native promote only when localSource, supported provider, cwd, and local store all pass", () => {
    assert.deepEqual(
      evaluateNativePromote(base, { isDir: () => true, localSessionExists: () => true }),
      { canNativePromote: true },
    );
    assert.deepEqual(
      evaluateNativePromote({ ...base, localSource: false }, { isDir: () => true, localSessionExists: () => true }),
      { canNativePromote: false, reason: "remote_machine" },
    );
    assert.deepEqual(
      evaluateNativePromote({ ...base, agent: "chatgpt" }, { isDir: () => true, localSessionExists: () => true }),
      { canNativePromote: false, reason: "unsupported_provider" },
    );
    assert.deepEqual(
      evaluateNativePromote(base, { isDir: () => false, localSessionExists: () => true }),
      { canNativePromote: false, reason: "missing_cwd" },
    );
    assert.deepEqual(
      evaluateNativePromote(base, { isDir: () => true, localSessionExists: () => false }),
      { canNativePromote: false, reason: "missing_local_session" },
    );
  });
});

describe("AgentsView adapter (mocked fetch)", () => {
  const mockFetch: FetchLike = async (url) => {
    if (url.includes("/api/v1/search?")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            {
              session_id: "kevin-mac~codex:01a2",
              agent: "codex",
              project: "Alpha",
              machine: "mac",
              name: "Volcano plan",
              session_ended_at: "2026-12-15T10:00:00Z",
              snippet: "Discuss <mark>Volcano</mark> governance",
            },
          ],
        }),
      };
    }
    if (url.includes("/messages?")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          messages: [
            { ordinal: 8, role: "user", content: "Hello", timestamp: "2026-12-15T10:00:00Z" },
            { ordinal: 9, role: "assistant", content: "World", thinking_text: "step 1", has_tool_use: true },
          ],
        }),
      };
    }
    if (url.includes("/api/v1/sessions/")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: "kevin-mac~codex:01a2",
          agent: "codex",
          project: "Alpha",
          cwd: "/work/alpha",
          machine: "mac",
          local_source: true,
          display_name: "Volcano plan",
          message_count: 10,
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ sessions: [{ id: "kevin-mac~codex:01a2", agent: "codex", display_name: "Volcano plan" }], total: 1402 }),
    };
  };

  test("probe, search, and tail-paginated messages work cleanly", async () => {
    const probe = await probeAgentsView("http://127.0.0.1:8080", mockFetch);
    assert.deepEqual(probe, { available: true, totalSessions: 1402 });

    const ctx = {
      maps: [],
      isDir: () => true,
      knownPaseoAgent: () => null,
      localSessionExists: () => true,
      fetch: mockFetch,
    };
    const found = await searchAgentsView("http://127.0.0.1:8080", { query: "Volcano", limit: 20 }, ctx);
    assert.equal(found.available, true);
    assert.equal(found.items.length, 1);
    assert.equal(found.items[0].nativeId, "01a2");
    assert.equal(found.items[0].snippet, "Discuss Volcano governance");

    const byId = await searchAgentsView("http://127.0.0.1:8080", { query: "01a2", limit: 20 }, ctx);
    assert.equal(byId.items.length, 1);
    assert.equal(byId.items[0].id, "kevin-mac~codex:01a2");

    const detail = await getAgentsViewMessages("http://127.0.0.1:8080", { sessionId: "kevin-mac~codex:01a2", limit: 2, offset: 0 }, ctx);
    assert.equal(detail.canNativePromote, true);
    assert.equal(detail.hasMore, true);
    assert.equal(detail.messages.length, 2);
    assert.equal(detail.messages[1].thinking, "step 1");
  });
});

describe("native Codex adapter", () => {
  test("parses rollout JSONL messages and searches native threads", () => {
    const jsonl = [
      JSON.stringify({ type: "response_item", timestamp: "2026-12-15T10:00:00Z", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Hi Codex" }] } }),
      JSON.stringify({ type: "response_item", timestamp: "2026-12-15T10:00:05Z", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Hello!" }] } }),
      "not-json",
    ].join("\n");
    const msgs = parseCodexRolloutMessages(jsonl);
    assert.equal(msgs.length, 2);
    assert.equal(msgs[0].content, "Hi Codex");
    assert.equal(msgs[1].role, "assistant");

    const threads: CodexThread[] = [
      {
        id: "t-1",
        name: "Alpha task",
        cwd: "/work/a",
        mappedCwd: "/work/a",
        project: "Alpha",
        group: "Alpha",
        projectAdded: 0,
        recencyMs: 100,
        branch: "",
        archived: false,
        kind: "user",
        cwdExists: true,
        agentId: null,
      },
    ];
    const res = searchNativeCodex(threads, { query: "t-1", limit: 10 });
    assert.equal(res.total, 1);
    assert.equal(res.items[0].id, "codex:t-1");
  });

  test("scans and parses local Claude Code JSONL sessions read-only", () => {
    const jsonl = [
      JSON.stringify({ type: "user", cwd: "/work/demo", timestamp: "2026-12-18T10:00:00Z", message: { role: "user", content: "Review architecture" } }),
      JSON.stringify({
        type: "assistant",
        timestamp: "2026-12-18T10:01:00Z",
        message: { role: "assistant", content: [{ type: "thinking", thinking: "checking" }, { type: "text", text: "Looks solid" }, { type: "tool_use" }] },
      }),
      JSON.stringify({ type: "custom-title", customTitle: "Architecture Review" }),
    ].join("\n");

    const msgs = parseClaudeJsonlMessages(jsonl);
    assert.equal(msgs.length, 2);
    assert.equal(msgs[0].content, "Review architecture");
    assert.equal(msgs[1].content, "Looks solid");
    assert.equal(msgs[1].thinking, "checking");
    assert.equal(msgs[1].hasToolUse, true);

    const files: Record<string, string> = {
      "/claude/projects/demo/17b2f1f4.jsonl": jsonl,
      "/claude/projects/demo/agent-sub1.jsonl": jsonl,
    };
    const dirs = new Set(["/claude/projects", "/claude/projects/demo"]);
    const fs = {
      exists: (p: string) => dirs.has(p) || p in files,
      isDir: (p: string) => dirs.has(p),
      list: (d: string) => (d === "/claude/projects" ? ["demo"] : d === "/claude/projects/demo" ? ["17b2f1f4.jsonl", "agent-sub1.jsonl"] : []),
      readText: (p: string) => files[p] ?? "",
      mtimeMs: () => 1700000000000,
    };
    const scanned = scanNativeClaude("/claude", new Map(), [], fs);
    assert.equal(scanned.length, 1);
    assert.equal(scanned[0].id, "claude:17b2f1f4");
    assert.equal(scanned[0].title, "Architecture Review");
    assert.equal(scanned[0].project, "demo");

    const filtered = filterColdSummaries(scanned, { query: "Architecture", limit: 10 });
    assert.equal(filtered.total, 1);
  });
});
