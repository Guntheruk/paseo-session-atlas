import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { registerCodexProjects } from "../server/codex-projects.ts";
import { registerGuard } from "../server/guard.ts";
import { registerOrganization } from "../server/organization.ts";
import { registerWorkspacePolicy } from "../server/workspace-policy.ts";
import { codexProjects } from "../shared/codex-projects.ts";
import { scratchEnsure, scratchInfo } from "../shared/scratch.ts";

interface FakeServerOptions {
  settingsValues?: Record<string, unknown>;
  settingsStatus?: "ready" | "error";
}

function makeFakeServer(options: FakeServerOptions = {}) {
  const registeredSettings: string[] = [];
  const hooks = new Map<string, (...args: unknown[]) => unknown>();
  const handlers = new Map<unknown, (...args: unknown[]) => unknown>();
  const notifications: unknown[] = [];
  const stoppedHooks: string[] = [];

  const server = {
    registerSettings(def: { id: string }) {
      registeredSettings.push(def.id);
      return {
        async read() {
          if (options.settingsStatus === "error") return { status: "error" as const };
          return { status: "ready" as const, values: options.settingsValues ?? {} };
        },
      };
    },
    addHook(name: string, fn: (...args: unknown[]) => unknown) {
      hooks.set(name, fn);
      return () => {
        stoppedHooks.push(name);
      };
    },
    handle(def: unknown, fn: (...args: unknown[]) => unknown) {
      handlers.set(def, fn);
    },
    notifications: {
      async send(payload: unknown) {
        notifications.push(payload);
      },
    },
  };

  return {
    server: server as unknown as PluginServerContext,
    registeredSettings,
    hooks,
    handlers,
    notifications,
    stoppedHooks,
  };
}

describe("registerOrganization", () => {
  test("registers both host-wide settings documents", () => {
    const fake = makeFakeServer();
    const stop = registerOrganization(fake.server);
    assert.deepEqual(fake.registeredSettings, ["organization", "registry"]);
    stop();
  });
});

describe("registerCodexProjects", () => {
  test("reads projects from CODEX_HOME/.codex-global-state.json and falls back on missing file", async () => {
    const prev = process.env.CODEX_HOME;
    const dir = mkdtempSync(join(tmpdir(), "codex-proj-"));
    try {
      process.env.CODEX_HOME = dir;
      const fake = makeFakeServer();
      registerCodexProjects(fake.server);
      const handler = fake.handlers.get(codexProjects);
      assert.ok(handler);

      // Missing state file falls back to empty list
      assert.deepEqual(await handler({}), { projects: [] });

      // Valid state file returns parsed projects
      writeFileSync(
        join(dir, ".codex-global-state.json"),
        JSON.stringify({
          "local-projects": {
            p1: { name: "Alpha", rootPaths: ["/work/alpha"] },
            p2: { name: "beta", rootPaths: ["/work/beta"] },
          },
        }),
      );
      const result = (await handler({})) as { projects: Array<{ name: string; roots: string[] }> };
      assert.deepEqual(
        result.projects.map((p) => p.name),
        ["Alpha", "beta"],
      );
    } finally {
      if (prev === undefined) delete process.env.CODEX_HOME;
      else process.env.CODEX_HOME = prev;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("registerWorkspacePolicy", () => {
  test("blocks duplicate plain workspaces only when blockDuplicates is enabled", async () => {
    const existing = [
      { id: "w1", name: "Proj", workspaceDirectory: "/work/proj", projectRootPath: "/work/proj", workspaceKind: "directory" },
    ];
    const paseo = { workspaces: { list: async () => ({ entries: existing }) } };
    const req = { source: { kind: "directory", path: "/work/proj" } };

    const off = makeFakeServer({ settingsValues: { blockDuplicates: false, scratchDir: "" } });
    registerWorkspacePolicy(off.server);
    const beforeOff = off.hooks.get("workspace.create.before")!;
    assert.equal(await beforeOff({ request: req }, { paseo }), req);

    const on = makeFakeServer({ settingsValues: { blockDuplicates: true, scratchDir: "" } });
    registerWorkspacePolicy(on.server);
    const beforeOn = on.hooks.get("workspace.create.before")!;
    await assert.rejects(() => beforeOn({ request: req }, { paseo }) as Promise<unknown>, /Proj/);

    // Non-directory requests are never blocked
    const worktreeReq = { source: { kind: "worktree", path: "/work/proj" } };
    assert.equal(await beforeOn({ request: worktreeReq }, { paseo }), worktreeReq);

    // Errors while listing workspaces never block creation
    const failingPaseo = { workspaces: { list: async () => { throw new Error("boom"); } } };
    assert.equal(await beforeOn({ request: req }, { paseo: failingPaseo }), req);
  });

  test("notifies on duplicate workspace names only when notifyDuplicateNames is enabled, without mutating metadata", async () => {
    const metadataCalls: Array<{ id: string; data: unknown }> = [];
    const paseo = {
      workspaces: {
        list: async () => ({
          entries: [
            { id: "w1", name: "Proj", workspaceDirectory: "/work/proj", projectRootPath: "/work/proj", workspaceKind: "directory" },
            { id: "w2", name: "Proj", workspaceDirectory: "/work/proj", projectRootPath: "/work/proj", workspaceKind: "directory" },
            { id: "w3", name: "feat-branch", workspaceDirectory: "/work/proj-wt", projectRootPath: "/work/proj", workspaceKind: "worktree" },
          ],
        }),
        ref: (id: string) => ({
          setMetadata: async (data: unknown) => {
            metadataCalls.push({ id, data });
          },
        }),
      },
    };

    // Default (off): never notifies or writes duplicate metadata
    const off = makeFakeServer({ settingsValues: { blockDuplicates: false, notifyDuplicateNames: false, scratchDir: "" } });
    registerWorkspacePolicy(off.server);
    await off.hooks.get("workspace.create.after")!({ workspace: { id: "w2", untrusted: false } }, { paseo });
    assert.equal(off.notifications.length, 0);
    assert.equal(metadataCalls.length, 0);

    // Enabled: notifies when another workspace has the same name, skips untrusted & unique names
    const on = makeFakeServer({ settingsValues: { blockDuplicates: false, notifyDuplicateNames: true, scratchDir: "" } });
    const stop = registerWorkspacePolicy(on.server);
    const after = on.hooks.get("workspace.create.after")!;

    await after({ workspace: { id: "w2", untrusted: true } }, { paseo });
    assert.equal(on.notifications.length, 0);

    await after({ workspace: { id: "w3", untrusted: false } }, { paseo });
    assert.equal(on.notifications.length, 0);

    await after({ workspace: { id: "w2", untrusted: false } }, { paseo });
    assert.equal(on.notifications.length, 1);
    assert.equal(metadataCalls.length, 0);

    stop();
    assert.deepEqual(on.stoppedHooks, ["workspace.create.before", "workspace.create.after"]);
  });

  test("scratchInfo and scratchEnsure resolve and create the configured scratch directory", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scratch-test-"));
    const target = join(dir, "nested", "scratch");
    try {
      const fake = makeFakeServer({ settingsValues: { blockDuplicates: false, scratchDir: target } });
      registerWorkspacePolicy(fake.server);

      const info = await fake.handlers.get(scratchInfo)!({});
      assert.deepEqual(info, { path: target });
      assert.equal(existsSync(target), false);

      const ensured = await fake.handlers.get(scratchEnsure)!({});
      assert.deepEqual(ensured, { path: target });
      assert.equal(existsSync(target), true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("registerGuard", () => {
  test("ignores non-codex or disabled guard, and exposes codexCommand and stop", async () => {
    const fake = makeFakeServer({
      settingsValues: { enabled: false, scope: "all", codexPath: "/custom/codex" },
    });
    const guard = registerGuard(fake.server);
    assert.equal(await guard.codexCommand(), "/custom/codex");

    const after = fake.hooks.get("agent.archive.after")!;
    let refreshed = false;
    const paseo = {
      agents: {
        ref: () => ({
          refresh: async () => {
            refreshed = true;
            return { agent: { labels: {}, persistence: { sessionId: "s1" } } };
          },
        }),
      },
    };
    await after({ agent: { id: "a1", provider: "codex" } }, { paseo });
    assert.equal(refreshed, false);

    // Enabled but non-codex provider should also skip refresh
    const enabledFake = makeFakeServer({
      settingsValues: { enabled: true, scope: "imported", codexPath: "/custom/codex" },
    });
    const guard2 = registerGuard(enabledFake.server);
    const after2 = enabledFake.hooks.get("agent.archive.after")!;
    await after2({ agent: { id: "a2", provider: "claude" } }, { paseo });
    assert.equal(refreshed, false);

    // Enabled + codex + imported scope with no labels -> refreshes and leaves alone
    await after2({ agent: { id: "a3", provider: "codex/gpt-5" } }, { paseo });
    assert.equal(refreshed, true);

    guard.stop();
    guard2.stop();
    assert.deepEqual(fake.stoppedHooks, ["agent.archive.after"]);
  });
});
