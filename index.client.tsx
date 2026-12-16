import type { PluginClientContext, PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { CodexSessions } from "./client/components/sessions.tsx";
import { GuardSettings } from "./client/screens/guard-screen.tsx";
import { PolicySettings } from "./client/screens/policy-screen.tsx";
import { StyleSettings } from "./client/screens/settings-screen.tsx";

import { messages } from "./client/i18n.ts";

export default function contribute(client: PluginClientContext) {
  function View(view: PluginSidebarViewProps) {
    return <CodexSessions client={client} view={view} />;
  }
  const stopView = client.addSidebarView({ id: "sessions", title: messages.message("nav.sidebar"), Component: View });
  const stopStyle = client.addSettingsScreen({ id: "appearance", title: messages.message("nav.appearance"), icon: "Palette", Component: StyleSettings });
  const stopPolicy = client.addSettingsScreen({ id: "workspace", title: messages.message("nav.workspace"), icon: "Layers", Component: PolicySettings });
  const stopGuard = client.addSettingsScreen({ id: "guard", title: messages.message("nav.guard"), icon: "ShieldCheck", Component: GuardSettings });
  return () => {
    stopPolicy();
    stopGuard();
    stopStyle();
    stopView();
  };
}
