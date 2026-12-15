import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { codexProjects, parseCodexProjects } from "../shared/codex-projects.ts";

export function registerCodexProjects(server: PluginServerContext) {
  server.handle(codexProjects, () => {
    const home = process.env.CODEX_HOME || join(homedir(), ".codex");
    try {
      const raw = JSON.parse(readFileSync(join(home, ".codex-global-state.json"), "utf8"));
      return { projects: parseCodexProjects(raw) };
    } catch {
      return { projects: [] };
    }
  });
  return () => {};
}
