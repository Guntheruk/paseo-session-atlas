import type { PluginServerContext } from "@getpaseo/plugin/server";
import { organizationSettings } from "../shared/organization.ts";
import { registrySettings } from "../shared/registry.ts";

/**
 * Registers the host-wide document that holds how the list is organized, so every client of this
 * host reads and writes the same one. Nothing else runs on the server for it.
 */
export function registerOrganization(server: PluginServerContext) {
  server.registerSettings(organizationSettings);
  server.registerSettings(registrySettings);
  return () => {};
}
