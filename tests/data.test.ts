import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadSessionDataWith, pingHost, type PaseoDataClient } from "../client/model/data-loader.ts";
import { codexProjects } from "../shared/codex-projects.ts";
import { scratchInfo } from "../shared/scratch.ts";

function makeRpc(responses: { projects?: Array<{ name: string; roots: string[] }>; scratch?: string; fail?: boolean } = {}) {
  const calls: unknown[] = [];
  const client = {
    async rpc(def: unknown) {
      calls.push(def);
      if (responses.fail) throw new Error("rpc down");
      if (def === codexProjects) return { projects: responses.projects ?? [{ name: "P", roots: ["/p"] }] };
      if (def === scratchInfo) return { path: responses.scratch ?? "/scratch" };
      throw new Error("unexpected rpc");
    },
  };
  return { client: client as unknown as Parameters<typeof pingHost>[0], calls };
}

describe("pingHost", () => {
  test("measures round trip and swallows RPC errors", async () => {
    const ok = makeRpc();
    assert.equal(typeof (await pingHost(ok.client)), "number");
    assert.equal(ok.calls.length, 1);

    const err = makeRpc({ fail: true });
    assert.equal(typeof (await pingHost(err.client)), "number");
  });
});

describe("loadSessionData", () => {
  test("paginates agents, guards against repeating cursors, emits onPartial early, and records timings", async () => {
    let releaseFull!: () => void;
    const fullGate = new Promise<void>((r) => {
      releaseFull = r;
    });

    const paseo: PaseoDataClient = {
      workspaces: {
        async list() {
          return {
            entries: [
              { id: "w1", projectDisplayName: "Proj", projectRootPath: "/p", workspaceDirectory: "/p", name: "Proj", workspaceKind: "directory" },
            ],
          };
        },
      },
      agents: {
        async list({ filter, page }) {
          if (!filter.includeArchived) {
            return { entries: [{ agent: { id: "active-1", title: "A" } }], pageInfo: { hasMore: false } };
          }
          await fullGate;
          if (!page.cursor) {
            return { entries: [{ agent: { id: "active-1", title: "A" } }], pageInfo: { hasMore: true, nextCursor: "c1" } };
          }
          if (page.cursor === "c1") {
            // Repeating cursor should break instead of looping forever
            return { entries: [{ agent: { id: "arch-2", title: "B" } }], pageInfo: { hasMore: true, nextCursor: "c1" } };
          }
          return { entries: [], pageInfo: { hasMore: false } };
        },
      },
    };

    const { client } = makeRpc();
    const partials: string[][] = [];
    const timings: string[] = [];
    const ac = new AbortController();

    const promise = loadSessionDataWith(client, paseo, ac.signal, {
      onPartial: (d) => {
        partials.push(d.agents.map((a) => a.id));
        releaseFull();
      },
      onTiming: (step) => timings.push(step),
    });

    const result = await promise;
    assert.ok(result);
    assert.deepEqual(partials, [["active-1"]]);
    assert.deepEqual(
      result.agents.map((a) => a.id),
      ["active-1", "arch-2"],
    );
    assert.equal(result.workspaces.length, 1);
    assert.equal(result.scratch, "/scratch");
    assert.ok(timings.includes("活动会话"));
    assert.ok(timings.includes("全部会话"));
    assert.ok(timings.includes("workspace"));
    assert.ok(timings.includes("项目清单"));
  });

  test("reuses statics without calling RPC and degrades cleanly when workspaces fail", async () => {
    const paseo: PaseoDataClient = {
      workspaces: {
        async list() {
          throw new Error("ws fail");
        },
      },
      agents: {
        async list() {
          return { entries: [{ agent: { id: "a1" } }], pageInfo: { hasMore: false } };
        },
      },
    };
    const { client, calls } = makeRpc();
    const result = await loadSessionDataWith(client, paseo, new AbortController().signal, {
      statics: { known: [{ name: "Cached", roots: ["/c"] }], scratch: "/s" },
    });
    assert.ok(result);
    assert.equal(calls.length, 0);
    assert.deepEqual(result.workspaces, []);
    assert.equal(result.known[0].name, "Cached");
  });

  test("returns null when aborted", async () => {
    const ac = new AbortController();
    const paseo: PaseoDataClient = {
      workspaces: { async list() { return { entries: [] }; } },
      agents: {
        async list() {
          ac.abort();
          return { entries: [], pageInfo: { hasMore: false } };
        },
      },
    };
    const { client } = makeRpc({ fail: true });
    const result = await loadSessionDataWith(client, paseo, ac.signal);
    assert.equal(result, null);
  });
});
