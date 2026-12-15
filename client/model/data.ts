import { getPaseoClient, type PluginClientContext } from "@getpaseo/plugin/client";
import { loadSessionDataWith, type LoadOptions, type PaseoDataClient } from "./data-loader.ts";
import type { SessionData } from "./session-data.ts";

export { pingHost, type LoadOptions, type PaseoDataClient, type Statics } from "./data-loader.ts";
export { resolveSessions, type SessionData } from "./session-data.ts";

export function loadSessionData(client: PluginClientContext, hostId: string, signal: AbortSignal, options: LoadOptions = {}): Promise<SessionData | null> {
  return loadSessionDataWith(client, getPaseoClient(hostId) as unknown as PaseoDataClient, signal, options);
}
