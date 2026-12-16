import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getPaseoClient, type PluginClientContext } from "@getpaseo/plugin/client";
import { loadSessionData, pingHost, type Statics } from "../model/data.ts";
import { startLagProbe } from "../model/lag-probe.ts";
import { withTimeout } from "../model/timeout.ts";
import { applyAgentTitleUpdate, dataSignature, decodeCache, encodeCache, resolveSessions, type AgentUpdateLike, type SessionData } from "../model/session-data.ts";
import type { Rules } from "../model/rules.ts";
import type { Session } from "../model/model.ts";

const FALLBACK_REFRESH_MS = 120_000;
const MIN_RELOAD_GAP_MS = 3000;
const LOAD_TIMEOUT_MS = 30_000;
const CACHE_WRITE_GAP_MS = 20_000;

export interface LoadState {
  sessions: Session[] | null;
  data: SessionData | null;
  error: string | null;
  refresh: () => void;
  /** The list is the whole list: counts can be trusted. False only while a first launch shows just the active sessions. */
  complete: boolean;
  timings: string;
}

/**
 * Keeps the session list up to date. A saved copy draws the whole list at once; a fresh load then
 * replaces it. Reload requests that arrive while a load is running wait for it instead of cancelling it.
 */
export function useSessions(client: PluginClientContext, hostId: string | null, rules: Rules, cache: { text: string | null; save: (text: string) => void }): LoadState {
  const [data, setData] = useState<SessionData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [complete, setComplete] = useState(false);
  const [timings, setTimings] = useState("");
  const signature = useRef("");
  const haveWhole = useRef(false);
  const statics = useRef<Statics | null>(null);
  const running = useRef(false);
  const again = useRef(false);
  const lastStart = useRef(0);
  const lastWrite = useRef(0);
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const controller = useRef<AbortController | null>(null);
  const cacheRef = useRef(cache);
  cacheRef.current = cache;
  const runRef = useRef<() => Promise<void>>(async () => undefined);
  const dataRef = useRef<SessionData | null>(null);
  dataRef.current = data;

  useEffect(() => {
    if (!hostId || haveWhole.current || cache.text === null) return;
    const saved = decodeCache(cache.text, hostId);
    if (!saved) return;
    haveWhole.current = true;
    signature.current = dataSignature(saved);
    setData(saved);
    setComplete(true);
  }, [hostId, cache.text]);

  const run = useCallback(async () => {
    const lifetime = controller.current;
    if (!hostId || !lifetime) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    const signal = lifetime.signal;
    try {
      do {
        again.current = false;
        lastStart.current = Date.now();
        const steps: string[] = [];
        const started = Date.now();
        const lag = startLagProbe();
        void pingHost(client).then((ms) => steps.push(`往返 ${(ms / 1000).toFixed(1)}s`));
        const loaded = await withTimeout(loadSessionData(client, hostId, signal, {
          statics: statics.current,
          onTiming: (step, ms) => steps.push(`${step} ${(ms / 1000).toFixed(1)}s`),
          onPartial: (partial) => {
            if (signal.aborted || haveWhole.current) return;
            setData(partial);
          },
        }), LOAD_TIMEOUT_MS, "加载会话超时，将自动重试");
        const worstLag = lag.stop();
        if (!loaded || signal.aborted) break;
        statics.current = { known: loaded.known, scratch: loaded.scratch };
        haveWhole.current = true;
        const next = dataSignature(loaded);
        if (next !== signature.current) {
          signature.current = next;
          setData(loaded);
        }
        setComplete(true);
        setError(null);
        setTimings(`加载 ${((Date.now() - started) / 1000).toFixed(1)}s，主线程最长卡顿 ${(worstLag / 1000).toFixed(1)}s：${steps.join("，")}`);
        if (cacheRef.current.text !== null && Date.now() - lastWrite.current >= CACHE_WRITE_GAP_MS) {
          const encoded = encodeCache(hostId, loaded);
          if (encoded !== cacheRef.current.text) {
            lastWrite.current = Date.now();
            cacheRef.current.save(encoded);
          }
        }
      } while (again.current && !signal.aborted);
    } catch (e) {
      if (!signal.aborted) {
        setError(e instanceof Error ? e.message : String(e));
        if (!pendingTimer.current) {
          pendingTimer.current = setTimeout(() => {
            pendingTimer.current = null;
            void runRef.current();
          }, 5000);
        }
      }
    } finally {
      running.current = false;
    }
  }, [client, hostId]);

  runRef.current = run;

  useEffect(() => {
    controller.current = new AbortController();
    void run();
    return () => {
      controller.current?.abort();
      if (pendingTimer.current) clearTimeout(pendingTimer.current);
      pendingTimer.current = null;
    };
  }, [run]);

  const refresh = useCallback(() => {
    if (pendingTimer.current) return;
    const wait = Math.max(0, lastStart.current + MIN_RELOAD_GAP_MS - Date.now());
    pendingTimer.current = setTimeout(() => {
      pendingTimer.current = null;
      void run();
    }, wait);
  }, [run]);

  useEffect(() => {
    const timer = setInterval(refresh, FALLBACK_REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  /** A title changed elsewhere, such as by Better Paseo auto-rename or a Paseo tab, updates immediately without waiting for the next scheduled reload. */
  useEffect(() => {
    if (!hostId) return;
    let cancelled = false;
    let release: (() => Promise<void> | void) | null = null;
    let unsubscribe: (() => void) | undefined;
    try {
      const paseo = getPaseoClient(hostId);
      unsubscribe = paseo.agents.subscribe((update) => {
        const applied = applyAgentTitleUpdate(dataRef.current, update as AgentUpdateLike);
        if (applied.changed) {
          signature.current = dataSignature(applied.data);
          setData(applied.data);
        } else if (applied.needsRefresh) {
          refresh();
        }
      });
      // `agents.subscribe` only receives events while a daemon `observeAgents` stream is open on this client.
      void paseo.agents
        .list({
          filter: { includeArchived: true, excludeSubagents: true },
          page: { limit: 1 },
          subscribe: {},
        })
        .then((result) => {
          const sub = result.subscription;
          if (cancelled) {
            void sub?.release().catch(() => undefined);
          } else {
            release = () => sub?.release();
          }
        })
        .catch(() => undefined);
    } catch {
      return undefined;
    }
    return () => {
      cancelled = true;
      unsubscribe?.();
      const stop = release;
      release = null;
      if (stop) void Promise.resolve(stop()).catch(() => undefined);
    };
  }, [hostId, refresh]);

  const sessions = useMemo(() => (data ? resolveSessions(data, rules) : null), [data, rules]);
  return { sessions, data, error, refresh, complete, timings };
}
