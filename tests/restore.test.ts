import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { restoreAgent, RestoreError } from "../client/model/restore.ts";

interface MockSetup {
  agent?: {
    workspaceId?: string | null;
    cwd?: string | null;
    archivedAt?: string | null;
    refreshResult?: { agent?: { id: string } } | null;
    reloadResult?: { agent: { id: string } } | null;
    archivedAfterReload?: string | null;
  };
  workspaceRefresh?: unknown;
  openResult?: { id: string };
}

function makeClient(setup: MockSetup) {
  const calls: string[] = [];
  const a = setup.agent ?? {};
  const agentRef = {
    workspaceId: a.workspaceId ?? "ws-1",
    cwd: a.cwd ?? "/work/proj",
    archivedAt: (a.archivedAt ?? "2026-12-01T00:00:00Z") as string | null,
    async refresh() {
      calls.push("agent.refresh");
      return a.refreshResult === undefined ? { agent: { id: "ag-1" } } : a.refreshResult;
    },
    async reload() {
      calls.push("agent.reload");
      this.archivedAt = a.archivedAfterReload === undefined ? null : a.archivedAfterReload;
      return a.reloadResult === undefined ? { agent: { id: "ag-1" } } : a.reloadResult;
    },
  };
  const client = {
    agents: {
      ref(id: string) {
        calls.push(`agents.ref:${id}`);
        return agentRef;
      },
    },
    workspaces: {
      ref(id: string) {
        calls.push(`workspaces.ref:${id}`);
        return {
          async refresh() {
            calls.push("workspace.refresh");
            return setup.workspaceRefresh === undefined ? { id } : setup.workspaceRefresh;
          },
        };
      },
      async open(cwd: string) {
        calls.push(`workspaces.open:${cwd}`);
        return setup.openResult ?? { id: "ws-1" };
      },
    },
  };
  return { client: client as unknown as Parameters<typeof restoreAgent>[0], calls };
}

describe("restoreAgent", () => {
  test("reloads an archived agent when its workspace is still active", async () => {
    const { client, calls } = makeClient({});
    await restoreAgent(client, "ag-1");
    assert.deepEqual(calls, ["agents.ref:ag-1", "agent.refresh", "workspaces.ref:ws-1", "workspace.refresh", "agent.reload"]);
  });

  test("reopens the workspace from cwd when the workspace is missing, then reloads", async () => {
    const { client, calls } = makeClient({ workspaceRefresh: null, openResult: { id: "ws-1" } });
    await restoreAgent(client, "ag-1");
    assert.deepEqual(calls, [
      "agents.ref:ag-1",
      "agent.refresh",
      "workspaces.ref:ws-1",
      "workspace.refresh",
      "workspaces.open:/work/proj",
      "agent.reload",
    ]);
  });

  test("throws when the agent cannot be found or has no workspaceId", async () => {
    const missing = makeClient({ agent: { refreshResult: null } });
    await assert.rejects(() => restoreAgent(missing.client, "ag-1"), RestoreError);

    const noWs = makeClient({ agent: { workspaceId: "" } });
    await assert.rejects(() => restoreAgent(noWs.client, "ag-1"), RestoreError);
  });

  test("throws when the workspace is missing and the agent has no cwd", async () => {
    const { client } = makeClient({ workspaceRefresh: null, agent: { cwd: "" } });
    await assert.rejects(() => restoreAgent(client, "ag-1"), /没有记录工作目录/);
  });

  test("throws when reopening the directory returns a different workspace", async () => {
    const { client } = makeClient({ workspaceRefresh: null, openResult: { id: "ws-other" } });
    await assert.rejects(() => restoreAgent(client, "ag-1"), /原 workspace 已被归档/);
  });

  test("throws when reload fails or leaves the agent archived", async () => {
    const nullReload = makeClient({ agent: { reloadResult: null } });
    await assert.rejects(() => restoreAgent(nullReload.client, "ag-1"), /恢复失败/);

    const stillArchived = makeClient({ agent: { archivedAfterReload: "2026-12-01T00:00:00Z" } });
    await assert.rejects(() => restoreAgent(stillArchived.client, "ag-1"), /恢复失败/);
  });
});
