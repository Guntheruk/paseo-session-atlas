import { spawnProcess, type PluginServerContext } from "@getpaseo/plugin/server";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  codexImport,
  codexLog,
  codexRepair,
  codexRepairs,
  codexThreads,
  codexUndo,
  displayName,
  findProject,
  groupName,
  labelsFor,
  NO_PROJECT,
  parseState,
  projectAddedMs,
  projectName,
  REQUIRED_LABELS,
  repairNeeds,
  threadKind,
  type AgentInfo,
  type CodexThread,
  type LogBatch,
  type RepairItem,
} from "../shared/codex-import.ts";
import { applyMap, importPathsSettings, type PathMap } from "../shared/import-paths.ts";
import { findPaseo } from "./agent-rename.ts";
import { unarchiveThreads, type ChildLike, type RestoreResult } from "./codex-rpc.ts";
import { addBatch, LogStore, markUndone } from "./import-log.ts";

export interface Db {
  prepare(sql: string): { all(...args: unknown[]): unknown[] };
  close(): void;
}

export type OpenDb = (path: string) => Promise<Db>;

/** Codex's own database, opened read-only. `node:sqlite` ships with the runtime that runs plugins, so nothing is installed. */
export const openSqlite: OpenDb = async (path) => {
  const name = "node:sqlite";
  const mod = (await import(name)) as { DatabaseSync: new (path: string, options: { readOnly: boolean }) => Db };
  return new mod.DatabaseSync(path, { readOnly: true });
};

const REQUIRED_COLUMNS = ["id", "name", "title", "cwd", "archived", "recency_at_ms", "updated_at_ms", "thread_source", "source", "git_branch"];

/** `state_5.sqlite`, `state_6.sqlite`, ...: Codex bumps the number when its schema changes, so the highest one is current. */
export function stateDatabase(codexHome: string, list: (dir: string) => string[] = (d) => readdirSync(d)): string | null {
  let names: string[];
  try {
    names = list(codexHome);
  } catch {
    return null;
  }
  const best = names
    .map((n) => ({ n, v: /^state_(\d+)\.sqlite$/.exec(n)?.[1] }))
    .filter((x): x is { n: string; v: string } => Boolean(x.v))
    .sort((a, b) => Number(b.v) - Number(a.v))[0];
  return best ? join(codexHome, best.n) : null;
}

interface Row {
  id: string;
  name: string | null;
  title: string | null;
  cwd: string | null;
  archived: number | null;
  recency: number | null;
  thread_source: string | null;
  source: string | null;
  git_branch: string | null;
}

export interface Env {
  list(dir: string): string[];
  exists(path: string): boolean;
  isDir(path: string): boolean;
  readState(): unknown;
}

function repoName(cwd: string, env: Env): string | null {
  let dir = cwd;
  while (dir && dir !== dirname(dir)) {
    if (env.exists(join(dir, ".git"))) return dir.split("/").filter(Boolean).pop() ?? null;
    dir = dirname(dir);
  }
  return null;
}

/** Every Codex thread, newest first, with the project Codex puts it in. `known` maps a thread id to the agent it was imported as. */
export async function readThreads(
  codexHome: string,
  known: ReadonlyMap<string, string>,
  env: Env,
  open: OpenDb = openSqlite,
  maps: readonly PathMap[] = [],
): Promise<{ threads: CodexThread[]; error?: string }> {
  const file = stateDatabase(codexHome, (d) => env.list(d));
  if (!file) return { threads: [], error: `在 ${codexHome} 里没有找到 Codex 的会话数据库（state_*.sqlite）` };
  let db: Db;
  try {
    db = await open(file);
  } catch (e) {
    return { threads: [], error: `打不开 Codex 的会话数据库：${e instanceof Error ? e.message : String(e)}` };
  }
  try {
    const columns = new Set((db.prepare("pragma table_info(threads)").all() as { name: string }[]).map((c) => c.name));
    const missing = REQUIRED_COLUMNS.filter((c) => !columns.has(c));
    if (missing.length) return { threads: [], error: `这个版本的 Codex 数据库结构变了（缺少列：${missing.join("、")}），暂时无法读取` };
    const rows = db
      .prepare(
        "select id, name, title, cwd, archived, coalesce(nullif(recency_at_ms, 0), updated_at_ms, 0) as recency, thread_source, source, git_branch from threads",
      )
      .all() as unknown as Row[];
    let raw: unknown = {};
    try {
      raw = env.readState();
    } catch {
      raw = {};
    }
    const state = parseState(raw);
    const threads = rows.map((r): CodexThread => {
      const cwd = r.cwd ?? "";
      const mappedCwd = applyMap(cwd, maps);
      const found = findProject(r.id, cwd, state);
      const project = projectName(found);
      return {
        id: r.id,
        name: displayName(r.name, r.title, r.id),
        cwd,
        mappedCwd,
        project,
        group: groupName(project, project === NO_PROJECT ? repoName(mappedCwd, env) : null),
        projectAdded: projectAddedMs(found),
        recencyMs: Math.trunc(Number(r.recency ?? 0)),
        branch: r.git_branch ?? "",
        archived: Boolean(r.archived),
        kind: threadKind(r.source, r.thread_source),
        cwdExists: env.isDir(mappedCwd),
        agentId: known.get(r.id) ?? null,
      };
    });
    threads.sort((a, b) => b.recencyMs - a.recencyMs);
    return { threads };
  } catch (e) {
    return { threads: [], error: `读取 Codex 会话失败：${e instanceof Error ? e.message : String(e)}` };
  } finally {
    db.close();
  }
}

/** Codex threads that already exist as Paseo agents, with the title and labels each one has now. Read from the agents Paseo keeps on disk. */
export function knownAgents(paseoHome: string): Map<string, AgentInfo> {
  const out = new Map<string, AgentInfo>();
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
          title?: string | null;
          labels?: Record<string, unknown> | null;
          persistence?: { sessionId?: string };
        };
        if (d.provider !== "codex" || !d.persistence?.sessionId || !d.id) continue;
        const labels: Record<string, string> = {};
        for (const [k, v] of Object.entries(d.labels ?? {})) if (typeof v === "string") labels[k] = v;
        out.set(d.persistence.sessionId, { id: d.id, title: d.title ?? "", labels });
      } catch {
        // an unreadable agent file is just not counted
      }
    }
  }
  return out;
}

export function knownSessions(paseoHome: string): Map<string, string> {
  return new Map([...knownAgents(paseoHome)].map(([session, agent]) => [session, agent.id]));
}

/** Imported threads whose agent lacks labels the sidebar needs, or carries another title than Codex shows. */
export function repairItems(threads: readonly CodexThread[], agents: ReadonlyMap<string, AgentInfo>): RepairItem[] {
  const items: RepairItem[] = [];
  for (const t of threads) {
    const agent = agents.get(t.id);
    if (!agent) continue;
    const needs = repairNeeds(t, agent);
    if (needs.labels || needs.title) items.push({ threadId: t.id, agentId: agent.id, name: t.name, currentTitle: agent.title, project: t.project, labels: needs.labels, title: needs.title });
  }
  return items.sort((a, b) => Number(b.labels) - Number(a.labels) || a.name.localeCompare(b.name));
}

export interface RepairOutcome {
  threadId: string;
  ok: boolean;
  error?: string;
}

/**
 * Writes the labels and, only when asked, the Codex title. Paseo can accept an update on an archived
 * agent without keeping it, so each change is read back and reported as failed when it did not stick.
 */
export async function repairThreads(
  items: readonly { threadId: string; fixLabels: boolean; fixTitle: boolean }[],
  threads: readonly CodexThread[],
  readAgents: () => ReadonlyMap<string, AgentInfo>,
  paseo: string,
  run: Run = runPaseo,
): Promise<RepairOutcome[]> {
  const byId = new Map(threads.map((t) => [t.id, t]));
  const results: RepairOutcome[] = [];
  for (const item of items) {
    const thread = byId.get(item.threadId);
    const agent = readAgents().get(item.threadId);
    if (!thread || !agent) {
      results.push({ threadId: item.threadId, ok: false, error: "这条会话还没有导入" });
      continue;
    }
    if (!item.fixLabels && !item.fixTitle) {
      results.push({ threadId: item.threadId, ok: false, error: "没有要修复的内容" });
      continue;
    }
    let error: string | undefined;
    if (item.fixLabels) {
      const args = ["agent", "update", agent.id];
      for (const [key, value] of Object.entries(labelsFor(thread))) args.push("--label", `${key}=${value}`);
      const done = await run(paseo, args);
      if (!done.ok) error = done.error;
    }
    if (!error && item.fixTitle) {
      const done = await run(paseo, ["agent", "update", agent.id, "--name", thread.name]);
      if (!done.ok) error = done.error;
    }
    if (!error) {
      const after = readAgents().get(item.threadId);
      if (item.fixLabels && REQUIRED_LABELS.some((key) => !after?.labels[key])) error = "命令成功了，但标签没有写入（归档的会话可能不支持写入）";
      else if (item.fixTitle && after?.title !== thread.name) error = "命令成功了，但标题没有改变（归档的会话可能不支持写入）";
    }
    results.push(error ? { threadId: item.threadId, ok: false, error } : { threadId: item.threadId, ok: true });
  }
  return results;
}

export function importArgs(thread: Pick<CodexThread, "id" | "project" | "group" | "recencyMs" | "projectAdded">, cwd: string): string[] {
  const args = ["import", thread.id, "--provider", "codex", "--cwd", cwd, "--json"];
  for (const [key, value] of Object.entries(labelsFor(thread))) args.push("--label", `${key}=${value}`);
  return args;
}

/** The agent id in `paseo import --json` output; the field has been called both `id` and `agentId`. */
export function agentIdFrom(stdout: string): string | null {
  try {
    const data = JSON.parse(stdout) as { id?: unknown; agentId?: unknown };
    const id = data.id ?? data.agentId;
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

export interface RunResult {
  ok: boolean;
  stdout: string;
  error?: string;
}

export type Run = (command: string, args: string[]) => Promise<RunResult>;

const TIMEOUT_MS = 120_000;

export const runPaseo: Run = (command, args) =>
  new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    const child = spawnProcess(command, args, { stdio: "pipe", env: process.env }) as unknown as {
      stdout?: NodeJS.ReadableStream | null;
      stderr?: NodeJS.ReadableStream | null;
      on(event: "exit" | "error", listener: (...a: unknown[]) => void): unknown;
      kill(signal?: NodeJS.Signals): unknown;
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve({ ok: false, stdout, error: "导入超时" });
    }, TIMEOUT_MS);
    child.stdout?.on("data", (c: Buffer) => (stdout += c.toString()));
    child.stderr?.on("data", (c: Buffer) => (stderr += c.toString()));
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ ok: false, stdout, error: e instanceof Error ? e.message : String(e) });
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? { ok: true, stdout } : { ok: false, stdout, error: (stderr || stdout).trim().slice(0, 300) || `命令退出码 ${String(code)}` });
    });
  });

export interface ImportOutcome {
  id: string;
  ok: boolean;
  agentId?: string;
  error?: string;
  renamed?: boolean;
}

/** Imports each thread one after another, then gives the new agent the title Codex shows. Already-imported threads are skipped. */
export async function importThreads(
  items: readonly { id: string; cwd: string }[],
  threads: readonly CodexThread[],
  paseo: string,
  run: Run = runPaseo,
): Promise<ImportOutcome[]> {
  const byId = new Map(threads.map((t) => [t.id, t]));
  const results: ImportOutcome[] = [];
  for (const item of items) {
    const thread = byId.get(item.id);
    if (!thread) {
      results.push({ id: item.id, ok: false, error: "Codex 里找不到这条会话" });
      continue;
    }
    if (thread.agentId) {
      results.push({ id: item.id, ok: false, agentId: thread.agentId, error: "已经导入过" });
      continue;
    }
    if (item.cwd !== thread.mappedCwd) {
      results.push({ id: item.id, ok: false, error: "目录映射刚刚变过，请刷新列表后再试" });
      continue;
    }
    if (!thread.cwdExists) {
      results.push({ id: item.id, ok: false, error: `目录不存在：${thread.mappedCwd}` });
      continue;
    }
    const done = await run(paseo, importArgs(thread, thread.mappedCwd));
    if (!done.ok) {
      results.push({ id: item.id, ok: false, error: done.error });
      continue;
    }
    const agentId = agentIdFrom(done.stdout) ?? undefined;
    let renamed = false;
    if (agentId) renamed = (await run(paseo, ["agent", "update", agentId, "--name", thread.name])).ok;
    results.push({ id: item.id, ok: true, agentId, renamed });
  }
  return results;
}

/** The imports that worked, as one entry of the log. An import that left no agent id cannot be undone, so it is not logged. */
export function newBatch(results: readonly ImportOutcome[], threads: readonly CodexThread[], id: string, at: number): LogBatch | null {
  const byId = new Map(threads.map((t) => [t.id, t]));
  const items = results.flatMap((r) => {
    const thread = byId.get(r.id);
    return r.ok && r.agentId && thread ? [{ threadId: r.id, agentId: r.agentId, name: thread.name, codexArchived: thread.archived, undone: false }] : [];
  });
  return items.length ? { id, at, items } : null;
}

export interface UndoDeps {
  paseo: string;
  run: Run;
  threads: () => Promise<{ threads: CodexThread[]; error?: string }>;
  restore: (ids: string[]) => Promise<RestoreResult[]>;
  sleep: (ms: number) => Promise<void>;
  delays?: readonly number[];
}

export interface UndoOutcome {
  threadId: string;
  ok: boolean;
  error?: string;
  codexRestored?: boolean;
}

/**
 * Archives the agents an import made. Paseo's own archive also archives the same thread in Codex, and
 * does so a moment later, so the threads the user had not archived are restored and then checked.
 */
export async function undoBatch(batch: LogBatch, deps: UndoDeps): Promise<UndoOutcome[]> {
  const results: UndoOutcome[] = [];
  const archived: string[] = [];
  const keep = new Map<string, boolean>();
  for (const item of batch.items.filter((i) => !i.undone)) {
    const done = await deps.run(deps.paseo, ["archive", item.agentId]);
    if (!done.ok) {
      results.push({ threadId: item.threadId, ok: false, error: done.error });
      continue;
    }
    archived.push(item.threadId);
    if (!item.codexArchived) keep.set(item.threadId, true);
  }
  const watched = [...keep.keys()];
  if (watched.length) {
    let clean = 0;
    for (const delay of deps.delays ?? [1000, 3000, 6000]) {
      await deps.sleep(delay);
      const { threads } = await deps.threads();
      const stuck = watched.filter((id) => threads.find((t) => t.id === id)?.archived);
      if (!stuck.length) {
        if (++clean >= 2) break;
        continue;
      }
      clean = 0;
      await deps.restore(stuck);
    }
  }
  const final = watched.length ? await deps.threads() : { threads: [] as CodexThread[], error: undefined };
  for (const threadId of archived) {
    if (!keep.has(threadId)) {
      results.push({ threadId, ok: true });
      continue;
    }
    const still = final.error ? true : (final.threads.find((t) => t.id === threadId)?.archived ?? true);
    results.push({ threadId, ok: true, codexRestored: !still });
  }
  return results;
}

const fsLog = {
  read: (path: string): string | null => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return null;
    }
  },
  write: (path: string, data: string) => {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, data);
    renameSync(tmp, path);
  },
};

export interface CodexImportDeps {
  findPaseo?: () => string | null;
  run?: Run;
  openDb?: OpenDb;
  unarchive?: (command: string, ids: string[]) => Promise<Array<{ threadId: string; ok: boolean; error?: string }>>;
  sleep?: (ms: number) => Promise<void>;
}

export function registerCodexImport(server: PluginServerContext, codexCommand: () => Promise<string | null>, deps: CodexImportDeps = {}) {
  const codexHome = () => process.env.CODEX_HOME || join(homedir(), ".codex");
  const paseoHome = () => process.env.PASEO_HOME || join(homedir(), ".paseo");
  const locatePaseo = deps.findPaseo ?? (() => findPaseo(homedir(), process.env.PATH ?? "", { exists: (p) => existsSync(p) }));
  const execPaseo = deps.run ?? runPaseo;
  const dbOpener = deps.openDb ?? openSqlite;
  const doUnarchive =
    deps.unarchive ??
    ((command: string, ids: string[]) =>
      unarchiveThreads(command, ids, (cmd, args) => spawnProcess(cmd, args, { stdio: "pipe", env: process.env }) as unknown as ChildLike));
  const wait = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

  const logPath = join(paseoHome(), "plugin-data", "session-atlas", "import-log.json");
  const legacyLogPath = join(paseoHome(), "plugin-data", "codex-sidebar", "import-log.json");
  const logStore = new LogStore(logPath, {
    read: (path: string) => fsLog.read(path) ?? (path === logPath ? fsLog.read(legacyLogPath) : null),
    write: fsLog.write,
  });
  const paths = server.registerSettings(importPathsSettings);
  const maps = async (): Promise<PathMap[]> => {
    const state = await paths.read();
    return state.status === "ready" ? state.values.maps : [];
  };
  const threadsNow = async () => readThreads(codexHome(), knownSessions(paseoHome()), env(), dbOpener, await maps());
  const env = (): Env => ({
    list: (d) => readdirSync(d),
    exists: (p) => existsSync(p),
    isDir: (p) => {
      try {
        return statSync(p).isDirectory();
      } catch {
        return false;
      }
    },
    readState: () => JSON.parse(readFileSync(join(codexHome(), ".codex-global-state.json"), "utf8")),
  });
  server.handle(codexThreads, () => threadsNow());
  server.handle(codexRepairs, async () => {
    const { threads, error } = await threadsNow();
    return { items: repairItems(threads, knownAgents(paseoHome())), ...(error ? { error } : {}) };
  });
  server.handle(codexRepair, async ({ items }) => {
    const command = locatePaseo();
    if (!command) return { results: items.map((i) => ({ threadId: i.threadId, ok: false, error: "找不到 paseo 命令行工具" })) };
    const { threads } = await threadsNow();
    return { results: await repairThreads(items, threads, () => knownAgents(paseoHome()), command, execPaseo) };
  });
  server.handle(codexImport, async ({ items }) => {
    const command = locatePaseo();
    if (!command) return { results: items.map((i) => ({ id: i.id, ok: false, error: "找不到 paseo 命令行工具" })) };
    const { threads } = await threadsNow();
    const results = await importThreads(items, threads, command, execPaseo);
    const known = knownSessions(paseoHome());
    const complete = results.map((r) => (r.ok && !r.agentId && known.get(r.id) ? { ...r, agentId: known.get(r.id) } : r));
    const batch = newBatch(complete, threads, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, Date.now());
    if (batch) {
      try {
        await logStore.update((log) => addBatch(log, batch));
      } catch (e) {
        console.log(`[codex-import] could not write the import log: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return { results: complete };
  });
  server.handle(codexLog, () => ({ batches: logStore.read().batches }));
  server.handle(codexUndo, async ({ batchId }) => {
    const batch = logStore.read().batches.find((b) => b.id === batchId);
    if (!batch) return { results: [], error: "找不到这次导入的记录" };
    const command = locatePaseo();
    if (!command) return { results: [], error: "找不到 paseo 命令行工具" };
    const results = await undoBatch(batch, {
      paseo: command,
      run: execPaseo,
      threads: () => threadsNow(),
      restore: async (ids) => {
        const codex = await codexCommand();
        if (!codex) return ids.map((threadId) => ({ threadId, ok: false, error: "找不到 codex 命令行工具" }));
        return doUnarchive(codex, ids);
      },
      sleep: wait,
    });
    await logStore.update((log) => markUndone(log, batchId, results.filter((r) => r.ok).map((r) => r.threadId)));
    return { results };
  });
  return () => {};
}
