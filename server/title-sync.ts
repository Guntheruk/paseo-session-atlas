import type { PluginHookContext, PluginServerContext } from "@getpaseo/plugin/server";
import { syncProviderName, type ProviderRenamer, type RenameTarget, type SyncResult } from "./rename-sync.ts";

type PaseoApi = PluginHookContext["paseo"];

export interface TrackedAgentSnapshot {
  id: string;
  title?: string | null;
  provider?: string | null;
  background?: boolean | null;
  parentAgentId?: string | null;
  labels?: Readonly<Record<string, string>> | null;
  persistence?: { sessionId?: string | null } | null;
}

export type TrackedAgentUpdate =
  | { kind: "upsert"; agent: TrackedAgentSnapshot }
  | { kind: "remove"; agentId: string }
  | { kind: string };

export interface TitleSyncTrackerOptions {
  renamers: readonly ProviderRenamer[];
  onResult?: (agentId: string, target: RenameTarget, result: SyncResult) => void;
}

/**
 * Tracks known agent titles and dispatches provider-side rename sync whenever an already-known
 * non-background, non-subagent session receives a new non-empty title from any source (Paseo UI,
 * Better Paseo auto-title, CLI, MCP). Writes are serialized per agent with latest-wins coalescing.
 */
export class TitleSyncTracker {
  private readonly knownTitles = new Map<string, string>();
  private readonly inFlight = new Set<string>();
  private readonly pending = new Map<string, RenameTarget>();
  private readonly renamers: readonly ProviderRenamer[];
  private readonly onResult?: (agentId: string, target: RenameTarget, result: SyncResult) => void;

  constructor(options: TitleSyncTrackerOptions) {
    this.renamers = options.renamers;
    this.onResult = options.onResult;
  }

  /** Records initial baseline titles without triggering provider sync; keeps any newer live title already recorded. */
  seed(agents: readonly TrackedAgentSnapshot[]): void {
    for (const agent of agents) {
      if (this.isIgnored(agent)) continue;
      if (!this.knownTitles.has(agent.id)) {
        this.knownTitles.set(agent.id, (agent.title ?? "").trim());
      }
    }
  }

  /** Marks a title already synced by our own rename RPC so the daemon's echo does not sync twice. */
  markSynced(agentId: string, title: string): void {
    this.knownTitles.set(agentId, title.trim());
  }

  /** Processes a single daemon `agent_update` event. */
  handleUpdate(update: TrackedAgentUpdate): void {
    if (update.kind === "remove") {
      const agentId = (update as { agentId?: string }).agentId;
      if (agentId) {
        this.knownTitles.delete(agentId);
        this.pending.delete(agentId);
      }
      return;
    }
    if (update.kind !== "upsert") return;
    const agent = (update as { agent?: TrackedAgentSnapshot }).agent;
    if (!agent || this.isIgnored(agent)) return;

    const nextTitle = (agent.title ?? "").trim();
    if (!this.knownTitles.has(agent.id)) {
      // First time seeing this agent (e.g. brand-new session with provisional title): establish baseline only.
      this.knownTitles.set(agent.id, nextTitle);
      return;
    }

    const prevTitle = this.knownTitles.get(agent.id) ?? "";
    this.knownTitles.set(agent.id, nextTitle);
    if (!nextTitle || nextTitle === prevTitle) return;

    const provider = (agent.provider ?? "").trim();
    if (!provider) return;

    const target: RenameTarget = {
      provider,
      sessionId: (agent.persistence?.sessionId ?? "").trim(),
      labels: agent.labels,
      name: nextTitle,
    };
    this.enqueue(agent.id, target);
  }

  /** Resolves once all currently queued sync operations have settled (useful in tests). */
  async flush(): Promise<void> {
    while (this.inFlight.size > 0 || this.pending.size > 0) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  private isIgnored(agent: TrackedAgentSnapshot): boolean {
    return Boolean(agent.background) || Boolean(agent.parentAgentId);
  }

  private enqueue(agentId: string, target: RenameTarget): void {
    if (this.inFlight.has(agentId)) {
      // Latest-wins coalescing while a rename for this agent is already running.
      this.pending.set(agentId, target);
      return;
    }
    this.inFlight.add(agentId);
    void this.drain(agentId, target);
  }

  private async drain(agentId: string, initial: RenameTarget): Promise<void> {
    let current: RenameTarget | undefined = initial;
    try {
      while (current) {
        const result = await syncProviderName(current, this.renamers);
        this.onResult?.(agentId, current, result);
        current = this.pending.get(agentId);
        if (current) this.pending.delete(agentId);
      }
    } finally {
      this.inFlight.delete(agentId);
    }
  }
}

export interface TitleSyncHandle {
  ensure(paseo: PaseoApi | undefined): void;
  markSynced(agentId: string, title: string): void;
  stop(): void;
}

const PAGE_LIMIT = 200;

/**
 * Watches daemon `agent_update` events in the background and syncs external title changes
 * (Paseo UI rename, Better Paseo auto-rename, CLI/MCP rename) back to the owning coding agent.
 */
export function registerTitleSync(
  server: PluginServerContext,
  renamers: readonly ProviderRenamer[],
  deps: { log?: (message: string) => void } = {},
): TitleSyncHandle {
  const log = deps.log ?? ((msg: string) => console.log(`[title-sync] ${msg}`));
  const tracker = new TitleSyncTracker({
    renamers,
    onResult: (agentId, target, result) => {
      if (result.status === "synced") {
        log(`synced ${target.provider} (${agentId}) -> "${target.name}"`);
      } else if (result.status === "failed") {
        log(`failed ${target.provider} (${agentId}): ${result.error}`);
      }
    },
  });

  let disposed = false;
  let started = false;
  let unsubscribe: (() => void) | null = null;
  let releaseSub: (() => Promise<void>) | null = null;

  const ensure = (paseo: PaseoApi | undefined) => {
    if (disposed || started || !paseo) return;
    started = true;
    void start(paseo).catch((error: unknown) => {
      started = false;
      log(`watcher failed to start: ${error instanceof Error ? error.message : String(error)}`);
    });
  };

  async function start(paseo: PaseoApi): Promise<void> {
    unsubscribe = paseo.agents.subscribe((update) => {
      if (!disposed) tracker.handleUpdate(update as unknown as TrackedAgentUpdate);
    });
    const first = await paseo.agents.list({
      filter: { includeArchived: true, excludeSubagents: true },
      sort: [{ key: "updated_at", direction: "desc" }],
      page: { limit: PAGE_LIMIT },
      subscribe: {},
    });
    if (disposed) {
      await first.subscription.release().catch(() => undefined);
      return;
    }
    releaseSub = () => first.subscription.release();
    tracker.seed(first.entries.map((entry) => entry.agent as unknown as TrackedAgentSnapshot));

    // Seed remaining pages into the baseline so renames on older/archived agents are also detected.
    let cursor = first.pageInfo.hasMore ? (first.pageInfo.nextCursor ?? undefined) : undefined;
    const seenCursors = new Set<string>();
    while (cursor && !disposed) {
      if (seenCursors.has(cursor)) break;
      seenCursors.add(cursor);
      const page = await paseo.agents.list({
        filter: { includeArchived: true, excludeSubagents: true },
        sort: [{ key: "updated_at", direction: "desc" }],
        page: { limit: PAGE_LIMIT, cursor },
      });
      if (disposed) break;
      tracker.seed(page.entries.map((entry) => entry.agent as unknown as TrackedAgentSnapshot));
      cursor = page.pageInfo.hasMore ? (page.pageInfo.nextCursor ?? undefined) : undefined;
    }
  }

  // Notification-only hooks wake the watcher without triggering agent reopens on plugin reload.
  const stopCreate = server.addHook("agent.create.after", async (_event, context) => {
    ensure(context.paseo);
  });
  const stopTurnBefore = server.addHook("agent.turn.before", async (_event, context) => {
    ensure(context.paseo);
  });
  const stopTurnAfter = server.addHook("agent.turn.after", async (_event, context) => {
    ensure(context.paseo);
  });

  return {
    ensure,
    markSynced: (agentId, title) => tracker.markSynced(agentId, title),
    stop() {
      disposed = true;
      stopCreate();
      stopTurnBefore();
      stopTurnAfter();
      unsubscribe?.();
      unsubscribe = null;
      const release = releaseSub;
      releaseSub = null;
      if (release) void release().catch(() => undefined);
    },
  };
}
