import type { PluginServerContext } from "@getpaseo/plugin/server";
import { registerGuard } from "./server/guard.ts";
import { registerAgentRename } from "./server/agent-rename.ts";
import { registerCodexProjects } from "./server/codex-projects.ts";
import { registerWorkspacePolicy } from "./server/workspace-policy.ts";
import { registerOrganization } from "./server/organization.ts";
import { registerCodexImport } from "./server/codex-import.ts";

export default function contribute(server: PluginServerContext) {
  const stopOrganization = registerOrganization(server);
  const stopProjects = registerCodexProjects(server);
  const stopPolicy = registerWorkspacePolicy(server);
  const guard = registerGuard(server);
  const stopImport = registerCodexImport(server, () => guard.codexCommand());
  const stopRename = registerAgentRename(server, () => guard.codexCommand());
  return () => {
    stopRename();
    stopPolicy();
    guard.stop();
    stopImport();
    stopProjects();
    stopOrganization();
  };
}
