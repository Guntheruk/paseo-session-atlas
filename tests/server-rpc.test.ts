import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { registerAgentRename } from "../server/agent-rename.ts";
import { registerCodexImport, type Db } from "../server/codex-import.ts";
import { agentRename } from "../shared/agent-rename.ts";
import { codexImport, codexLog, codexRepair, codexRepairs, codexThreads, codexUndo } from "../shared/codex-import.ts";

function makeRpcServer(settingsValues: Record<string, unknown> = {}) {
  const handlers = new Map<unknown, (input: unknown) => Promise<unknown> | unknown>();
  const server = {
    registerSettings() {
      return { async read() { return { status: "ready" as const, values: settingsValues }; } };
    },
    handle(def: unknown, fn: (input: unknown) => Promise<unknown> | unknown) {
      handlers.set(def, fn);
    },
  };
  return { server: server as unknown as PluginServerContext, handlers };
}

describe("registerAgentRename RPC", () => {
  test("validates title, checks paseo binary, updates Paseo title, and reports provider sync status", async () => {
    const calls: string[] = [];
    const { server, handlers } = makeRpcServer();
    registerAgentRename(server, async () => "/bin/codex", {
      findPaseo: () => "/bin/paseo",
      findTool: (name) => (name === "opencode" ? "/bin/opencode" : null),
      runTool: async (cmd, args) => {
        calls.push(`${cmd} ${args.join(" ")}`);
        return { ok: true };
      },
      renameClaude: async (sid, title) => {
        calls.push(`claude:${sid}:${title}`);
      },
      setCodexName: async (codex, tid, title) => {
        calls.push(`codex:${codex}:${tid}:${title}`);
      },
    });
    const rename = handlers.get(agentRename)!;

    // Invalid blank title
    const blank = (await rename({ id: "a1", name: "   ", provider: "codex", sessionId: "t1" })) as { ok: boolean };
    assert.equal(blank.ok, false);

    // Synced Codex
    const codexRes = (await rename({ id: "a1", name: " New Title ", provider: "codex/gpt-5", sessionId: "t1" })) as { ok: boolean; sync?: string };
    assert.deepEqual(codexRes, { ok: true, sync: "synced" });

    // Synced Claude
    const claudeRes = (await rename({ id: "a2", name: "Claude Title", provider: "claude/sonnet", sessionId: "c1" })) as { ok: boolean; sync?: string };
    assert.deepEqual(claudeRes, { ok: true, sync: "synced" });

    // Synced OpenCode
    const ocRes = (await rename({ id: "a3", name: "OC Title", provider: "opencode/model", sessionId: "o1" })) as { ok: boolean; sync?: string };
    assert.deepEqual(ocRes, { ok: true, sync: "synced" });

    // Unsupported provider still succeeds
    const otherRes = (await rename({ id: "a4", name: "Other", provider: "unknown", sessionId: "x1" })) as { ok: boolean; sync?: string; syncNote?: string };
    assert.equal(otherRes.ok, true);
    assert.equal(otherRes.sync, "skipped");
    assert.ok(otherRes.syncNote);

    assert.ok(calls.includes("/bin/paseo agent update a1 --name New Title"));
    assert.ok(calls.includes("codex:/bin/codex:t1:New Title"));
    assert.ok(calls.includes("claude:c1:Claude Title"));
  });

  test("returns error when paseo CLI is missing or update fails, and reports failed sync", async () => {
    const missing = makeRpcServer();
    registerAgentRename(missing.server, async () => null, { findPaseo: () => null });
    const r1 = (await missing.handlers.get(agentRename)!({ id: "a1", name: "Title", provider: "codex", sessionId: "t1" })) as { ok: boolean; error?: string };
    assert.equal(r1.ok, false);
    assert.match(r1.error ?? "", /paseo/);

    const failSync = makeRpcServer();
    registerAgentRename(failSync.server, async () => null, {
      findPaseo: () => "/bin/paseo",
      runTool: async () => ({ ok: true }),
    });
    const r2 = (await failSync.handlers.get(agentRename)!({ id: "a1", name: "Title", provider: "codex", sessionId: "t1" })) as { ok: boolean; sync?: string; syncNote?: string };
    assert.equal(r2.ok, true);
    assert.equal(r2.sync, "failed");
    assert.match(r2.syncNote ?? "", /codex/);
  });
});

describe("registerCodexImport RPC", () => {
  test("lists threads, imports with log persistence, lists repairs, and undoes a batch", async () => {
    const prevCodex = process.env.CODEX_HOME;
    const prevPaseo = process.env.PASEO_HOME;
    const root = mkdtempSync(join(tmpdir(), "codex-import-rpc-"));
    const codexDir = join(root, "codex");
    const paseoDir = join(root, "paseo");
    const workDir = join(root, "work");
    mkdirSync(codexDir, { recursive: true });
    mkdirSync(paseoDir, { recursive: true });
    mkdirSync(workDir, { recursive: true });
    writeFileSync(join(codexDir, "state_5.sqlite"), "");
    writeFileSync(join(codexDir, ".codex-global-state.json"), JSON.stringify({ "local-projects": [] }));

    let threadArchived = 0;
    const cols = ["id", "name", "title", "cwd", "archived", "recency_at_ms", "updated_at_ms", "thread_source", "source", "git_branch"];
    const fakeDb: Db = {
      prepare: (sql) => ({
        all: () => {
          if (sql.includes("table_info")) return cols.map((name) => ({ name }));
          return [
            {
              id: "th-1",
              name: "First Thread",
              title: "First Thread",
              cwd: workDir,
              archived: threadArchived,
              recency_at_ms: 1701000,
              updated_at_ms: 1701000,
              thread_source: "cli",
              source: "cli",
              git_branch: "main",
            },
          ];
        },
      }),
      close: () => {},
    };

    try {
      process.env.CODEX_HOME = codexDir;
      process.env.PASEO_HOME = paseoDir;

      const { server, handlers } = makeRpcServer({ maps: [] });
      registerCodexImport(server, async () => "/bin/codex", {
        findPaseo: () => "/bin/paseo",
        openDb: async () => fakeDb,
        run: async (_cmd, args) => {
          if (args[0] === "import") return { ok: true, stdout: JSON.stringify({ agentId: "ag-1" }), stderr: "" };
          if (args[0] === "agent" && args[1] === "archive") {
            threadArchived = 1;
            return { ok: true, stdout: "", stderr: "" };
          }
          return { ok: true, stdout: "", stderr: "" };
        },
        unarchive: async (_cmd, ids) => {
          threadArchived = 0;
          return ids.map((threadId) => ({ threadId, ok: true }));
        },
        sleep: async () => {},
      });

      const listRes = (await handlers.get(codexThreads)!({})) as { threads: Array<{ id: string }> };
      assert.deepEqual(
        listRes.threads.map((t) => t.id),
        ["th-1"],
      );

      const repairsRes = (await handlers.get(codexRepairs)!({})) as { items: unknown[] };
      assert.deepEqual(repairsRes.items, []);

      const repairEmpty = (await handlers.get(codexRepair)!({ items: [] })) as { results: unknown[] };
      assert.deepEqual(repairEmpty.results, []);

      // Import thread and verify it is written to the import log
      const impRes = (await handlers.get(codexImport)!({ items: [{ id: "th-1", cwd: workDir }] })) as { results: Array<{ ok: boolean; agentId?: string }> };
      assert.equal(impRes.results[0].ok, true);
      assert.equal(impRes.results[0].agentId, "ag-1");

      const logRes = (await handlers.get(codexLog)!({})) as { batches: Array<{ id: string; items: Array<{ undoneAt?: number }> }> };
      assert.equal(logRes.batches.length, 1);
      const batchId = logRes.batches[0].id;

      // Unknown batch returns error
      const badUndo = (await handlers.get(codexUndo)!({ batchId: "nope" })) as { error?: string };
      assert.match(badUndo.error ?? "", /找不到/);

      // Real undo archives in Paseo, restores in Codex, and marks undone in log
      const undoRes = (await handlers.get(codexUndo)!({ batchId })) as { results: Array<{ ok: boolean; codexRestored?: boolean }> };
      assert.equal(undoRes.results[0].ok, true);
      assert.equal(undoRes.results[0].codexRestored, true);

      const logAfter = (await handlers.get(codexLog)!({})) as { batches: Array<{ items: Array<{ undone?: boolean }> }> };
      assert.equal(logAfter.batches[0].items[0].undone, true);
    } finally {
      if (prevCodex === undefined) delete process.env.CODEX_HOME;
      else process.env.CODEX_HOME = prevCodex;
      if (prevPaseo === undefined) delete process.env.PASEO_HOME;
      else process.env.PASEO_HOME = prevPaseo;
      rmSync(root, { recursive: true, force: true });
    }
  });
});
