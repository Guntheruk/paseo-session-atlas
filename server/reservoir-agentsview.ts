import { applyMap, type PathMap } from "../shared/import-paths.ts";
import {
  cleanSnippet,
  extractNativeSessionId,
  NATIVE_IMPORTABLE_PROVIDERS,
  normalizeBaseUrl,
  trimMessageContent,
  type ColdMessage,
  type ColdSessionSummary,
} from "../shared/reservoir.ts";

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

interface RawAvSession {
  id?: string;
  agent?: string;
  project?: string;
  cwd?: string;
  machine?: string;
  local_source?: boolean;
  source_session_id?: string | null;
  display_name?: string | null;
  first_message?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  message_count?: number;
}

interface RawAvSearchResult {
  session_id?: string;
  agent?: string;
  project?: string;
  machine?: string;
  name?: string | null;
  session_ended_at?: string | null;
  snippet?: string | null;
}

interface RawAvMessage {
  ordinal?: number;
  role?: string;
  content?: string | null;
  thinking_text?: string | null;
  has_tool_use?: boolean;
  timestamp?: string | null;
}

export interface AvContext {
  maps: readonly PathMap[];
  isDir: (path: string) => boolean;
  knownPaseoAgent: (agent: string, nativeId: string) => string | null;
  localSessionExists: (agent: string, nativeId: string) => boolean;
  fetch?: FetchLike;
}

function parseMs(value: string | null | undefined): number {
  const t = Date.parse(value ?? "");
  return Number.isFinite(t) ? t : 0;
}

function titleOf(s: { display_name?: string | null; first_message?: string | null; name?: string | null; id?: string }): string {
  for (const raw of [s.display_name, s.name, s.first_message]) {
    const line = (raw ?? "").trim().split(/\r?\n/)[0]?.trim();
    if (line) return line.slice(0, 100);
  }
  return (s.id ?? "").slice(0, 12) || "(无标题)";
}

async function fetchJson(url: string, timeoutMs: number, fetchFn: FetchLike): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function probeAgentsView(
  rawUrl: string,
  fetchFn: FetchLike = globalThis.fetch as unknown as FetchLike,
): Promise<{ available: boolean; totalSessions?: number; reason?: string }> {
  const base = normalizeBaseUrl(rawUrl);
  try {
    const data = (await fetchJson(`${base}/api/v1/sessions?limit=1`, 800, fetchFn)) as { total?: unknown; sessions?: unknown };
    if (!Array.isArray(data?.sessions)) return { available: false, reason: "AgentsView 响应格式异常" };
    return {
      available: true,
      ...(typeof data.total === "number" ? { totalSessions: data.total } : {}),
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { available: false, reason: msg };
  }
}

function toSummary(raw: RawAvSession, ctx: AvContext, snippet?: string): ColdSessionSummary {
  const id = raw.id ?? "";
  const agent = (raw.agent ?? "unknown").toLowerCase();
  const nativeId = extractNativeSessionId({ id, agent, sourceSessionId: raw.source_session_id });
  const cwd = raw.cwd ?? "";
  const mappedCwd = cwd ? applyMap(cwd, ctx.maps) : "";
  return {
    id,
    nativeId,
    title: titleOf(raw),
    agent,
    project: raw.project ?? "",
    cwd,
    mappedCwd,
    machine: raw.machine ?? "",
    localSource: raw.local_source !== false,
    startedAt: parseMs(raw.started_at),
    endedAt: parseMs(raw.ended_at),
    messageCount: typeof raw.message_count === "number" ? raw.message_count : 0,
    ...(snippet ? { snippet } : {}),
    paseoAgentId: ctx.knownPaseoAgent(agent, nativeId),
  };
}

const LIST_CACHE_TTL_MS = 15_000;
let listCache: { key: string; at: number; sessions: RawAvSession[] } | null = null;

/** Clears the short-lived AgentsView session list cache (used in tests). */
export function clearAgentsViewCache() {
  listCache = null;
}

async function fetchSessionSnapshot(
  base: string,
  project: string | undefined,
  fetchFn: FetchLike,
): Promise<RawAvSession[]> {
  const key = `${base}\u0001${project ?? ""}`;
  if (listCache && listCache.key === key && Date.now() - listCache.at < LIST_CACHE_TTL_MS) {
    return listCache.sessions;
  }
  const listParams = new URLSearchParams({ limit: "500", include_one_shot: "true" });
  if (project) listParams.set("project", project);
  const res = (await fetchJson(`${base}/api/v1/sessions?${listParams}`, 5000, fetchFn).catch(() => ({ sessions: [] }))) as {
    sessions?: RawAvSession[];
  };
  const sessions = res.sessions ?? [];
  if (sessions.length > 0) listCache = { key, at: Date.now(), sessions };
  return sessions;
}

function matchesSummary(s: ColdSessionSummary, qLower: string): boolean {
  return `${s.id}\n${s.nativeId}\n${s.title}\n${s.project}\n${s.cwd}\n${s.agent}`.toLowerCase().includes(qLower);
}

export async function searchAgentsView(
  rawUrl: string,
  input: { query: string; limit: number; project?: string },
  ctx: AvContext,
): Promise<{ available: boolean; items: ColdSessionSummary[]; total?: number; error?: string }> {
  const base = normalizeBaseUrl(rawUrl);
  const fetchFn = ctx.fetch ?? (globalThis.fetch as unknown as FetchLike);
  const q = input.query.trim();
  try {
    if (!q) {
      const params = new URLSearchParams({ limit: String(input.limit) });
      if (input.project) params.set("project", input.project);
      const data = (await fetchJson(`${base}/api/v1/sessions?${params}`, 5000, fetchFn)) as { sessions?: RawAvSession[]; total?: number };
      const items = (data.sessions ?? []).map((s) => toSummary(s, ctx));
      return { available: true, items, ...(typeof data.total === "number" ? { total: data.total } : {}) };
    }
    const qLower = q.toLowerCase();
    const searchParams = new URLSearchParams({ q, limit: String(input.limit) });
    if (input.project) searchParams.set("project", input.project);

    // AgentsView /api/v1/search indexes message bodies (FTS5) but not session_id, display_name,
    // project, or cwd; /api/v1/sessions also hides one-shot sessions unless include_one_shot=true.
    const directLookup =
      q.includes(":") || q.includes("~")
        ? fetchJson(`${base}/api/v1/sessions/${encodeURIComponent(q)}`, 3000, fetchFn).catch(() => null) as Promise<RawAvSession | null>
        : Promise.resolve(null);

    const [ftsRes, listSessions, directRes] = await Promise.all([
      fetchJson(`${base}/api/v1/search?${searchParams}`, 5000, fetchFn).catch(() => ({ results: [] })) as Promise<{ results?: RawAvSearchResult[] }>,
      fetchSessionSnapshot(base, input.project, fetchFn),
      directLookup,
    ]);

    const seen = new Set<string>();
    const items: ColdSessionSummary[] = [];
    const snippets = new Map<string, string>();
    for (const r of ftsRes.results ?? []) {
      const id = r.session_id ?? "";
      if (id && r.snippet && !snippets.has(id)) snippets.set(id, cleanSnippet(r.snippet));
    }

    if (directRes?.id) {
      const summary = toSummary(directRes, ctx, snippets.get(directRes.id));
      seen.add(summary.id);
      items.push(summary);
    }

    for (const raw of listSessions) {
      const summary = toSummary(raw, ctx, snippets.get(raw.id ?? ""));
      if (!summary.id || seen.has(summary.id)) continue;
      if (!matchesSummary(summary, qLower)) continue;
      seen.add(summary.id);
      items.push(summary);
      if (items.length >= input.limit) break;
    }

    for (const r of ftsRes.results ?? []) {
      if (items.length >= input.limit) break;
      const id = r.session_id ?? "";
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const agent = (r.agent ?? "unknown").toLowerCase();
      const nativeId = extractNativeSessionId({ id, agent });
      items.push({
        id,
        nativeId,
        title: titleOf({ name: r.name, id }),
        agent,
        project: r.project ?? "",
        cwd: "",
        mappedCwd: "",
        machine: r.machine ?? "",
        localSource: true,
        startedAt: 0,
        endedAt: parseMs(r.session_ended_at),
        messageCount: 0,
        snippet: cleanSnippet(r.snippet),
        paseoAgentId: ctx.knownPaseoAgent(agent, nativeId),
      });
    }
    return { available: true, items, total: items.length };
  } catch (e) {
    return { available: false, items: [], error: e instanceof Error ? e.message : String(e) };
  }
}

export function evaluateNativePromote(
  session: ColdSessionSummary,
  ctx: Pick<AvContext, "isDir" | "localSessionExists">,
): { canNativePromote: boolean; reason?: string } {
  if (!session.localSource) return { canNativePromote: false, reason: "remote_machine" };
  if (!NATIVE_IMPORTABLE_PROVIDERS.includes(session.agent)) return { canNativePromote: false, reason: "unsupported_provider" };
  if (!session.mappedCwd || !ctx.isDir(session.mappedCwd)) return { canNativePromote: false, reason: "missing_cwd" };
  if (!ctx.localSessionExists(session.agent, session.nativeId)) return { canNativePromote: false, reason: "missing_local_session" };
  return { canNativePromote: true };
}

export async function getAgentsViewMessages(
  rawUrl: string,
  input: { sessionId: string; limit: number; offset: number },
  ctx: AvContext,
): Promise<{
  session: ColdSessionSummary | null;
  messages: ColdMessage[];
  total: number;
  hasMore: boolean;
  canNativePromote: boolean;
  promoteReason?: string;
  error?: string;
}> {
  const base = normalizeBaseUrl(rawUrl);
  const fetchFn = ctx.fetch ?? (globalThis.fetch as unknown as FetchLike);
  const encoded = encodeURIComponent(input.sessionId);
  try {
    const rawSession = (await fetchJson(`${base}/api/v1/sessions/${encoded}`, 5000, fetchFn)) as RawAvSession;
    const summary = toSummary(rawSession, ctx);
    const total = summary.messageCount;
    // Offset counts backwards from the end so offset=0 shows the most recent messages on mobile.
    const end = Math.max(0, total - input.offset);
    const start = Math.max(0, end - input.limit);
    const count = total > 0 ? Math.max(1, end - start) : input.limit;
    const msgUrl = `${base}/api/v1/sessions/${encoded}/messages?limit=${count}&offset=${start}`;
    const rawMsgs = (await fetchJson(msgUrl, 5000, fetchFn)) as { messages?: RawAvMessage[]; count?: number };
    const messages: ColdMessage[] = (rawMsgs.messages ?? []).map((m, idx) => {
      const trimmed = trimMessageContent(m.content ?? "", 4000);
      const thinking = (m.thinking_text ?? "").trim();
      return {
        ordinal: typeof m.ordinal === "number" ? m.ordinal : start + idx,
        role: m.role ?? "assistant",
        content: trimmed.content,
        ...(thinking ? { thinking: thinking.length > 1500 ? `${thinking.slice(0, 1500)}…` : thinking } : {}),
        ...(m.has_tool_use ? { hasToolUse: true } : {}),
        ...(m.timestamp ? { timestamp: parseMs(m.timestamp) } : {}),
        ...(trimmed.truncated ? { truncated: true } : {}),
      };
    });
    const promo = evaluateNativePromote(summary, ctx);
    return {
      session: summary,
      messages,
      total: Math.max(total, messages.length),
      hasMore: start > 0,
      canNativePromote: promo.canNativePromote,
      ...(promo.reason ? { promoteReason: promo.reason } : {}),
    };
  } catch (e) {
    return {
      session: null,
      messages: [],
      total: 0,
      hasMore: false,
      canNativePromote: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
