import { isClaudeProvider } from "./claude-title.ts";
import { isCodexProvider } from "./guard-logic.ts";

export type SyncResult = { status: "synced" } | { status: "skipped"; reason: string } | { status: "failed"; error: string };

export interface RenameAgentContext {
  provider: string;
  sessionId?: string | null;
  labels?: Readonly<Record<string, string>> | null;
}

export interface RenameTarget extends RenameAgentContext {
  sessionId: string;
  name: string;
}

/** What it takes to give a session of one agent its new name at the agent itself. */
export interface ProviderRenamer {
  readonly id?: string;
  matches(provider: string): boolean;
  /** Optional provider-specific session ID extraction (e.g. Codex falls back to `labels.codexThread`). */
  resolveSessionId?(agent: RenameAgentContext): string;
  rename(sessionId: string, name: string): Promise<void>;
}

/**
 * Passes a new title on to the coding agent that owns the session, so its own app shows the same
 * name. An agent without an adapter here is skipped, not failed: its Paseo title is still changed.
 */
export async function syncProviderName(target: RenameTarget, renamers: readonly ProviderRenamer[]): Promise<SyncResult> {
  const renamer = renamers.find((r) => r.matches(target.provider));
  if (!renamer) return { status: "skipped", reason: `暂不支持把标题同步到 ${target.provider.split("/")[0] || "该"} agent` };
  const sessionId = (renamer.resolveSessionId ? renamer.resolveSessionId(target) : target.sessionId).trim();
  if (!sessionId) return { status: "skipped", reason: "会话没有记录 agent 侧的会话 ID" };
  try {
    await renamer.rename(sessionId, target.name);
    return { status: "synced" };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message : String(e) };
  }
}

export function isOpencodeProvider(provider: string): boolean {
  return provider === "opencode" || provider.startsWith("opencode/");
}

export function opencodeRenamer(rename: (sessionId: string, name: string) => Promise<void>): ProviderRenamer {
  return { id: "opencode", matches: isOpencodeProvider, rename };
}

/** Arguments for `opencode api`: PATCH the session's title on the running opencode server. */
export function opencodeRenameArgs(sessionId: string, name: string): string[] {
  return ["api", "PATCH", `/api/session/${encodeURIComponent(sessionId)}`, "-d", JSON.stringify({ title: name })];
}

export function claudeRenamer(rename: (sessionId: string, name: string) => Promise<void>): ProviderRenamer {
  return { id: "claude", matches: isClaudeProvider, rename };
}

export function codexRenamer(rename: (threadId: string, name: string) => Promise<void>): ProviderRenamer {
  return {
    id: "codex",
    matches: isCodexProvider,
    resolveSessionId: (agent) => (agent.sessionId ?? "").trim() || (agent.labels?.codexThread ?? "").trim(),
    rename,
  };
}
