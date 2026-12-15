export type Schedule = (fn: () => void, ms: number) => unknown;
export type Cancel = (handle: unknown) => void;

/**
 * Collects thread ids that Paseo has just archived and restores them in a few passes after the first
 * one arrives. Paseo archives the Codex thread around the same moment the hook fires, so the first
 * pass can come too early; later passes catch it. A burst (closing many tabs) shares the same passes.
 */
export class Restorer {
  private ids = new Set<string>();
  private handles: unknown[] = [];
  private disposed = false;
  private run: (ids: string[]) => Promise<void>;
  private delaysMs: readonly number[];
  private schedule: Schedule;
  private cancel: Cancel;

  constructor(
    run: (ids: string[]) => Promise<void>,
    delaysMs: readonly number[] = [500, 3000, 8000],
    schedule: Schedule = (fn, ms) => setTimeout(fn, ms),
    cancel: Cancel = (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  ) {
    this.run = run;
    this.delaysMs = delaysMs;
    this.schedule = schedule;
    this.cancel = cancel;
  }

  add(threadId: string) {
    if (this.disposed) return;
    this.ids.add(threadId);
    if (this.handles.length > 0) return;
    this.delaysMs.forEach((ms, i) => {
      const last = i === this.delaysMs.length - 1;
      this.handles.push(
        this.schedule(() => {
          const batch = [...this.ids];
          if (last) {
            this.ids.clear();
            this.handles = [];
          }
          if (batch.length > 0) void this.run(batch).catch(() => undefined);
        }, ms),
      );
    });
  }

  dispose() {
    this.disposed = true;
    for (const h of this.handles) this.cancel(h);
    this.handles = [];
    this.ids.clear();
  }
}
