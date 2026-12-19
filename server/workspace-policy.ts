import type { PluginHookContext, PluginServerContext } from "@getpaseo/plugin/server";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { scratchEnsure, scratchInfo, scratchPath } from "../shared/scratch.ts";
import { duplicateMessage, duplicateWorkspace, sameNameNoticeBody, sameNameWorkspace, workspacePolicySettings, type KnownWorkspace } from "../shared/workspace-policy.ts";

type ServerPaseoApi = PluginHookContext["paseo"];

/**
 * Optionally refuses to create a second plain workspace for a directory that already has one.
 * Anything it cannot check lets the creation through: the rule must never block on its own errors.
 */
export function registerWorkspacePolicy(server: PluginServerContext, deps: { onPaseo?: (paseo: ServerPaseoApi | undefined) => void } = {}) {
  const settings = server.registerSettings(workspacePolicySettings);
  const stop = server.addHook("workspace.create.before", async ({ request }, { paseo }) => {
    const state = await settings.read();
    if (state.status !== "ready" || !state.values.blockDuplicates) return request;
    if (request.source.kind !== "directory") return request;
    let known: KnownWorkspace[] = [];
    try {
      const result = await paseo.workspaces.list({});
      known = result.entries.map((w) => ({ id: w.id, name: w.name, directory: w.workspaceDirectory ?? w.projectRootPath, kind: w.workspaceKind }));
    } catch {
      return request;
    }
    const existing = duplicateWorkspace(request.source.path, known);
    if (existing) throw new Error(duplicateMessage(existing));
    return request;
  });
  const stopAfter = server.addHook("workspace.create.after", async ({ workspace }, { paseo }) => {
    try {
      if (workspace.untrusted) return;
      const state = await settings.read();
      if (state.status !== "ready" || !state.values.notifyDuplicateNames) return;
      const result = await paseo.workspaces.list({});
      const known = result.entries.map((w) => ({ id: w.id, name: w.name, directory: w.workspaceDirectory ?? w.projectRootPath, kind: w.workspaceKind }));
      const created = known.find((w) => w.id === workspace.id);
      if (!created) return;
      const existing = sameNameWorkspace({ id: workspace.id, name: created.name }, known);
      if (!existing) return;
      await server.notifications.send({
        title: "重名的 workspace",
        body: sameNameNoticeBody(existing),
        key: `dup-name:${workspace.id}`,
        open: { type: "workspace", workspaceId: existing.id },
      });
    } catch (e) {
      console.log(`[workspace-policy] duplicate-name check failed: ${e instanceof Error ? e.message : e}`);
    }
  });

  const configured = async () => {
    const state = await settings.read();
    return scratchPath(state.status === "ready" ? state.values.scratchDir : "", homedir());
  };
  server.handle(scratchInfo, async (_input, context) => {
    deps.onPaseo?.(context?.paseo);
    return { path: await configured() };
  });
  server.handle(scratchEnsure, async () => {
    const path = await configured();
    try {
      mkdirSync(path, { recursive: true });
      return { path };
    } catch (e) {
      return { path, error: e instanceof Error ? e.message : String(e) };
    }
  });
  return () => {
    stop();
    stopAfter();
  };
}
