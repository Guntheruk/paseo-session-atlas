import type { PluginServerContext } from "@getpaseo/plugin/server";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { importPathsSchema, type PathMap } from "../shared/import-paths.ts";
import {
  buildHandoffPrompt,
  DEFAULT_AGENTSVIEW_URL,
  DEFAULT_NATIVE_SOURCES,
  reservoirColdArchive,
  reservoirMessages,
  reservoirPromote,
  reservoirSearch,
  reservoirSettings,
  reservoirStatus,
  type ColdMessage,
  type ColdSessionSummary,
  type NativeSources,
  type ReservoirMode,
} from "../shared/reservoir.ts";
import { scratchPath } from "../shared/scratch.ts";
import { workspacePolicySchema } from "../shared/workspace-policy.ts";
import { findPaseo } from "./agent-rename.ts";
import { agentIdFrom, openSqlite, readThreads, runPaseo, type Env, type OpenDb, type Run } from "./codex-import.ts";
import {
  evaluateNativePromote,
  getAgentsViewMessages,
  probeAgentsView,
  searchAgentsView,
  type FetchLike,
} from "./reservoir-agentsview.ts";
import {
  defaultLocalFs,
  filterColdSummaries,
  findClaudeJsonl,
  findCodexRollout,
  localSessionExists,
  parseClaudeJsonlMessages,
  parseCodexRolloutMessages,
  scanNativeClaude,
  searchNativeCodex,
  type LocalStoreFs,
} from "./reservoir-native.ts";

/** Maps `${provider}:${sessionId}` and bare `${sessionId}` to Paseo agent id across all providers. */
export function knownAllPaseoAgents(paseoHome: string): Map<string, string> {
  const out = new Map<string, string>();
  let dirs: string[];
  try {
    dirs = readdirSync(join(paseoHome, "agents"));
  } catch {
    return out;
  }
  for (const dir of dirs) {
    let files: string[];
    try {
      files = readdirSync(join(paseoHome, "agents", dir)).filter((f) => f.endsWith(".json"));
    } catch {
      continue;
    }
    for (const file of files) {
      try {
        const d = JSON.parse(readFileSync(join(paseoHome, "agents", dir, file), "utf8")) as {
          id?: string;
          provider?: string;
          persistence?: { sessionId?: string };
        };
        const sid = d.persistence?.sessionId;
        if (!d.id || !sid) continue;
        const prov = (d.provider ?? "").split("/")[0].toLowerCase();
        if (prov) out.set(`${prov}:${sid}`, d.id);
        if (!out.has(sid)) out.set(sid, d.id);
      } catch {
        // skip unreadable file
      }
    }
  }
  return out;
}

export interface ReservoirDeps {
  fetch?: FetchLike;
  findPaseo?: () => string | null;
  run?: Run;
  openDb?: OpenDb;
  fs?: LocalStoreFs;
  knownAgents?: () => Map<string, string>;
  homes?: () => {
    paseoHome: string;
    codexHome: string;
    claudeHome: string;
    opencodeHome: string;
    copilotHome: string;
  };
}

export function registerReservoir(server: PluginServerContext, deps: ReservoirDeps = {}) {
  const settings = server.registerSettings(reservoirSettings);

  const fs = deps.fs ?? defaultLocalFs;
  const execPaseo = deps.run ?? runPaseo;
  const locatePaseo = deps.findPaseo ?? (() => findPaseo(homedir(), process.env.PATH ?? "", { exists: (p) => existsSync(p) }));
  const dbOpener = deps.openDb ?? openSqlite;
  const getHomes =
    deps.homes ??
    (() => ({
      paseoHome: process.env.PASEO_HOME || join(homedir(), ".paseo"),
      codexHome: process.env.CODEX_HOME || join(homedir(), ".codex"),
      claudeHome: process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"),
      opencodeHome: join(homedir(), ".local", "share", "opencode"),
      copilotHome: join(homedir(), ".copilot"),
    }));
  const getKnown = () => (deps.knownAgents ? deps.knownAgents() : knownAllPaseoAgents(getHomes().paseoHome));

  const readConfig = async (): Promise<{ mode: ReservoirMode; agentsviewUrl: string; nativeSources: NativeSources }> => {
    const state = await settings.read();
    if (state.status === "ready") {
      return {
        mode: state.values.mode,
        agentsviewUrl: state.values.agentsviewUrl || DEFAULT_AGENTSVIEW_URL,
        nativeSources: state.values.nativeSources ?? DEFAULT_NATIVE_SOURCES,
      };
    }
    return { mode: "off", agentsviewUrl: DEFAULT_AGENTSVIEW_URL, nativeSources: DEFAULT_NATIVE_SOURCES };
  };

  const readHostSetting = (id: string): unknown => {
    try {
      const file = join(getHomes().paseoHome, "plugin-settings", "session-atlas", `${id}.json`);
      const parsed = JSON.parse(fs.readText(file)) as { values?: unknown };
      return parsed?.values ?? {};
    } catch {
      return {};
    }
  };

  const readMaps = async (): Promise<PathMap[]> => {
    const parsed = importPathsSchema.safeParse(readHostSetting("import-paths"));
    return parsed.success ? parsed.data.maps : [];
  };

  const resolveScratch = async (): Promise<string> => {
    const parsed = workspacePolicySchema.safeParse(readHostSetting("workspace-policy"));
    const raw = parsed.success ? parsed.data.scratchDir : "";
    return scratchPath(raw, homedir());
  };

  const makeCodexEnv = (codexHome: string): Env => ({
    list: (d) => fs.list(d),
    exists: (p) => fs.exists(p),
    isDir: (p) => fs.isDir(p),
    readState: () => JSON.parse(fs.readText(join(codexHome, ".codex-global-state.json"))),
  });

  const makeAvContext = async () => {
    const homes = getHomes();
    const known = getKnown();
    const maps = await readMaps();
    return {
      maps,
      isDir: (p: string) => fs.isDir(p),
      knownPaseoAgent: (agent: string, nativeId: string) => known.get(`${agent}:${nativeId}`) ?? known.get(nativeId) ?? null,
      localSessionExists: (agent: string, nativeId: string) => localSessionExists(agent, nativeId, homes, fs),
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
    };
  };

  const nativeCombined = async (sources: NativeSources): Promise<{ items: ColdSessionSummary[]; error?: string }> => {
    const homes = getHomes();
    const known = getKnown();
    const maps = await readMaps();
    const combined: ColdSessionSummary[] = [];
    const errors: string[] = [];

    if (sources.codex) {
      const codexKnown = new Map<string, string>();
      for (const [k, v] of known) if (k.startsWith("codex:")) codexKnown.set(k.slice("codex:".length), v);
      const res = await readThreads(homes.codexHome, codexKnown, makeCodexEnv(homes.codexHome), dbOpener, maps);
      if (res.error) errors.push(res.error);
      else combined.push(...searchNativeCodex(res.threads, { query: "", limit: res.threads.length }).items);
    }

    if (sources.claude) {
      const claudeKnown = new Map<string, string>();
      for (const [k, v] of known) if (k.startsWith("claude:")) claudeKnown.set(k.slice("claude:".length), v);
      combined.push(...scanNativeClaude(homes.claudeHome, claudeKnown, maps, fs));
    }

    combined.sort((a, b) => b.endedAt - a.endedAt);
    if (!sources.codex && !sources.claude) return { items: [], error: "请至少勾选一个本机原生会话来源" };
    if (combined.length === 0 && errors.length > 0) return { items: [], error: errors[0] };
    return { items: combined };
  };

  server.handle(reservoirStatus, async ({ modeOverride, urlOverride, nativeSourcesOverride }) => {
    const cfg = await readConfig();
    const mode = modeOverride ?? cfg.mode;
    const url = urlOverride ?? cfg.agentsviewUrl;
    const sources = nativeSourcesOverride ?? cfg.nativeSources;
    if (mode === "off") return { mode, available: false };
    if (mode === "agentsview") {
      const probe = await probeAgentsView(url, deps.fetch);
      return { mode, ...probe };
    }
    const { items, error } = await nativeCombined(sources);
    if (error) return { mode, available: false, reason: error };
    return { mode, available: true, totalSessions: items.length };
  });

  server.handle(reservoirSearch, async ({ query, limit, project }) => {
    const cfg = await readConfig();
    if (cfg.mode === "off") return { mode: cfg.mode, available: false, items: [] };
    if (cfg.mode === "agentsview") {
      const res = await searchAgentsView(cfg.agentsviewUrl, { query, limit, project }, await makeAvContext());
      return { mode: cfg.mode, ...res };
    }
    const { items: all, error } = await nativeCombined(cfg.nativeSources);
    if (error) return { mode: cfg.mode, available: false, items: [], error };
    const { items, total } = filterColdSummaries(all, { query, limit, project });
    return { mode: cfg.mode, available: true, items, total };
  });

  const loadSessionAndMessages = async (sessionId: string, limit: number, offset: number) => {
    const cfg = await readConfig();
    if (cfg.mode === "off") {
      return { session: null, messages: [] as ColdMessage[], total: 0, hasMore: false, canNativePromote: false, error: "储备库未启用" };
    }
    if (cfg.mode === "agentsview") {
      return getAgentsViewMessages(cfg.agentsviewUrl, { sessionId, limit, offset }, await makeAvContext());
    }
    const { items: all, error } = await nativeCombined(cfg.nativeSources);
    if (error) return { session: null, messages: [] as ColdMessage[], total: 0, hasMore: false, canNativePromote: false, error };
    const found = all.find((s) => s.id === sessionId || s.nativeId === sessionId);
    if (!found) return { session: null, messages: [] as ColdMessage[], total: 0, hasMore: false, canNativePromote: false, error: "找不到该本地会话" };
    const homes = getHomes();
    let allMessages: ColdMessage[] = [];
    if (found.agent === "claude") {
      const file = findClaudeJsonl(homes.claudeHome, found.nativeId, fs);
      allMessages = file ? parseClaudeJsonlMessages(fs.readText(file)) : [];
    } else {
      const rollout = findCodexRollout(homes.codexHome, found.nativeId, fs);
      allMessages = rollout ? parseCodexRolloutMessages(fs.readText(rollout)) : [];
    }
    const total = allMessages.length;
    const end = Math.max(0, total - offset);
    const start = Math.max(0, end - limit);
    const summary: ColdSessionSummary = { ...found, messageCount: total };
    const promo = evaluateNativePromote(summary, {
      isDir: (p) => fs.isDir(p),
      localSessionExists: (a, id) => localSessionExists(a, id, homes, fs),
    });
    return {
      session: summary,
      messages: allMessages.slice(start, end),
      total,
      hasMore: start > 0,
      canNativePromote: promo.canNativePromote,
      ...(promo.reason ? { promoteReason: promo.reason } : {}),
    };
  };

  server.handle(reservoirMessages, async ({ sessionId, limit, offset }) => loadSessionAndMessages(sessionId, limit, offset));

  server.handle(reservoirPromote, async ({ sessionId, strategy, cwd, provider }) => {
    const loaded = await loadSessionAndMessages(sessionId, 12, 0);
    if (!loaded.session) return { ok: false, error: loaded.error ?? "找不到目标会话" };
    const session = loaded.session;
    if (strategy === "native" && session.paseoAgentId) {
      return { ok: true, agentId: session.paseoAgentId, alreadyInPaseo: true };
    }
    const paseo = locatePaseo();
    if (!paseo) return { ok: false, error: "找不到 paseo 命令行工具" };

    if (strategy === "native") {
      if (!loaded.canNativePromote) return { ok: false, error: "该会话无法在当前机器原位恢复，请使用「基于上下文新建会话」" };
      const targetCwd = (cwd ?? "").trim() || session.mappedCwd;
      if (!targetCwd || !fs.isDir(targetCwd)) return { ok: false, error: `工作目录不存在：${targetCwd || "(空)"}` };
      const args = ["import", session.nativeId, "--provider", session.agent, "--cwd", targetCwd, "--json"];
      if (session.agent === "codex") {
        args.push("--label", "source=codex", "--label", `codexThread=${session.nativeId}`);
        if (session.project) args.push("--label", `codexProject=${session.project}`, "--label", `codexGroup=${session.project}`);
        if (session.endedAt) args.push("--label", `codexLastActive=${session.endedAt}`);
      }
      const done = await execPaseo(paseo, args);
      if (!done.ok) return { ok: false, error: done.error ?? "原位升温失败" };
      const agentId = agentIdFrom(done.stdout) ?? getKnown().get(`${session.agent}:${session.nativeId}`) ?? undefined;
      if (agentId && session.title) {
        await execPaseo(paseo, ["agent", "update", agentId, "--name", session.title]);
      }
      return { ok: true, ...(agentId ? { agentId } : {}) };
    }

    // Scenario 2: Context Handoff (new Paseo agent seeded with archived session excerpt)
    let targetCwd = (cwd ?? "").trim() || (session.mappedCwd && fs.isDir(session.mappedCwd) ? session.mappedCwd : "");
    if (!targetCwd) {
      targetCwd = await resolveScratch();
      try {
        if (!existsSync(targetCwd)) mkdirSync(targetCwd, { recursive: true });
      } catch {
        // handled by stat check below
      }
    }
    if (!fs.isDir(targetCwd)) return { ok: false, error: `工作目录不存在：${targetCwd}` };
    const targetProvider = (provider ?? "").trim() || "codex";
    const prompt = buildHandoffPrompt(session, loaded.messages);
    const args = [
      "run",
      "--no-wait",
      "--provider",
      targetProvider,
      "--cwd",
      targetCwd,
      "--title",
      session.title.slice(0, 80),
      "--label",
      `handoffFrom=${session.id.replace(/[,=]/g, "_")}`,
      "--json",
      prompt,
    ];
    const done = await execPaseo(paseo, args);
    if (!done.ok) return { ok: false, error: done.error ?? "新建接力会话失败" };
    const agentId = agentIdFrom(done.stdout) ?? undefined;
    return { ok: true, ...(agentId ? { agentId } : {}) };
  });

  server.handle(reservoirColdArchive, async ({ items }) => {
    const cfg = await readConfig();
    if (cfg.mode === "off") return { results: [], error: "冷储备库未启用，已禁止冷归档以防数据失去兜底" };
    if (cfg.mode === "agentsview") {
      const probe = await probeAgentsView(cfg.agentsviewUrl, deps.fetch);
      if (!probe.available) return { results: [], error: `AgentsView 未连接，已暂停冷归档：${probe.reason ?? "未知错误"}` };
    }
    const paseo = locatePaseo();
    if (!paseo) return { results: [], error: "找不到 paseo 命令行工具" };
    const results: Array<{ agentId: string; ok: boolean; error?: string }> = [];
    for (const item of items) {
      if (item.status === "running") {
        results.push({ agentId: item.agentId, ok: false, error: "运行中的会话不可冷归档，请先停止" });
        continue;
      }
      const done = await execPaseo(paseo, ["delete", item.agentId, "--json"]);
      results.push(done.ok ? { agentId: item.agentId, ok: true } : { agentId: item.agentId, ok: false, error: done.error ?? "冷归档失败" });
    }
    return { results };
  });

  return () => {};
}
