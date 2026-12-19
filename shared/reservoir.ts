import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const reservoirMode = z.enum(["off", "native", "agentsview"]);
export type ReservoirMode = z.infer<typeof reservoirMode>;

export const DEFAULT_AGENTSVIEW_URL = "http://127.0.0.1:8080";
export const NATIVE_IMPORTABLE_PROVIDERS: readonly string[] = ["codex", "claude", "opencode", "copilot"];

export const nativeSourcesSchema = z.object({
  codex: z.boolean().default(true),
  claude: z.boolean().default(true),
  opencode: z.boolean().default(false),
});

export type NativeSources = z.infer<typeof nativeSourcesSchema>;

export const DEFAULT_NATIVE_SOURCES: NativeSources = { codex: true, claude: true, opencode: false };

export const reservoirSchema = z.object({
  mode: reservoirMode.default("off"),
  agentsviewUrl: z.string().default(DEFAULT_AGENTSVIEW_URL),
  nativeSources: nativeSourcesSchema.default(DEFAULT_NATIVE_SOURCES),
});

export type ReservoirSettings = z.infer<typeof reservoirSchema>;

export const reservoirSettings = defineSettings({
  id: "reservoir",
  scope: "host",
  version: 1,
  schema: reservoirSchema,
});

export const coldSessionSummary = z.object({
  id: z.string(),
  nativeId: z.string(),
  title: z.string(),
  agent: z.string(),
  project: z.string(),
  cwd: z.string(),
  mappedCwd: z.string(),
  machine: z.string(),
  localSource: z.boolean(),
  startedAt: z.number(),
  endedAt: z.number(),
  messageCount: z.number(),
  snippet: z.string().optional(),
  /** Already exists as a Paseo agent, if known. */
  paseoAgentId: z.string().nullable(),
});

export type ColdSessionSummary = z.infer<typeof coldSessionSummary>;

export const coldMessage = z.object({
  ordinal: z.number(),
  role: z.string(),
  content: z.string(),
  thinking: z.string().optional(),
  hasToolUse: z.boolean().optional(),
  timestamp: z.number().optional(),
  truncated: z.boolean().optional(),
});

export type ColdMessage = z.infer<typeof coldMessage>;

export const reservoirStatus = defineRpc({
  name: "reservoir.status",
  input: z.object({
    modeOverride: reservoirMode.optional(),
    urlOverride: z.string().optional(),
    nativeSourcesOverride: nativeSourcesSchema.optional(),
  }),
  output: z.object({
    mode: reservoirMode,
    available: z.boolean(),
    totalSessions: z.number().optional(),
    reason: z.string().optional(),
  }),
});

export const reservoirSearch = defineRpc({
  name: "reservoir.search",
  input: z.object({
    query: z.string().default(""),
    limit: z.number().int().min(1).max(50).default(20),
    project: z.string().optional(),
  }),
  output: z.object({
    mode: reservoirMode,
    available: z.boolean(),
    items: z.array(coldSessionSummary),
    total: z.number().optional(),
    error: z.string().optional(),
  }),
});

export const reservoirMessages = defineRpc({
  name: "reservoir.messages",
  input: z.object({
    sessionId: z.string(),
    limit: z.number().int().min(1).max(100).default(25),
    offset: z.number().int().min(0).default(0),
  }),
  output: z.object({
    session: coldSessionSummary.nullable(),
    messages: z.array(coldMessage),
    total: z.number(),
    hasMore: z.boolean(),
    canNativePromote: z.boolean(),
    promoteReason: z.string().optional(),
    error: z.string().optional(),
  }),
});

export const reservoirPromote = defineRpc({
  name: "reservoir.promote",
  input: z.object({
    sessionId: z.string(),
    strategy: z.enum(["native", "handoff"]),
    cwd: z.string().optional(),
    provider: z.string().optional(),
  }),
  output: z.object({
    ok: z.boolean(),
    agentId: z.string().optional(),
    alreadyInPaseo: z.boolean().optional(),
    error: z.string().optional(),
  }),
});

export const reservoirColdArchive = defineRpc({
  name: "reservoir.archive",
  input: z.object({
    items: z.array(z.object({ agentId: z.string(), status: z.string().optional() })).min(1).max(200),
  }),
  output: z.object({
    results: z.array(z.object({ agentId: z.string(), ok: z.boolean(), error: z.string().optional() })),
    error: z.string().optional(),
  }),
});

/**
 * Extracts the provider-native session id from either upstream AgentsView (`codex:<uuid>`,
 * `opencode:<ses_...>`, `<uuid>` for Claude) or multi-machine forked AgentsView
 * (`kevin-mac~codex:<uuid>`, `kevin-mac~<uuid>`).
 */
export function extractNativeSessionId(input: { id: string; agent: string; sourceSessionId?: string | null }): string {
  const explicit = (input.sourceSessionId ?? "").trim();
  if (explicit) return explicit;
  const raw = input.id.trim();
  const tilde = raw.indexOf("~");
  const withoutHost = tilde >= 0 ? raw.slice(tilde + 1) : raw;
  const prefix = `${input.agent}:`;
  return withoutHost.startsWith(prefix) ? withoutHost.slice(prefix.length) : withoutHost;
}

/** Strips HTML `<mark>` tags or trims verbose snippets safely for plain-text RN rendering. */
export function cleanSnippet(raw: string | null | undefined, maxLen = 180): string {
  const text = (raw ?? "")
    .replace(/<\/?mark>/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

/** Normalizes a base URL for AgentsView HTTP requests. */
export function normalizeBaseUrl(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
  return trimmed || DEFAULT_AGENTSVIEW_URL;
}

/** Trims a single message body on the server so mobile clients never receive multi-megabyte tool dumps. */
export function trimMessageContent(content: string, maxChars = 4000): { content: string; truncated: boolean } {
  if (content.length <= maxChars) return { content, truncated: false };
  return { content: `${content.slice(0, maxChars)}\n…`, truncated: true };
}

/** Builds a compact handoff prompt for Scenario 2 (cross-machine / Web Chat / non-importable sessions). */
export function buildHandoffPrompt(session: Pick<ColdSessionSummary, "id" | "title" | "agent" | "project" | "machine">, messages: readonly ColdMessage[], maxChars = 6000): string {
  const header = [
    `Continue from archived session "${session.title}"`,
    `Source: ${session.agent} (${session.machine || "reservoir"}, project: ${session.project || "unknown"}, id: ${session.id})`,
    "",
    "Recent conversation excerpt:",
  ].join("\n");
  const selected = messages.slice(-8);
  const lines: string[] = [];
  let used = header.length;
  for (const m of selected) {
    const snippet = m.content.trim().slice(0, 900);
    const block = `\n[${m.role}]: ${snippet}`;
    if (used + block.length > maxChars) break;
    lines.push(block);
    used += block.length;
  }
  return `${header}${lines.join("\n")}\n\nPlease briefly confirm you have this context and ask how I would like to proceed.`;
}
