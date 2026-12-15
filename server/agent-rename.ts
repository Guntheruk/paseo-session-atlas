import { spawnProcess, type PluginServerContext } from "@getpaseo/plugin/server";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, delimiter } from "node:path";
import { agentRename, titleError } from "../shared/agent-rename.ts";
import { setThreadName, type ChildLike } from "./codex-rpc.ts";
import { renameClaudeSession } from "./claude-title.ts";
import { claudeRenamer, codexRenamer, opencodeRenameArgs, opencodeRenamer, syncProviderName } from "./rename-sync.ts";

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

function changePaseoTitle(command: string, id: string, name: string) {
  return runTool(command, ["agent", "update", id, "--name", name]);
}

export function registerAgentRename(server: PluginServerContext, codexCommand: () => Promise<string | null>) {
  server.handle(agentRename, async ({ id, name, provider, sessionId }) => {
    const invalid = titleError(name);
    if (invalid) return { ok: false, error: invalid };
    const command = findPaseo(homedir(), process.env.PATH ?? "", { exists: (p) => existsSync(p) });
    if (!command) return { ok: false, error: "找不到 paseo 命令行工具" };
    const paseo = await changePaseoTitle(command, id, name.trim());
    if (!paseo.ok) return paseo;
    const sync = await syncProviderName({ provider, sessionId, name: name.trim() }, [
      claudeRenamer(async (sessionId, title) => renameClaudeSession(sessionId, title)),
      opencodeRenamer(async (sessionId, title) => {
        const command = findTool("opencode", homedir(), process.env.PATH ?? "", { exists: (p) => existsSync(p) });
        if (!command) throw new Error("找不到 opencode 命令行工具");
        const done = await runTool(command, opencodeRenameArgs(sessionId, title));
        if (!done.ok) throw new Error(done.error);
      }),
      codexRenamer(async (threadId, title) => {
        const codex = await codexCommand();
        if (!codex) throw new Error("找不到 codex 命令行工具");
        await setThreadName(codex, threadId, title, (cmd, args) => spawnProcess(cmd, args, { stdio: "pipe", env: process.env }) as unknown as ChildLike);
      }),
    ]);
    if (sync.status === "synced") return { ok: true, sync: "synced" as const };
    return { ok: true, sync: sync.status, syncNote: sync.status === "failed" ? sync.error : sync.reason };
  });
  return () => {};
}
