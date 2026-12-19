import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { USER_KINDS, type CodexThread } from "../shared/codex-import.ts";
import { applyMap, type PathMap } from "../shared/import-paths.ts";
import { trimMessageContent, type ColdMessage, type ColdSessionSummary } from "../shared/reservoir.ts";

export interface LocalStoreFs {
  exists(path: string): boolean;
  list(dir: string): string[];
  isDir(path: string): boolean;
  readText(path: string): string;
  mtimeMs?(path: string): number;
  size?(path: string): number;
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
  mtimeMs: (p) => {
    try {
      return Math.trunc(statSync(p).mtimeMs);
    } catch {
      return 0;
    }
  },
  size: (p) => {
    try {
      return statSync(p).size;
    } catch {
      return 0;
    }
  },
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

function extractClaudeText(raw: unknown): { text: string; thinking: string; hasToolUse: boolean } {
  if (typeof raw === "string") return { text: raw.trim(), thinking: "", hasToolUse: false };
  if (!Array.isArray(raw)) return { text: "", thinking: "", hasToolUse: false };
  const texts: string[] = [];
  const thinkings: string[] = [];
  let hasToolUse = false;
  for (const block of raw) {
    if (!block || typeof block !== "object") continue;
    const b = block as { type?: string; text?: string; thinking?: string };
    if (b.type === "text" && typeof b.text === "string") texts.push(b.text);
    else if (b.type === "thinking" && typeof b.thinking === "string") thinkings.push(b.thinking);
    else if (b.type === "tool_use") hasToolUse = true;
  }
  return { text: texts.join("\n").trim(), thinking: thinkings.join("\n").trim(), hasToolUse };
}

/** Parses user and assistant turns from a Claude Code session JSONL file (strictly read-only). */
export function parseClaudeJsonlMessages(jsonl: string): ColdMessage[] {
  const out: ColdMessage[] = [];
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line) as {
        type?: string;
        timestamp?: string;
        isMeta?: boolean;
        message?: { role?: string; content?: unknown };
      };
      if (rec.isMeta) continue;
      if (rec.type !== "user" && rec.type !== "assistant") continue;
      const role = rec.message?.role === "user" || rec.type === "user" ? "user" : "assistant";
      const { text, thinking, hasToolUse } = extractClaudeText(rec.message?.content);
      if (!text && !hasToolUse) continue;
      const trimmed = trimMessageContent(text || "[tool use]", 4000);
      const ts = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
      out.push({
        ordinal: out.length,
        role,
        content: trimmed.content,
        ...(thinking ? { thinking: thinking.length > 1500 ? `${thinking.slice(0, 1500)}…` : thinking } : {}),
        ...(hasToolUse ? { hasToolUse: true } : {}),
        ...(Number.isFinite(ts) ? { timestamp: ts } : {}),
        ...(trimmed.truncated ? { truncated: true } : {}),
      });
    } catch {
      // skip malformed JSONL line
    }
  }
  return out;
}

interface CachedClaudeMeta {
  stamp: string;
  cwd: string;
  title: string;
  startedAt: number;
  endedAt: number;
  messageCount: number;
}

const claudeFileCache = new Map<string, CachedClaudeMeta>();

/** Clears the per-file Claude JSONL metadata cache (used in tests). */
export function clearNativeClaudeCache() {
  claudeFileCache.clear();
}

/** Scans local Claude Code JSONL sessions under `~/.claude/projects` (read-only, skips subagent files). */
export function scanNativeClaude(
  claudeHome: string,
  knownClaude: ReadonlyMap<string, string>,
  maps: readonly PathMap[] = [],
  fs: LocalStoreFs = defaultLocalFs,
): ColdSessionSummary[] {
  const projectsDir = join(claudeHome, "projects");
  if (!fs.exists(projectsDir)) return [];
  const out: ColdSessionSummary[] = [];
  for (const projEntry of fs.list(projectsDir)) {
    const dir = join(projectsDir, projEntry);
    if (!fs.isDir(dir)) continue;
    for (const file of fs.list(dir)) {
      if (!file.endsWith(".jsonl") || file.startsWith("agent-")) continue;
      const full = join(dir, file);
      if (fs.isDir(full)) continue;
      const sessionId = file.slice(0, -".jsonl".length);
      const mtime = fs.mtimeMs ? fs.mtimeMs(full) : 0;
      const size = fs.size ? fs.size(full) : 0;
      const stamp = `${mtime}:${size}`;
      const cached = mtime > 0 ? claudeFileCache.get(full) : undefined;
      let meta: CachedClaudeMeta;
      if (cached && cached.stamp === stamp) {
        meta = cached;
      } else {
        let cwd = "";
        let customTitle = "";
        let firstUser = "";
        let startedAt = 0;
        let endedAt = mtime;
        let messageCount = 0;
        try {
          const text = fs.readText(full);
          for (const line of text.split(/\r?\n/)) {
            if (!line.trim()) continue;
            try {
              const rec = JSON.parse(line) as {
                type?: string;
                customTitle?: string;
                cwd?: string;
                timestamp?: string;
                isMeta?: boolean;
                message?: { content?: unknown };
              };
              if (!cwd && typeof rec.cwd === "string" && rec.cwd) cwd = rec.cwd;
              if (rec.type === "custom-title" && typeof rec.customTitle === "string" && rec.customTitle.trim()) {
                customTitle = rec.customTitle.trim();
              }
              if (!rec.isMeta && (rec.type === "user" || rec.type === "assistant")) {
                messageCount += 1;
                const ts = rec.timestamp ? Date.parse(rec.timestamp) : NaN;
                if (Number.isFinite(ts)) {
                  if (!startedAt || ts < startedAt) startedAt = ts;
                  if (ts > endedAt) endedAt = ts;
                }
                if (!firstUser && rec.type === "user") {
                  const { text: t } = extractClaudeText(rec.message?.content);
                  const firstLine = t.split(/\r?\n/)[0]?.trim();
                  if (firstLine) firstUser = firstLine.slice(0, 100);
                }
              }
            } catch {
              // ignore bad line
            }
          }
        } catch {
          continue;
        }
        meta = {
          stamp,
          cwd,
          title: customTitle || firstUser || sessionId.slice(0, 12),
          startedAt,
          endedAt,
          messageCount,
        };
        if (mtime > 0) claudeFileCache.set(full, meta);
      }
      if (meta.messageCount === 0 && !meta.title) continue;
      const mappedCwd = meta.cwd ? applyMap(meta.cwd, maps) : "";
      const project = mappedCwd ? basename(mappedCwd) : projEntry;
      out.push({
        id: `claude:${sessionId}`,
        nativeId: sessionId,
        title: meta.title,
        agent: "claude",
        project,
        cwd: meta.cwd,
        mappedCwd,
        machine: "local",
        localSource: true,
        startedAt: meta.startedAt,
        endedAt: meta.endedAt,
        messageCount: meta.messageCount,
        paseoAgentId: knownClaude.get(sessionId) ?? null,
      });
    }
  }
  return out.sort((a, b) => b.endedAt - a.endedAt);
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

/** Filters and paginates a combined native ColdSessionSummary list (Codex + Claude). */
export function filterColdSummaries(
  all: readonly ColdSessionSummary[],
  input: { query: string; limit: number; project?: string },
): { items: ColdSessionSummary[]; total: number } {
  const q = input.query.trim().toLowerCase();
  const matched = all.filter((s) => {
    if (input.project && s.project !== input.project) return false;
    if (q && !`${s.title}\n${s.project}\n${s.cwd}\n${s.agent}\n${s.nativeId}\n${s.id}`.toLowerCase().includes(q)) return false;
    return true;
  });
  return { items: matched.slice(0, input.limit), total: matched.length };
}
