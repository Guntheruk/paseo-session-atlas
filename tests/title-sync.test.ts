import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { PluginHookContext, PluginServerContext } from "@getpaseo/plugin/server";

type PaseoApi = PluginHookContext["paseo"];
import { claudeRenamer, codexRenamer, opencodeRenamer } from "../server/rename-sync.ts";
import { registerTitleSync, TitleSyncTracker, type TrackedAgentUpdate } from "../server/title-sync.ts";

describe("TitleSyncTracker", () => {
  test("seeds baseline without syncing, then syncs external renames across OpenCode, Codex, and Claude", async () => {
    const calls: string[] = [];
    const tracker = new TitleSyncTracker({
      renamers: [
        opencodeRenamer(async (sid, name) => void calls.push(`opencode:${sid}:${name}`)),
        codexRenamer(async (tid, name) => void calls.push(`codex:${tid}:${name}`)),
        claudeRenamer(async (sid, name) => void calls.push(`claude:${sid}:${name}`)),
      ],
    });

    tracker.seed([
      { id: "a1", title: "Initial OC", provider: "opencode/model", persistence: { sessionId: "ses_1" } },
      { id: "a2", title: "Initial Codex", provider: "codex/gpt-5", labels: { codexThread: "thr_1" } },
      { id: "a3", title: "Initial Claude", provider: "claude/sonnet", persistence: { sessionId: "cl_1" } },
    ]);
    assert.deepEqual(calls, []);

    // Status-only update with unchanged title does nothing
    tracker.handleUpdate({ kind: "upsert", agent: { id: "a1", title: "Initial OC", provider: "opencode/model", persistence: { sessionId: "ses_1" } } });
    // External renames (e.g. Better Paseo or Paseo UI)
    tracker.handleUpdate({ kind: "upsert", agent: { id: "a1", title: "  Better Paseo Title  ", provider: "opencode/model", persistence: { sessionId: "ses_1" } } });
    tracker.handleUpdate({ kind: "upsert", agent: { id: "a2", title: "Renamed Codex", provider: "codex/gpt-5", labels: { codexThread: "thr_1" } } });
    tracker.handleUpdate({ kind: "upsert", agent: { id: "a3", title: "Renamed Claude", provider: "claude/sonnet", persistence: { sessionId: "cl_1" } } });
    await tracker.flush();

    assert.deepEqual(calls.sort(), [
      "claude:cl_1:Renamed Claude",
      "codex:thr_1:Renamed Codex",
      "opencode:ses_1:Better Paseo Title",
    ]);
  });

  test("ignores first-seen new agents, background helpers, subagents, blank titles, and self-synced echoes", async () => {
    const calls: string[] = [];
    const tracker = new TitleSyncTracker({
      renamers: [opencodeRenamer(async (sid, name) => void calls.push(`${sid}:${name}`))],
    });

    tracker.seed([{ id: "known", title: "Old", provider: "opencode", persistence: { sessionId: "ses_known" } }]);

    // Brand-new agent establishes baseline without syncing
    tracker.handleUpdate({ kind: "upsert", agent: { id: "brand-new", title: "First prompt provisional", provider: "opencode", persistence: { sessionId: "ses_new" } } });
    // Background helper (e.g. Better Paseo title generator)
    tracker.handleUpdate({ kind: "upsert", agent: { id: "helper", title: "Title generator", provider: "opencode", background: true, persistence: { sessionId: "ses_h" } } });
    tracker.handleUpdate({ kind: "upsert", agent: { id: "helper", title: "Changed", provider: "opencode", background: true, persistence: { sessionId: "ses_h" } } });
    // Subagent
    tracker.handleUpdate({ kind: "upsert", agent: { id: "sub", title: "Sub", provider: "opencode", parentAgentId: "known", persistence: { sessionId: "ses_s" } } });
    tracker.handleUpdate({ kind: "upsert", agent: { id: "sub", title: "Sub 2", provider: "opencode", parentAgentId: "known", persistence: { sessionId: "ses_s" } } });
    // Self-synced via session-atlas RPC
    tracker.markSynced("known", "Manual Rename");
    tracker.handleUpdate({ kind: "upsert", agent: { id: "known", title: "Manual Rename", provider: "opencode", persistence: { sessionId: "ses_known" } } });
    // Blank title does not overwrite provider
    tracker.handleUpdate({ kind: "upsert", agent: { id: "known", title: "   ", provider: "opencode", persistence: { sessionId: "ses_known" } } });

    await tracker.flush();
    assert.deepEqual(calls, []);

    // Now the brand-new agent gets auto-renamed by Better Paseo -> should sync!
    tracker.handleUpdate({ kind: "upsert", agent: { id: "brand-new", title: "Auto Generated Title", provider: "opencode", persistence: { sessionId: "ses_new" } } });
    await tracker.flush();
    assert.deepEqual(calls, ["ses_new:Auto Generated Title"]);
  });

  test("serializes rapid renames for the same agent and coalesces to the latest title", async () => {
    const calls: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const tracker = new TitleSyncTracker({
      renamers: [
        opencodeRenamer(async (_sid, name) => {
          calls.push(`start:${name}`);
          if (name === "Title 1") await firstGate;
          calls.push(`done:${name}`);
        }),
      ],
    });
    tracker.seed([{ id: "a1", title: "Old", provider: "opencode", persistence: { sessionId: "ses_1" } }]);

    tracker.handleUpdate({ kind: "upsert", agent: { id: "a1", title: "Title 1", provider: "opencode", persistence: { sessionId: "ses_1" } } });
    tracker.handleUpdate({ kind: "upsert", agent: { id: "a1", title: "Title 2", provider: "opencode", persistence: { sessionId: "ses_1" } } });
    tracker.handleUpdate({ kind: "upsert", agent: { id: "a1", title: "Title 3", provider: "opencode", persistence: { sessionId: "ses_1" } } });

    releaseFirst();
    await tracker.flush();

    assert.deepEqual(calls, ["start:Title 1", "done:Title 1", "start:Title 3", "done:Title 3"]);
  });
});

describe("registerTitleSync", () => {
  test("wakes on hook, paginates initial baseline, syncs live updates, and releases subscription on stop", async () => {
    const hooks = new Map<string, (event: unknown, ctx: { paseo: PaseoApi }) => Promise<void>>();
    const server = {
      addHook(name: string, fn: (event: unknown, ctx: { paseo: PaseoApi }) => Promise<void>) {
        hooks.set(name, fn);
        return () => hooks.delete(name);
      },
    } as unknown as PluginServerContext;

    const synced: string[] = [];
    const logs: string[] = [];
    let listener: ((u: TrackedAgentUpdate) => void) | null = null;
    let released = false;
    let unsubscribed = false;

    const paseo = {
      agents: {
        subscribe(fn: (u: TrackedAgentUpdate) => void) {
          listener = fn;
          return () => {
            unsubscribed = true;
            listener = null;
          };
        },
        async list(opts: { page?: { cursor?: string }; subscribe?: Record<string, never> }) {
          if (opts.subscribe) {
            return {
              entries: [{ agent: { id: "a1", title: "Old 1", provider: "opencode/m", persistence: { sessionId: "ses_1" } } }],
              pageInfo: { hasMore: true, nextCursor: "c2" },
              subscription: {
                async release() {
                  released = true;
                },
              },
            };
          }
          return {
            entries: [{ agent: { id: "a2", title: "Old 2", provider: "opencode/m", persistence: { sessionId: "ses_2" } } }],
            pageInfo: { hasMore: false, nextCursor: null },
          };
        },
      },
    } as unknown as PaseoApi;

    const handle = registerTitleSync(
      server,
      [opencodeRenamer(async (sid, name) => void synced.push(`${sid}:${name}`))],
      { log: (m) => logs.push(m) },
    );

    await hooks.get("agent.turn.before")!({}, { paseo });
    await new Promise((r) => setTimeout(r, 10));
    const emit = listener as ((u: TrackedAgentUpdate) => void) | null;
    assert.ok(emit);

    emit({ kind: "upsert", agent: { id: "a2", title: "Updated 2", provider: "opencode/m", persistence: { sessionId: "ses_2" } } });
    await new Promise((r) => setTimeout(r, 20));

    assert.deepEqual(synced, ["ses_2:Updated 2"]);
    assert.ok(logs.some((l) => l.includes('synced opencode/m (a2) -> "Updated 2"')));

    handle.stop();
    assert.equal(unsubscribed, true);
    assert.equal(released, true);
  });
});
