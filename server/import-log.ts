import { logBatch, type LogBatch, type LogItem } from "../shared/codex-import.ts";
import { z } from "zod";

const MAX_BATCHES = 50;

const file = z.object({ version: z.literal(1), batches: z.array(logBatch) });

export interface LogFile {
  version: 1;
  batches: LogBatch[];
}

export const EMPTY_LOG: LogFile = { version: 1, batches: [] };

/** The log as stored. A missing, damaged or unknown file reads as an empty log rather than blocking imports. */
export function parseLog(raw: string | null): LogFile {
  if (!raw) return EMPTY_LOG;
  try {
    const parsed = file.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : EMPTY_LOG;
  } catch {
    return EMPTY_LOG;
  }
}

/** Newest first, keeping only the most recent batches. */
export function addBatch(log: LogFile, batch: LogBatch): LogFile {
  return { version: 1, batches: [batch, ...log.batches.filter((b) => b.id !== batch.id)].slice(0, MAX_BATCHES) };
}

export function markUndone(log: LogFile, batchId: string, threadIds: readonly string[]): LogFile {
  const done = new Set(threadIds);
  return {
    version: 1,
    batches: log.batches.map((b) => (b.id === batchId ? { ...b, items: b.items.map((i): LogItem => (done.has(i.threadId) ? { ...i, undone: true } : i)) } : b)),
  };
}

export interface LogFs {
  read(path: string): string | null;
  write(path: string, data: string): void;
}

/** One JSON file, written whole through a temporary file so a crash never leaves half a log. Updates run one after another. */
export class LogStore {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly path: string;
  private readonly fs: LogFs;

  constructor(path: string, fs: LogFs) {
    this.path = path;
    this.fs = fs;
  }

  read(): LogFile {
    return parseLog(this.fs.read(this.path));
  }

  update(change: (log: LogFile) => LogFile): Promise<LogFile> {
    const next = this.queue.then(() => {
      const updated = change(this.read());
      this.fs.write(this.path, JSON.stringify(updated));
      return updated;
    });
    this.queue = next.catch(() => undefined);
    return next;
  }
}
