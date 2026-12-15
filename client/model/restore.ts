import type { getPaseoClient } from "@getpaseo/plugin/client";

type Client = ReturnType<typeof getPaseoClient>;

export class RestoreError extends Error {}

/**
 * Brings a Paseo-archived agent back. Closing a tab archives the agent, and the SDK can reload it
 * but cannot restore a workspace by ID, so a missing workspace is reopened from its directory.
 */
export async function restoreAgent(client: Client, id: string): Promise<void> {
  const agent = client.agents.ref(id);
  const before = await agent.refresh();
  const workspaceId = agent.workspaceId;
  const cwd = agent.cwd;
  if (!before?.agent || before.agent.id !== id || !workspaceId) {
    throw new RestoreError("找不到该会话的原 workspace");
  }
  const workspace = await client.workspaces.ref(workspaceId).refresh();
  if (!workspace) {
    if (!cwd) throw new RestoreError("会话没有记录工作目录，无法恢复");
    const reopened = await client.workspaces.open(cwd);
    if (reopened.id !== workspaceId) {
      throw new RestoreError("原 workspace 已被归档，请先在 Paseo 的历史里恢复它");
    }
  }
  const result = await agent.reload();
  if (!result || result.agent.id !== id || agent.archivedAt) {
    throw new RestoreError("恢复失败");
  }
}
