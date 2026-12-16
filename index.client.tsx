import type { PluginClientContext, PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { CodexSessions } from "./client/components/sessions.tsx";
import { GuardSettings } from "./client/screens/guard-screen.tsx";
import { PolicySettings } from "./client/screens/policy-screen.tsx";
import { StyleSettings } from "./client/screens/settings-screen.tsx";

export default function contribute(client: PluginClientContext) {
  function View(view: PluginSidebarViewProps) {
    return <CodexSessions client={client} view={view} />;
  }
  const stopView = client.addSidebarView({ id: "sessions", title: "Session Atlas", Component: View });
  const stopStyle = client.addSettingsScreen({ id: "appearance", title: "外观", icon: "Palette", Component: StyleSettings });
  const stopPolicy = client.addSettingsScreen({ id: "workspace", title: "新建 workspace", icon: "Layers", Component: PolicySettings });
  const stopGuard = client.addSettingsScreen({ id: "guard", title: "归档守护", icon: "ShieldCheck", Component: GuardSettings });
  return () => {
    stopPolicy();
    stopGuard();
    stopStyle();
    stopView();
  };
}
