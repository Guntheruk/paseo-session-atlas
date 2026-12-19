import type { PluginClientContext, PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { CodexSessions } from "./client/components/sessions.tsx";
import { GuardSettings } from "./client/screens/guard-screen.tsx";
import { PolicySettings } from "./client/screens/policy-screen.tsx";
import { StyleSettings } from "./client/screens/settings-screen.tsx";
import { createReservoirSettings } from "./client/screens/reservoir-screen.tsx";
import { createColdViewerScreen } from "./client/screens/cold-viewer-screen.tsx";

import { label } from "./client/i18n.ts";

export default function contribute(client: PluginClientContext) {
  function View(view: PluginSidebarViewProps) {
    return <CodexSessions client={client} view={view} />;
  }
  const stopView = client.addSidebarView({ id: "sessions", title: label("nav.sidebar"), Component: View });
  const stopColdViewer = client.addScreen({ id: "cold-viewer", title: label("nav.coldViewer"), Component: createColdViewerScreen(client) });
  const stopStyle = client.addSettingsScreen({ id: "appearance", title: label("nav.appearance"), icon: "Palette", Component: StyleSettings });
  const stopPolicy = client.addSettingsScreen({ id: "workspace", title: label("nav.workspace"), icon: "Layers", Component: PolicySettings });
  const stopGuard = client.addSettingsScreen({ id: "guard", title: label("nav.guard"), icon: "ShieldCheck", Component: GuardSettings });
  const stopReservoir = client.addSettingsScreen({ id: "reservoir", title: label("nav.reservoir"), icon: "Database", Component: createReservoirSettings(client) });
  return () => {
    stopReservoir();
    stopPolicy();
    stopGuard();
    stopStyle();
    stopColdViewer();
    stopView();
  };
}
