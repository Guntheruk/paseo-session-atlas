import { spawnProcess, type PluginServerContext } from "@getpaseo/plugin/server";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { guardSettings } from "../shared/guard.ts";
import { unarchiveThreads, type ChildLike } from "./codex-rpc.ts";
import { decide, findCodex, isCodexProvider, type FsApi } from "./guard-logic.ts";
import { Restorer } from "./restorer.ts";

const fs: FsApi = {
  exists: (path) => existsSync(path),
  list: (path) => {
    try {
      return readdirSync(path);
    } catch {
      return [];
    }
  },
};

export function registerGuard(server: PluginServerContext) {
  const settings = server.registerSettings(guardSettings);

  const restorer = new Restorer(async (ids) => {
    const state = await settings.read();
    if (state.status !== "ready" || !state.values.enabled) return;
    const command = findCodex(state.values.codexPath, homedir(), fs);
    if (!command) {
      console.log("[archive-guard] cannot restore: no codex binary found. Set its path in the plugin settings.");
      return;
    }
    const results = await unarchiveThreads(
      command,
      ids,
      (cmd, args) => spawnProcess(cmd, args, { stdio: "pipe", env: process.env }) as unknown as ChildLike,
    );
    for (const r of results) {
      // "not archived" is the expected answer once an earlier pass has already restored the thread.
      console.log(`[archive-guard] thread ${r.threadId.slice(0, 8)}: ${r.ok ? "restored" : `no change (${r.error})`}`);
    }
  });

  const stop = server.addHook("agent.archive.after", async ({ agent }, { paseo }) => {
    const state = await settings.read();
    if (state.status !== "ready" || !state.values.enabled) return;
    if (!isCodexProvider(agent.provider)) return;
    let labels: Record<string, string> = {};
    let sessionId: string | null = null;
    try {
      const snapshot = (await paseo.agents.ref(agent.id).refresh())?.agent;
      labels = { ...(snapshot?.labels ?? {}) };
      sessionId = snapshot?.persistence?.sessionId ?? null;
    } catch (e) {
      console.log(`[archive-guard] could not read agent ${agent.id.slice(0, 8)}: ${e instanceof Error ? e.message : e}`);
      return;
    }
    const decision = decide({ provider: agent.provider, labels, sessionId }, state.values);
    if (!decision.restore) {
      console.log(`[archive-guard] left agent ${agent.id.slice(0, 8)} alone: ${decision.reason}`);
      return;
    }
    console.log(`[archive-guard] agent ${agent.id.slice(0, 8)} was archived in Paseo; restoring Codex thread ${decision.threadId.slice(0, 8)}`);
    restorer.add(decision.threadId);
  });

  return {
    stop: () => {
      stop();
      restorer.dispose();
    },
    /** The codex binary the guard would use: the configured path, else the first one found. */
    async codexCommand(): Promise<string | null> {
      const state = await settings.read();
      return findCodex(state.status === "ready" ? state.values.codexPath : "", homedir(), fs);
    },
  };
}
