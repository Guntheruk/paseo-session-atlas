import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { USER_KINDS, type CodexThread } from "../shared/codex-import.ts";
import { trimMessageContent, type ColdMessage, type ColdSessionSummary } from "../shared/reservoir.ts";

export interface LocalStoreFs {
  exists(path: string): boolean;
  list(dir: string): string[];
  isDir(path: string): boolean;
  readText(path: string): string;
}

export const defaultLocalFs: LocalStoreFs = {
  exists: (p) => existsSync(p),
  list: (d) => {
    try {
      return readdirSync(d);
    } catch {
      return [];
    }
  },
  isDir: (p) => {
    try {
      return statSync(p).isDirectory();
    } catch {
      return false;
    }
  },
  readText: (p) => readFileSync(p, "utf8"),
};

/** Recursively finds the first file whose name matches `match` under `root` (bounded depth). */
function findFile(root: string, match: (name: string) => boolean, fs: LocalStoreFs, maxDepth = 4): string | null {
  if (!fs.exists(root)) return null;
  const walk = (dir: string, depth: number): string | null => {
    for (const entry of fs.list(dir)) {
      const full = join(dir, entry);
      if (match(entry) && !fs.isDir(full)) return full;
      if (depth < maxDepth && fs.isDir(full)) {
        const hit = walk(full, depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  };
  return walk(root, 0);
}

export function findCodexRollout(codexHome: string, threadId: string, fs: LocalStoreFs = defaultLocalFs): string | null {
  if (!threadId || threadId.includes("/") || threadId.includes("..")) return null;
  const suffix = `${threadId}.jsonl`;
  return (
    findFile(join(codexHome, "sessions"), (n) => n.endsWith(suffix), fs, 4) ??
    findFile(join(codexHome, "archived_sessions"), (n) => n.endsWith(suffix), fs, 4)
  );
}

export function findClaudeJsonl(claudeHome: string, sessionId: string, fs: LocalStoreFs = defaultLocalFs): string | null {
  if (!sessionId || sessionId.includes("/") || sessionId.includes("..")) return null;
  return findFile(join(claudeHome, "projects"), (n) => n === `${sessionId}.jsonl`, fs, 3);
}

/** Verifies whether a provider's native session exists on THIS machine (used for Scenario 1 vs Scenario 2). */
export function localSessionExists(
  agent: string,
  nativeId: string,
  homes: { codexHome: string; claudeHome: string; opencodeHome: string; copilotHome: string },
  fs: LocalStoreFs = defaultLocalFs,
): boolean {
  if (!nativeId || nativeId.includes("/") || nativeId.includes("..")) return false;
  if (agent === "codex") return findCodexRollout(homes.codexHome, nativeId, fs) !== null;
  if (agent === "claude") return findClaudeJsonl(homes.claudeHome, nativeId, fs) !== null;
  if (agent === "opencode") {
    if (findFile(join(homes.opencodeHome, "storage", "session"), (n) => n === `${nativeId}.json`, fs, 3)) return true;
    return fs.exists(join(homes.opencodeHome, "opencode.db"));
  }
  if (agent === "copilot") return fs.exists(join(homes.copilotHome, "session-state", nativeId));
  return false;
}

/** Parses user and assistant text turns from a Codex rollout JSONL file (strictly read-only). */
export function parseCodexRolloutMessages(jsonl: string): ColdMessage[] {
  const out: ColdMessage[] = [];
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line) as {
        timestamp?: string;
        type?: string;
        payload?: {
          type?: string;
          role?: string;
          content?: Array<{ type?: string; text?: string }>;
        };
      };
      if (rec.type !== "response_item" || rec.payload?.type !== "message") continue;
      const role = rec.payload.role;
      if (role !== "user" && role !== "assistant") continue;
      const text = (rec.payload.content ?? [])
        .map((c) => (typeof c.text === "string" ? c.text : ""))
        .filter(Boolean)
        .join("\n")
        .trim();
      if (!text) continue;
      const trimmed = trimMessageContent(text, 4000);
      const ts = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
      out.push({
        ordinal: out.length,
        role,
        content: trimmed.content,
        ...(Number.isFinite(ts) ? { timestamp: ts } : {}),
        ...(trimmed.truncated ? { truncated: true } : {}),
      });
    } catch {
      // skip malformed JSONL line
    }
  }
  return out;
}

/** Converts Codex threads into ColdSessionSummary rows for zero-dependency native mode. */
export function searchNativeCodex(
  threads: readonly CodexThread[],
  input: { query: string; limit: number; project?: string },
): { items: ColdSessionSummary[]; total: number } {
  const q = input.query.trim().toLowerCase();
  const matched = threads.filter((t) => {
    if (!USER_KINDS.includes(t.kind)) return false;
    if (input.project && t.project !== input.project && t.group !== input.project) return false;
    if (q && !`${t.name}\n${t.project}\n${t.group}\n${t.cwd}\n${t.id}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const items: ColdSessionSummary[] = matched.slice(0, input.limit).map((t) => ({
    id: `codex:${t.id}`,
    nativeId: t.id,
    title: t.name,
    agent: "codex",
    project: t.group || t.project,
    cwd: t.cwd,
    mappedCwd: t.mappedCwd,
    machine: "local",
    localSource: true,
    startedAt: 0,
    endedAt: t.recencyMs,
    messageCount: 0,
    paseoAgentId: t.agentId,
  }));
  return { items, total: matched.length };
}
