import { createInterface } from "node:readline";

export interface ChildLike {
  stdin: { write(chunk: string): unknown; end(): unknown };
  stdout: NodeJS.ReadableStream;
  kill(signal?: NodeJS.Signals): unknown;
  on(event: "exit" | "error", listener: (...args: unknown[]) => void): unknown;
}

export type SpawnFn = (command: string, args: string[]) => ChildLike;

export interface RestoreResult {
  threadId: string;
  ok: boolean;
  error?: string;
}

const REQUEST_TIMEOUT_MS = 15_000;

type Request = (method: string, params: unknown) => Promise<unknown>;

/** Starts `codex app-server`, performs the handshake, runs `run` with a request function, and always cleans up. */
async function withAppServer<T>(command: string, spawn: SpawnFn, timeoutMs: number, run: (request: Request) => Promise<T>): Promise<T> {
  const child = spawn(command, ["app-server"]);
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  let closed = false;
  const failAll = (message: string) => {
    closed = true;
    for (const [, p] of pending) {
      clearTimeout(p.timer);
      p.reject(new Error(message));
    }
    pending.clear();
  };
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    let msg: { id?: number; method?: string; error?: { message?: string }; result?: unknown };
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (typeof msg.id !== "number" || msg.method) return;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error) p.reject(new Error(msg.error.message ?? "request failed"));
    else p.resolve(msg.result);
  });
  child.on("exit", () => failAll("codex app-server exited"));
  child.on("error", (e) => failAll(e instanceof Error ? e.message : String(e)));

  let nextId = 1;
  const request: Request = (method, params) =>
    new Promise<unknown>((resolve, reject) => {
      if (closed) return reject(new Error("codex app-server is not running"));
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ id, method, params }) + "\n");
    });

  try {
    await request("initialize", { clientInfo: { name: "codex-sidebar", title: "Codex sessions plugin", version: "0.1.0" } });
    child.stdin.write(JSON.stringify({ method: "initialized" }) + "\n");
    return await run(request);
  } finally {
    lines.close();
    try {
      child.stdin.end();
    } catch {
      // already closed
    }
    child.kill();
  }
}

/**
 * Restores Codex threads through `codex app-server` (JSON-RPC, one message per line):
 * initialize, then thread/unarchive for each id. A thread that is not archived makes Codex answer
 * with an error; that is a normal outcome here and is reported, not thrown.
 */
export async function unarchiveThreads(
  command: string,
  threadIds: readonly string[],
  spawn: SpawnFn,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<RestoreResult[]> {
  const results: RestoreResult[] = [];
  try {
    await withAppServer(command, spawn, timeoutMs, async (request) => {
      for (const threadId of threadIds) {
        try {
          await request("thread/unarchive", { threadId });
          results.push({ threadId, ok: true });
        } catch (e) {
          results.push({ threadId, ok: false, error: e instanceof Error ? e.message : String(e) });
        }
      }
    });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    for (const threadId of threadIds) if (!results.some((r) => r.threadId === threadId)) results.push({ threadId, ok: false, error });
  }
  return results;
}

/** Gives a Codex thread its name through thread/name/set, the same call the desktop app uses. */
export async function setThreadName(command: string, threadId: string, name: string, spawn: SpawnFn, timeoutMs = REQUEST_TIMEOUT_MS): Promise<void> {
  await withAppServer(command, spawn, timeoutMs, async (request) => {
    await request("thread/name/set", { threadId, name });
  });
}
