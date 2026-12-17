import { spawnProcess, type PluginServerContext } from "@getpaseo/plugin/server";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, delimiter } from "node:path";
import { agentRename, titleError } from "../shared/agent-rename.ts";
import { setThreadName, type ChildLike } from "./codex-rpc.ts";
import { renameClaudeSession } from "./claude-title.ts";
import { claudeRenamer, codexRenamer, opencodeRenameArgs, opencodeRenamer, syncProviderName, type ProviderRenamer } from "./rename-sync.ts";

export interface FsLike {
  exists(path: string): boolean;
}

/** Where the `paseo` command line tool usually lives; the daemon's own PATH is often shorter than a shell's. */
export function paseoCandidates(home: string, pathEnv: string): string[] {
  const fromPath = pathEnv.split(delimiter).filter(Boolean).map((dir) => join(dir, "paseo"));
  return [join(home, ".local/bin/paseo"), "/opt/homebrew/bin/paseo", "/usr/local/bin/paseo", ...fromPath];
}

export function findTool(name: string, home: string, pathEnv: string, fs: FsLike): string | null {
  const fromPath = pathEnv.split(delimiter).filter(Boolean).map((dir) => join(dir, name));
  return [join(home, ".local/bin", name), `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`, ...fromPath].find((p) => fs.exists(p)) ?? null;
}

export function findPaseo(home: string, pathEnv: string, fs: FsLike): string | null {
  return paseoCandidates(home, pathEnv).find((p) => fs.exists(p)) ?? null;
}

export type Child = {
  stderr?: NodeJS.ReadableStream | null;
  on(event: "exit" | "error", listener: (...args: unknown[]) => void): unknown;
  kill(signal?: NodeJS.Signals): unknown;
};

const TIMEOUT_MS = 15_000;

export type Spawn = (command: string, args: string[]) => Child;

const realSpawn: Spawn = (command, args) => spawnProcess(command, args, { stdio: "pipe", env: process.env }) as unknown as Child;

export function runTool(command: string, args: string[], spawn: Spawn = realSpawn, timeoutMs = TIMEOUT_MS): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    let stderr = "";
    const child = spawn(command, args);
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve({ ok: false, error: "改名超时" });
    }, timeoutMs);
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ ok: false, error: e instanceof Error ? e.message : String(e) });
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? { ok: true } : { ok: false, error: stderr.trim().slice(0, 200) || `命令退出码 ${String(code)}` });
    });
  });
}

export interface ProviderRenamerDeps {
  findTool?: (name: string) => string | null;
  runTool?: (command: string, args: string[]) => Promise<{ ok: boolean; error?: string }>;
  renameClaude?: (sessionId: string, title: string) => Promise<void>;
  setCodexName?: (codex: string, threadId: string, title: string) => Promise<void>;
}

/** Builds the shared registry of coding-agent rename adapters (Claude Code, OpenCode, Codex). */
export function createProviderRenamers(codexCommand: () => Promise<string | null>, deps: ProviderRenamerDeps = {}): ProviderRenamer[] {
  const locateTool = deps.findTool ?? ((name: string) => findTool(name, homedir(), process.env.PATH ?? "", { exists: (p) => existsSync(p) }));
  const execTool = deps.runTool ?? ((command: string, args: string[]) => runTool(command, args));
  const renameClaude = deps.renameClaude ?? (async (sessionId: string, title: string) => renameClaudeSession(sessionId, title));
  const renameCodex =
    deps.setCodexName ??
    ((codex: string, threadId: string, title: string) =>
      setThreadName(codex, threadId, title, (cmd, args) => spawnProcess(cmd, args, { stdio: "pipe", env: process.env }) as unknown as ChildLike));

  return [
    claudeRenamer(renameClaude),
    opencodeRenamer(async (sid, title) => {
      const tool = locateTool("opencode");
      if (!tool) throw new Error("找不到 opencode 命令行工具");
      const done = await execTool(tool, opencodeRenameArgs(sid, title));
      if (!done.ok) throw new Error(done.error);
    }),
    codexRenamer(async (threadId, title) => {
      const codex = await codexCommand();
      if (!codex) throw new Error("找不到 codex 命令行工具");
      await renameCodex(codex, threadId, title);
    }),
  ];
}

export interface AgentRenameDeps extends ProviderRenamerDeps {
  findPaseo?: () => string | null;
  renamers?: readonly ProviderRenamer[];
  /** Called right before updating Paseo so a background title watcher can skip the duplicate echo. */
  onBeforePaseoRename?: (id: string, title: string) => void;
}

export function registerAgentRename(server: PluginServerContext, codexCommand: () => Promise<string | null>, deps: AgentRenameDeps = {}) {
  const locatePaseo = deps.findPaseo ?? (() => findPaseo(homedir(), process.env.PATH ?? "", { exists: (p) => existsSync(p) }));
  const execTool = deps.runTool ?? ((command: string, args: string[]) => runTool(command, args));
  const renamers = deps.renamers ?? createProviderRenamers(codexCommand, deps);

  server.handle(agentRename, async ({ id, name, provider, sessionId }) => {
    const invalid = titleError(name);
    if (invalid) return { ok: false, error: invalid };
    const command = locatePaseo();
    if (!command) return { ok: false, error: "找不到 paseo 命令行工具" };
    const trimmed = name.trim();
    deps.onBeforePaseoRename?.(id, trimmed);
    const paseo = await execTool(command, ["agent", "update", id, "--name", trimmed]);
    if (!paseo.ok) return paseo;
    const sync = await syncProviderName({ provider, sessionId, name: trimmed }, renamers);
    if (sync.status === "synced") return { ok: true, sync: "synced" as const };
    return { ok: true, sync: sync.status, syncNote: sync.status === "failed" ? sync.error : sync.reason };
  });
  return () => {};
}
