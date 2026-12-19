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
  clearAgentsViewCache,
  evaluateNativePromote,
  getAgentsViewMessages,
  probeAgentsView,
  searchAgentsView,
  type FetchLike,
} from "../server/reservoir-agentsview.ts";
import {
  clearNativeClaudeCache,
  filterColdSummaries,
  localSessionExists,
  parseClaudeJsonlMessages,
  parseCodexRolloutMessages,
  scanNativeClaude,
  searchNativeCodex,
} from "../server/reservoir-native.ts";
import { registerReservoir } from "../server/reservoir.ts";
import {
  reservoirColdArchive,
  reservoirMessages,
  reservoirPromote,
  reservoirSearch,
  reservoirStatus,
  type ReservoirSettings,
} from "../shared/reservoir.ts";
import type { PluginServerContext } from "@getpaseo/plugin/server";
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

    // Second scan with same mtime+size hits the metadata cache without re-reading the file
    let reads = 0;
    const countingFs = {
      ...fs,
      readText: (p: string) => {
        reads += 1;
        return fs.readText(p);
      },
    };
    const cachedScan = scanNativeClaude("/claude", new Map(), [], countingFs);
    assert.equal(cachedScan.length, 1);
    assert.equal(reads, 0);
    clearNativeClaudeCache();
  });

  test("localSessionExists checks codex, claude, opencode, copilot and rejects path traversal", () => {
    const files = new Set([
      "/codex/sessions/2026/rollout-01a2.jsonl",
      "/claude/projects/p1/cl-1.jsonl",
      "/opencode/opencode.db",
      "/copilot/session-state/cp-1",
    ]);
    const dirs = new Set(["/codex/sessions", "/codex/sessions/2026", "/claude/projects", "/claude/projects/p1", "/opencode/storage/session"]);
    const fs = {
      exists: (p: string) => files.has(p) || dirs.has(p),
      isDir: (p: string) => dirs.has(p),
      list: (d: string) => {
        if (d === "/codex/sessions") return ["2026"];
        if (d === "/codex/sessions/2026") return ["rollout-01a2.jsonl"];
        if (d === "/claude/projects") return ["p1"];
        if (d === "/claude/projects/p1") return ["cl-1.jsonl"];
        return [];
      },
      readText: () => "",
    };
    const homes = { codexHome: "/codex", claudeHome: "/claude", opencodeHome: "/opencode", copilotHome: "/copilot" };
    assert.equal(localSessionExists("codex", "01a2", homes, fs), true);
    assert.equal(localSessionExists("claude", "cl-1", homes, fs), true);
    assert.equal(localSessionExists("opencode", "ses_1", homes, fs), true);
    assert.equal(localSessionExists("copilot", "cp-1", homes, fs), true);
    assert.equal(localSessionExists("codex", "../etc/passwd", homes, fs), false);
    assert.equal(localSessionExists("chatgpt", "any", homes, fs), false);
  });
});

describe("registerReservoir RPC handlers", () => {
  function makeMockServer(initial: ReservoirSettings) {
    let values = { ...initial };
    const handlers = new Map<string, (input: unknown) => Promise<unknown>>();
    const server = {
      registerSettings: () => ({
        read: async () => ({ status: "ready", values }),
      }),
      handle: (contract: { name: string }, fn: (input: unknown) => Promise<unknown>) => {
        handlers.set(contract.name, fn);
      },
    } as unknown as PluginServerContext;
    return {
      server,
      setConfig: (next: ReservoirSettings) => {
        values = { ...next };
      },
      call: async <T>(contract: { name: string }, input: unknown): Promise<T> => {
        const fn = handlers.get(contract.name);
        assert.ok(fn, `missing handler ${contract.name}`);
        return (await fn(input)) as T;
      },
    };
  }

  test("gates status, search, messages, promote, and coldArchive cleanly across off/agentsview/native modes", async () => {
    clearAgentsViewCache();
    clearNativeClaudeCache();

    const mock = makeMockServer({
      mode: "off",
      agentsviewUrl: "http://127.0.0.1:8080",
      nativeSources: { codex: false, claude: true, opencode: false },
    });

    let avOnline = true;
    const paseoCalls: string[][] = [];
    const mockFetch: FetchLike = async (url) => {
      if (!avOnline) throw new Error("ECONNREFUSED");
      if (url.includes("/api/v1/sessions/kevin-mac~codex%3A01a2/messages")) {
        return { ok: true, status: 200, json: async () => ({ messages: [{ ordinal: 0, role: "user", content: "Hi" }] }) };
      }
      if (url.includes("/api/v1/sessions/kevin-mac~codex%3A01a2")) {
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
            display_name: "Alpha Task",
            message_count: 1,
          }),
        };
      }
      if (url.includes("/api/v1/search?")) {
        return { ok: true, status: 200, json: async () => ({ results: [] }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          total: 1,
          sessions: [{ id: "kevin-mac~codex:01a2", agent: "codex", project: "Alpha", cwd: "/work/alpha", display_name: "Alpha Task", message_count: 1 }],
        }),
      };
    };

    const claudeJsonl = JSON.stringify({ type: "user", cwd: "/work/alpha", timestamp: "2026-12-19T10:00:00Z", message: { role: "user", content: "Claude hello" } });
    const files: Record<string, string> = {
      "/codex/sessions/2026/rollout-01a2.jsonl": "",
      "/claude/projects/alpha/cl-99.jsonl": claudeJsonl,
    };
    const dirs = new Set(["/work/alpha", "/codex/sessions", "/codex/sessions/2026", "/claude/projects", "/claude/projects/alpha"]);
    const fs = {
      exists: (p: string) => dirs.has(p) || p in files,
      isDir: (p: string) => dirs.has(p),
      list: (d: string) => {
        if (d === "/codex/sessions") return ["2026"];
        if (d === "/codex/sessions/2026") return ["rollout-01a2.jsonl"];
        if (d === "/claude/projects") return ["alpha"];
        if (d === "/claude/projects/alpha") return ["cl-99.jsonl"];
        return [];
      },
      readText: (p: string) => files[p] ?? "",
      mtimeMs: () => 1700000000000,
      size: () => claudeJsonl.length,
    };

    registerReservoir(mock.server, {
      fetch: mockFetch,
      findPaseo: () => "/usr/local/bin/paseo",
      run: async (_cmd, args) => {
        paseoCalls.push(args);
        if (args[0] === "import") return { ok: true, stdout: JSON.stringify({ agentId: "ag-new" }) };
        return { ok: true, stdout: JSON.stringify({ deletedCount: 1 }) };
      },
      fs,
      knownAgents: () => new Map(),
      homes: () => ({ paseoHome: "/paseo", codexHome: "/codex", claudeHome: "/claude", opencodeHome: "/oc", copilotHome: "/cp" }),
    });

    // 1. Off mode blocks search and cold archive safely
    const offStatus = await mock.call<{ available: boolean }>(reservoirStatus, {});
    assert.equal(offStatus.available, false);
    const offArchive = await mock.call<{ error?: string }>(reservoirColdArchive, { items: [{ agentId: "a1" }] });
    assert.ok(offArchive.error);

    // 2. AgentsView mode: status, search (direct ID + snapshot), messages, promote, and cold archive
    mock.setConfig({ mode: "agentsview", agentsviewUrl: "http://127.0.0.1:8080", nativeSources: { codex: true, claude: true, opencode: false } });
    const avStatus = await mock.call<{ available: boolean; totalSessions?: number }>(reservoirStatus, {});
    assert.equal(avStatus.available, true);
    assert.equal(avStatus.totalSessions, 1);

    const avFound = await mock.call<{ items: Array<{ id: string }> }>(reservoirSearch, { query: "kevin-mac~codex:01a2", limit: 10 });
    assert.equal(avFound.items.length, 1);

    const avPromote = await mock.call<{ ok: boolean; agentId?: string }>(reservoirPromote, { sessionId: "kevin-mac~codex:01a2", strategy: "native" });
    assert.equal(avPromote.ok, true);
    assert.equal(avPromote.agentId, "ag-new");
    assert.equal(paseoCalls[0][0], "import");

    // Cold archive blocks running sessions and deletes idle sessions
    const archRes = await mock.call<{ results: Array<{ agentId: string; ok: boolean }> }>(reservoirColdArchive, {
      items: [
        { agentId: "run-1", status: "running" },
        { agentId: "idle-1", status: "idle" },
      ],
    });
    assert.equal(archRes.results[0].ok, false);
    assert.equal(archRes.results[1].ok, true);

    // Cold archive refuses when AgentsView goes offline
    avOnline = false;
    const offlineArch = await mock.call<{ error?: string }>(reservoirColdArchive, { items: [{ agentId: "idle-2" }] });
    assert.ok(offlineArch.error);

    // 3. Native mode (Claude enabled): search & messages work with zero external dependencies
    mock.setConfig({ mode: "native", agentsviewUrl: "http://127.0.0.1:8080", nativeSources: { codex: false, claude: true, opencode: false } });
    const nativeSearch = await mock.call<{ items: Array<{ id: string }> }>(reservoirSearch, { query: "Claude", limit: 10 });
    assert.equal(nativeSearch.items[0].id, "claude:cl-99");
    const nativeMsgs = await mock.call<{ messages: Array<{ content: string }>; canNativePromote: boolean }>(reservoirMessages, {
      sessionId: "claude:cl-99",
      limit: 10,
      offset: 0,
    });
    assert.equal(nativeMsgs.messages[0].content, "Claude hello");
    assert.equal(nativeMsgs.canNativePromote, true);
  });
});
