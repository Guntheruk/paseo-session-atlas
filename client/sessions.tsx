import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, ScrollView, Text, View } from "react-native";
import {
  getPaseoClient,
  useAgent,
  useAgents,
  useWorkspaces,
  useHosts,
  useSettings,
  type AgentRef,
  type PluginClientContext,
  type PluginSidebarViewProps,
} from "@getpaseo/plugin/client";
import { Icon, ProviderIcon } from "@getpaseo/plugin/client/ui";
import { preferences, type SidebarSettings } from "../shared/preferences.ts";
import { organizationSettings, type OrganizationSettings } from "../shared/organization.ts";
import { planMigration } from "./organization.ts";
import { loadSessionData, pingHost, type Statics } from "./data.ts";
import { startLagProbe } from "./lag-probe.ts";
import { withTimeout } from "./timeout.ts";
import { bindSessionContextMenu, scrollToSessionRow, sessionRowProps } from "./web.ts";
import { dataSignature, decodeCache, encodeCache, knownTitles, resolveSessions, updateChangesList, type SessionData } from "./session-data.ts";
import { sessionCacheSettings } from "../shared/session-cache.ts";
import {
  EMPTY_RULES,
  addAlias,
  addRoot,
  aliasError,
  aliasesOf,
  clearMove,
  isNotProject,
  moveSession,
  removeAlias,
  removeRoot,
  rootError,
  rootsOf,
  setNotProject,
  pruneMoves,
  renameInList,
  restoreName,
  ruleCount,
  type Rules,
} from "./rules.ts";
import { planMerge, planRename } from "./actions.ts";
import { DEFAULT_KEY, isMarkedDefault, pickDefaultWorkspace, primaryRoot, type WorkspaceLite } from "./default-workspace.ts";
import { NewSessionMenu, ProjectMenu, RulesMenu, SessionMenu } from "./menus.tsx";
import { ImportMenu } from "./import-menu.tsx";
import { SearchMenu } from "./search-menu.tsx";
import { revealPlan } from "./reveal.ts";
import { codexImport, codexLog, codexRepair, codexRepairs, codexThreads, codexUndo } from "../shared/codex-import.ts";
import { agentRename, titleError } from "../shared/agent-rename.ts";
import { scratchEnsure } from "../shared/scratch.ts";
import { registrySettings } from "../shared/registry.ts";
import {
  GROUP_LIMIT,
  NO_PROJECT,
  OTHER,
  makeCompare,
  buildLayout,
  formatTime,
  hideProject,
  hideSession,
  moveInOrder,
  pinProject,
  pinSession,
  dotKind,
  summaryKind,
  type DotKind,
  toSession,
  toggled,
  visibleItems,
  type Group,
  type HiddenGroup,
  type ProjectSort,
  bucketByWorkspace,
  type Session,
  type SessionSort,
  type ZoneSorts,
} from "./model.ts";
import { HOVER_ALPHA, SELECTED_ALPHA, tint } from "./tint.ts";
import { MarqueeText } from "./marquee.tsx";
import { restoreAgent } from "./restore.ts";
import { solidPin } from "./icons.ts";
import { DropLine, Grip, useReorder, type Reorder } from "./drag.tsx";
import { placeInOrder } from "./order.ts";
import { HoverContext, HoverStore, useRowHover } from "./hover.ts";
import { DEFAULT_APPEARANCE, TOOL_HEIGHT, TOUCH_TOOL, lineHeightFor, resolveStyles, rowHeight, type TitleStyle, type TitleStyles } from "./appearance.ts";

const collatorFor = makeCompare();

const FALLBACK_REFRESH_MS = 120_000;
const PAGE = 100;
const ICON = 14;
const GAP = 6;
const PAD = 12;
const INDENT = PAD + ICON + GAP;

const PROJECT_SORTS: { value: ProjectSort; label: string }[] = [
  { value: "manual", label: "手动" },
  { value: "name", label: "名称" },
  { value: "recent", label: "最近" },
];
const SESSION_SORTS: { value: SessionSort; label: string }[] = [
  { value: "manual", label: "手动" },
  { value: "name", label: "名称" },
  { value: "activity", label: "智能体活动" },
];

const MIN_RELOAD_GAP_MS = 3000;
const LOAD_TIMEOUT_MS = 30_000;
const CACHE_WRITE_GAP_MS = 20_000;

interface LoadState {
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
function useSessions(client: PluginClientContext, hostId: string | null, rules: Rules, cache: { text: string | null; save: (text: string) => void }): LoadState {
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

  /** A title changed elsewhere, such as in a Paseo tab, shows up without waiting for the next scheduled reload. */
  useEffect(() => {
    if (!hostId) return;
    try {
      return getPaseoClient(hostId).agents.subscribe((update) => {
        if (updateChangesList(knownTitles(dataRef.current), update as never)) refresh();
      });
    } catch {
      return undefined;
    }
  }, [hostId, refresh]);

  const sessions = useMemo(() => (data ? resolveSessions(data, rules) : null), [data, rules]);
  return { sessions, data, error, refresh, complete, timings };
}

export function CodexSessions({ client, view }: { client: PluginClientContext; view: PluginSidebarViewProps }) {
  const { theme, navigation, active } = view;
  const hosts = useHosts();
  const hostId = hosts.find((h) => h.status === "online")?.serverId ?? null;
  const settings = useSettings(preferences);
  const orgSettings = useSettings(organizationSettings);
  const registryState = useSettings(registrySettings);
  const rules = useMemo<Rules>(() => (registryState.status === "ready" ? registryState.values : EMPTY_RULES), [registryState]);
  const cacheState = useSettings(sessionCacheSettings);
  const cacheRef = useRef(cacheState);
  cacheRef.current = cacheState;
  const cache = useMemo(
    () => ({
      text: cacheState.status === "ready" ? cacheState.values.json : null,
      save: (text: string) => {
        const c = cacheRef.current;
        if (c.status === "ready") void c.save({ json: text }, c.revision);
      },
    }),
    [cacheState.status === "ready" ? cacheState.values.json : null],
  );
  const { sessions, data, error, refresh, complete, timings } = useSessions(client, hostId, rules, cache);
  const live = useAgents({ where: (a) => !a.background });
  const liveById = useMemo(() => new Map<string, AgentRef>(live.map((ref) => [ref.id, ref])), [live]);

  const [opening, setOpening] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const hoverStore = useMemo(() => new HoverStore(), []);

  const latest = useRef(settings);
  latest.current = settings;
  const latestOrg = useRef(orgSettings);
  latestOrg.current = orgSettings;
  /** Per-device preferences: folding. */
  const saveDevice = useCallback((change: (v: SidebarSettings) => Partial<SidebarSettings>) => {
    const st = latest.current;
    if (st.status !== "ready") return;
    void st.save({ ...st.values, ...change(st.values) }, st.revision);
  }, []);
  /** How the list is organized: shared by every client of this host. */
  const saveOrg = useCallback((change: (v: OrganizationSettings) => Partial<OrganizationSettings>) => {
    const st = latestOrg.current;
    if (st.status !== "ready") return;
    void st.save({ ...st.values, ...change(st.values) }, st.revision);
  }, []);

  const projectsReorder = useReorder((id, to, ids) =>
    saveOrg((v) => ({ projectOrder: placeInOrder(v.projectOrder, ids, id, to) })),
  );
  const hiddenReorder = useReorder((id, to, ids) =>
    saveOrg((v) => ({ hiddenProjectOrder: placeInOrder(v.hiddenProjectOrder, ids, id, to) })),
  );

  const values = orgSettings.status === "ready" ? orgSettings.values : null;

  const migrating = useRef(false);
  useEffect(() => {
    if (migrating.current || settings.status !== "ready" || orgSettings.status !== "ready") return;
    const plan = planMigration(settings.values, orgSettings.values);
    if (plan.action === "none") return;
    migrating.current = true;
    const copied = plan.action === "copy" ? (plan.values as unknown as Partial<OrganizationSettings>) : {};
    void orgSettings.save({ ...orgSettings.values, ...copied, migrated: true }, orgSettings.revision);
  }, [settings, orgSettings]);

  const activeId = active.agent?.id ?? null;
  const liveSignature = useMemo(() => live.map((r) => r.id).sort().join(","), [live]);
  useEffect(() => {
    const timer = setTimeout(refresh, 400);
    return () => clearTimeout(timer);
  }, [liveSignature, activeId, refresh]);

  useEffect(() => {
    if (!opening) return;
    const ref = liveById.get(opening);
    if (!ref) return;
    setOpening(null);
    navigation.openAgent(ref);
  }, [opening, liveById, navigation]);

  const sorts: ZoneSorts = useMemo(
    () => ({
      pinned: {
        projectSort: "recent",
        projectOrder: [],
        sessionSort: values?.pinnedSessionSort ?? "activity",
        sessionOrder: values?.pinnedOrder ?? [],
      },
      projects: {
        projectSort: values?.projectSort ?? "recent",
        projectOrder: values?.projectOrder ?? [],
        sessionSort: values?.projectSessionSort ?? "activity",
        sessionOrder: values?.projectSessionOrder ?? [],
      },
      hidden: {
        projectSort: values?.hiddenProjectSort ?? "recent",
        projectOrder: values?.hiddenProjectOrder ?? [],
        sessionSort: values?.hiddenSessionSort ?? "activity",
        sessionOrder: values?.hiddenSessionOrder ?? [],
      },
    }),
    [values],
  );
  const layoutState = useMemo(
    () => ({
      archived: values?.archived ?? [],
      pinnedSessions: values?.pinnedSessions ?? [],
      pinnedProjects: values?.pinnedProjects ?? [],
      hiddenProjects: values?.hiddenProjects ?? [],
    }),
    [values],
  );
  const layout = useMemo(() => buildLayout(sessions ?? [], layoutState, sorts), [sessions, layoutState, sorts]);

  const workspaceRefs = useWorkspaces();
  const workspaceRefById = useMemo(() => new Map(workspaceRefs.map((r) => [r.id, r])), [workspaceRefs]);
  const [openingWorkspace, setOpeningWorkspace] = useState<string | null>(null);
  useEffect(() => {
    if (!openingWorkspace) return;
    const ref = workspaceRefById.get(openingWorkspace);
    if (ref) {
      setOpeningWorkspace(null);
      navigation.openWorkspace(ref);
      return;
    }
    const timer = setTimeout(() => {
      setOpeningWorkspace(null);
      setMessage("workspace 已准备好，但没能在侧边栏里找到它，请刷新后再试");
    }, 6000);
    return () => clearTimeout(timer);
  }, [openingWorkspace, workspaceRefById, navigation]);

  const unbindContext = useRef<(() => void) | undefined>(undefined);
  const rowRefs = useRef(new Map<string, unknown>());
  const contentRef = useRef<unknown>(null);
  const scrollRef = useRef<ScrollView>(null);
  const bindContext = useCallback((node: unknown) => {
    contentRef.current = node;
    unbindContext.current?.();
    unbindContext.current = node ? bindSessionContextMenu(node, (id) => setMenu({ kind: "session", id })) : undefined;
  }, []);

  type Menu = { kind: "project"; name: string } | { kind: "session"; id: string } | { kind: "rules" } | { kind: "import" } | { kind: "search" } | { kind: "new"; project: string };
  const [menu, setMenu] = useState<Menu | null>(null);
  const [reveal, setReveal] = useState<string | null>(null);
  /** Scrolls to a session once its row is drawn: a folded zone or project draws nothing until it opens, so this keeps trying for a moment. */
  useEffect(() => {
    if (!reveal) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = () => scrollToSessionRow(rowRefs.current.get(reveal), contentRef.current, (y) => scrollRef.current?.scrollTo({ y, animated: true }));
    const attempt = () => {
      if (go()) {
        timer = setTimeout(() => {
          go();
          setReveal(null);
        }, 300);
        return;
      }
      if (++tries >= 25) {
        setReveal(null);
        return;
      }
      timer = setTimeout(attempt, 80);
    };
    timer = setTimeout(attempt, 50);
    return () => clearTimeout(timer);
  }, [reveal]);
  const latestRegistry = useRef(registryState);
  latestRegistry.current = registryState;
  const projectNames = useMemo(() => {
    const names = [...new Set((sessions ?? []).map((s) => s.group))].filter((g) => g !== OTHER && g !== NO_PROJECT);
    names.sort((a, b) => collatorFor(a, b));
    return (sessions ?? []).some((s) => s.group === NO_PROJECT) ? [...names, NO_PROJECT] : names;
  }, [sessions]);
  const commitRules = useCallback(
    async (change: (r: Rules) => Rules, orgChange?: Partial<OrganizationSettings>) => {
      const r = latestRegistry.current;
      if (r.status !== "ready") {
        setMessage("项目规则还没有加载好，请稍后再试");
        return false;
      }
      if (!(await r.save(change(r.values), r.revision))) {
        setMessage("保存冲突：别处刚改过，请再试一次");
        return false;
      }
      if (orgChange) saveOrg(() => orgChange);
      return true;
    },
    [saveOrg],
  );
  const stripProject = (name: string): Partial<OrganizationSettings> => ({
    pinnedProjects: (values?.pinnedProjects ?? []).filter((x) => x !== name),
    hiddenProjects: (values?.hiddenProjects ?? []).filter((x) => x !== name),
  });
  /** Returns the reason it failed, or null when the new title is in place. */
  const renameSession = async (id: string, typed: string): Promise<string | null> => {
    const target = (sessions ?? []).find((x) => x.id === id);
    if (!target) return "找不到这个会话";
    const name = typed.trim();
    if (name === target.title) return null;
    const invalid = titleError(name);
    if (invalid) return invalid;
    try {
      const result = await client.rpc(agentRename, { id, name, provider: target.provider, sessionId: target.sessionId });
      if (!result.ok) return result.error ?? "未知原因";
      refresh();
      setMessage(
        result.sync === "failed"
          ? `Paseo 里的标题已改，但同步到 ${target.provider} 失败：${result.syncNote ?? "未知原因"}`
          : result.sync === "skipped"
            ? `Paseo 里的标题已改。${result.syncNote ?? ""}`
            : null,
      );
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  };
  /** The project's default workspace, created first only when its directory has none. */
  const ensureDefaultWorkspace = async (project: string): Promise<{ id: string } | { error: string }> => {
    if (!data || !hostId) return { error: "还没有读取到会话数据，请稍后再试" };
    let root: string | null;
    let title = project;
    if (project === NO_PROJECT) {
      const scratch = await client.rpc(scratchEnsure, {});
      if (scratch.error) return { error: `无法创建暂存目录 ${scratch.path}：${scratch.error}` };
      root = scratch.path;
      title = "暂存";
    } else {
      const groupById = new Map((sessions ?? []).map((x) => [x.id, x.group]));
      const cwds = data.agents.filter((a) => groupById.get(a.id) === project).map((a) => a.cwd ?? "");
      root = primaryRoot({ project, rules, known: data.known, cwds });
    }
    if (!root) return { error: "还没有确定这个项目的目录，请先在 ⋯ → 目录 里添加一个" };
    const perWorkspace = new Map<string, number>();
    for (const a of data.agents) if (a.workspaceId) perWorkspace.set(a.workspaceId, (perWorkspace.get(a.workspaceId) ?? 0) + 1);
    const lites: WorkspaceLite[] = data.workspaces.map(([id, w]) => ({
      id,
      name: w.name ?? "",
      directory: w.directory ?? w.projectRoot,
      kind: w.kind ?? "directory",
      metadata: w.metadata ?? null,
      agents: perWorkspace.get(id) ?? 0,
    }));
    const found = pickDefaultWorkspace(root, title, lites);
    const mark = { [DEFAULT_KEY]: { default: true, project } };
    try {
      const workspaces = getPaseoClient(hostId).workspaces;
      if (found) {
        if (!isMarkedDefault(found)) void workspaces.ref(found.id).setMetadata(mark).catch(() => undefined);
        return { id: found.id };
      }
      const created = await workspaces.open(root);
      await created.setTitle(title).catch(() => undefined);
      await created.setMetadata(mark).catch(() => undefined);
      refresh();
      return { id: created.id };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  };

  const openDefaultWorkspace = async (project: string) => {
    setMessage(null);
    const result = await ensureDefaultWorkspace(project);
    if ("error" in result) setMessage(`打开 workspace 失败：${result.error}`);
    else setOpeningWorkspace(result.id);
  };

  /** Starts a session in the project's default workspace; returns the reason it failed, or null. */
  const createSession = async (project: string, provider: string, message: string): Promise<string | null> => {
    if (!hostId) return "还没有连接到主机";
    const workspace = await ensureDefaultWorkspace(project);
    if ("error" in workspace) return workspace.error;
    try {
      const agent = await getPaseoClient(hostId).workspaces.ref(workspace.id).agents.create({
        config: { provider },
        ...(message.trim() ? { prompt: message.trim() } : {}),
      });
      saveDevice(() => ({ lastProvider: provider }));
      refresh();
      setOpening(agent.id);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  };

  const [providers, setProviders] = useState<string[]>([]);
  useEffect(() => {
    if (menu?.kind !== "new" || !hostId) return;
    let live = true;
    getPaseoClient(hostId)
      .providers.listAvailable()
      .then((r) => live && setProviders(r.providers.filter((p) => p.available).map((p) => String(p.provider))))
      .catch(() => live && setProviders([]));
    return () => {
      live = false;
    };
  }, [menu?.kind, hostId]);

  /** Returns the reason it failed, or null once the new name is in place. */
  const renameProjectTo = async (current: string, typed: string): Promise<string | null> => {
    if (!values) return "设置还没有加载好";
    if (typed.trim() === current) return null;
    const plan = planRename(rules, values, current, typed, projectNames);
    if ("error" in plan) return plan.error;
    setMessage(null);
    return (await commitRules(() => plan.rules, plan.org)) ? null : "保存失败，请再试一次";
  };
  const now = Date.now();
  const styles = useMemo(
    () => resolveStyles(settings.status === "ready" ? settings.values : DEFAULT_APPEARANCE, theme.colors),
    [settings, theme.colors],
  );

  const open = useCallback(
    async (session: Session) => {
      setMessage(null);
      const ref = liveById.get(session.id);
      if (ref) {
        navigation.openAgent(ref);
        return;
      }
      if (!hostId) return;
      setBusy(session.id);
      try {
        await restoreAgent(getPaseoClient(hostId), session.id);
        setOpening(session.id);
        refresh();
      } catch (e) {
        setMessage(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(null);
      }
    },
    [liveById, navigation, hostId, refresh],
  );

  const muted = theme.colors.foregroundMuted;
  const note = useMemo(() => ({ color: muted, fontSize: 11, paddingHorizontal: PAD, paddingVertical: 8 }), [muted]);

  if (settings.status === "loading" || orgSettings.status === "loading" || sessions === null) {
    return <Text style={note}>{error ?? "加载中…"}</Text>;
  }
  if (settings.status !== "ready") {
    return <Problem note={note} status={settings.status} error={settings.error} reload={settings.reload} reset={settings.reset} />;
  }
  if (orgSettings.status !== "ready") {
    return <Problem note={note} status={orgSettings.status} error={orgSettings.error} reload={orgSettings.reload} reset={orgSettings.reset} />;
  }

  const current = settings.values;
  const org = orgSettings.values;
  // True on phones, narrow windows and touch tablets: no hover, no dragging, finger-sized controls.
  const compact = view.layout.compact || view.layout.platform !== "web";
  const zoneClosed = (key: string) => current.zonesCollapsed.includes(key);
  const toggleZone = (key: string) => saveDevice((v) => ({ zonesCollapsed: toggled(v.zonesCollapsed, key) }));
  const common = {
    view,
    styles,
    now,
    compact,
    busyId: busy,
    activeId,
    liveById,
    byWorkspace: settings.status === "ready" && settings.values.showWorkspaces,
    showCount: complete,
    onNewInProject: (name: string) => setMenu({ kind: "new", project: name }),
    onMenuProject: (name: string) => setMenu({ kind: "project", name }),
    onMenuSession: (id: string) => setMenu({ kind: "session", id }),
    onOpen: open,
    onPinSession: (id: string) => saveOrg((v) => pinSession(v, id)),
    onHideSession: (id: string) => saveOrg((v) => hideSession(v, id)),
  };
  const countOf = (groups: Group[]) => groups.reduce((n, g) => n + g.items.length, 0);
  /** Opens a session found by search, and opens whatever hides its row in the list before scrolling to it. */
  const pickResult = (session: Session) => {
    setMenu(null);
    const plan = revealPlan(session.id, layout, { zonesCollapsed: current.zonesCollapsed, collapsed: current.collapsed, expanded: current.expanded });
    if (plan.changed) saveDevice(() => ({ zonesCollapsed: [...plan.next.zonesCollapsed], collapsed: [...plan.next.collapsed], expanded: [...plan.next.expanded] }));
    void open(session);
    if (plan.found) setReveal(session.id);
  };

  const projectTitles = (pinned: boolean) => layout.groups.filter((g) => g.pinned === pinned).map((g) => g.title);

  return (
    <HoverContext.Provider value={hoverStore}>
    <TouchContext.Provider value={compact}>
    <RowRefs.Provider value={rowRefs.current}>
    <ScrollView ref={scrollRef} onScroll={hoverStore.clear} scrollEventThrottle={50}>
      <View ref={bindContext}>
      <View style={{ flexDirection: "row", justifyContent: "flex-end", paddingRight: 8, paddingTop: 2 }}>
        <Tool icon="Search" label="搜索会话" color={theme.colors.foregroundMuted} onPress={() => setMenu({ kind: "search" })} onTip={() => undefined} />
        <Tool icon="Download" label="从 Codex 导入" color={theme.colors.foregroundMuted} onPress={() => setMenu({ kind: "import" })} onTip={() => undefined} />
        <Tool icon="SlidersHorizontal" label="整理规则" color={theme.colors.foregroundMuted} onPress={() => setMenu({ kind: "rules" })} onTip={() => undefined} />
        {ruleCount(rules) ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, alignSelf: "center", marginRight: 4 }}>{ruleCount(rules)}</Text> : null}
        <Tool icon="Settings" label="外观设置" color={theme.colors.foregroundMuted} onPress={() => client.openSettings("appearance")} onTip={() => undefined} />
      </View>
      {complete ? null : <Text style={note}>正在加载更多会话…</Text>}
      {settings.status === "ready" && settings.values.showTimings && timings ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 10, paddingHorizontal: 12 }}>{timings}</Text>
      ) : null}
      {error ? <Text style={note}>{error}</Text> : null}
      {message ? <Text style={note}>{message}</Text> : null}

      <Zone
        view={view}
        styles={styles}
        compact={compact}
        first
        title="置顶"
        count={layout.pinned?.items.length ?? 0}
        showCount={complete}
        summary={summaryKind((layout.pinned?.items ?? []).map((x) => x.status))}
        collapsed={zoneClosed("pinned")}
        onToggle={() => toggleZone("pinned")}
        sorts={[
          { label: "会话", options: SESSION_SORTS, value: org.pinnedSessionSort, onChange: (pinnedSessionSort) => saveOrg(() => ({ pinnedSessionSort })) },
        ]}
        empty="将鼠标悬停在会话上，点击图钉即可置顶"
        isEmpty={!layout.pinned}
      >
        {layout.pinned ? (
          <GroupView
            {...common}
            group={layout.pinned}
            mode="pinned"
            collapsed={false}
            expanded
            manualProjects={false}
            manualSessions={org.pinnedSessionSort === "manual"}
            onToggle={() => undefined}
            onMore={() => undefined}
            onPinProject={() => undefined}
            onHideProject={() => undefined}
            onMoveProject={() => undefined}
            onMoveSession={(id, dir) =>
              saveOrg((v) => ({ pinnedOrder: moveInOrder(v.pinnedOrder, layout.pinned!.items.map((x) => x.id), id, dir) }))
            }
            onReorderSession={(id, to) =>
              saveOrg((v) => ({ pinnedOrder: placeInOrder(v.pinnedOrder, layout.pinned!.items.map((x) => x.id), id, to) }))
            }
          />
        ) : null}
      </Zone>

      <Zone
        view={view}
        styles={styles}
        compact={compact}
        title="项目"
        count={countOf(layout.groups)}
        showCount={complete}
        summary={summaryKind(layout.groups.flatMap((g) => g.items.map((x) => x.status)))}
        collapsed={zoneClosed("projects")}
        onToggle={() => toggleZone("projects")}
        sorts={[
          { label: "项目", options: PROJECT_SORTS, value: org.projectSort, onChange: (projectSort) => saveOrg(() => ({ projectSort })) },
          { label: "会话", options: SESSION_SORTS, value: org.projectSessionSort, onChange: (projectSessionSort) => saveOrg(() => ({ projectSessionSort })) },
        ]}
        empty="没有会话"
        isEmpty={layout.groups.length === 0}
      >
        <View>
        {layout.groups.map((group) => (
          <GroupView
            {...common}
            key={group.key}
            group={group}
            mode="normal"
            projectDrag={{
              reorder: projectsReorder,
              ids: projectTitles(group.pinned),
            }}
            collapsed={current.collapsed.includes(group.key)}
            expanded={current.expanded.includes(group.key)}
            manualProjects={org.projectSort === "manual"}
            manualSessions={org.projectSessionSort === "manual"}
            onToggle={() => saveDevice((v) => ({ collapsed: toggled(v.collapsed, group.key) }))}
            onMore={() => saveDevice((v) => ({ expanded: toggled(v.expanded, group.key) }))}
            onPinProject={() => saveOrg((v) => pinProject(v, group.title))}
            onHideProject={() => saveOrg((v) => hideProject(v, group.title))}
            onMoveProject={(dir) =>
              saveOrg((v) => ({ projectOrder: moveInOrder(v.projectOrder, projectTitles(group.pinned), group.title, dir) }))
            }
            onMoveSession={(id, dir) =>
              saveOrg((v) => ({ projectSessionOrder: moveInOrder(v.projectSessionOrder, group.items.map((x) => x.id), id, dir) }))
            }
            onReorderSession={(id, to) =>
              saveOrg((v) => ({ projectSessionOrder: placeInOrder(v.projectSessionOrder, group.items.map((x) => x.id), id, to) }))
            }
          />
        ))}
        {projectsReorder.drag?.line != null ? (
          <DropLine y={projectsReorder.drag.line} left={PAD} color={theme.colors.accent} />
        ) : null}
        </View>
      </Zone>

      <Zone
        view={view}
        styles={styles}
        compact={compact}
        title="已隐藏"
        count={layout.hiddenSessions}
        showCount={complete}
        summary={summaryKind(layout.hidden.flatMap((g) => g.items.map((x) => x.status)))}
        collapsed={zoneClosed("hidden")}
        onToggle={() => toggleZone("hidden")}
        sorts={[
          { label: "项目", options: PROJECT_SORTS, value: org.hiddenProjectSort, onChange: (hiddenProjectSort) => saveOrg(() => ({ hiddenProjectSort })) },
          { label: "会话", options: SESSION_SORTS, value: org.hiddenSessionSort, onChange: (hiddenSessionSort) => saveOrg(() => ({ hiddenSessionSort })) },
        ]}
        empty="暂无隐藏的项目或会话"
        isEmpty={layout.hidden.length === 0}
      >
        <View>
        {layout.hidden.map((group) => {
          const key = `hidden:${group.key}`;
          return (
            <GroupView
              {...common}
              key={key}
              group={group}
              mode="hidden"
              projectDrag={{ reorder: hiddenReorder, ids: layout.hidden.map((g) => g.title) }}
              collapsed={current.collapsed.includes(key)}
              expanded={current.expanded.includes(key)}
              manualProjects={org.hiddenProjectSort === "manual"}
              manualSessions={org.hiddenSessionSort === "manual"}
              onToggle={() => saveDevice((v) => ({ collapsed: toggled(v.collapsed, key) }))}
              onMore={() => saveDevice((v) => ({ expanded: toggled(v.expanded, key) }))}
              onPinProject={() => undefined}
              onHideProject={() => saveOrg((v) => hideProject(v, group.title))}
              onMoveProject={(dir) =>
                saveOrg((v) => ({
                  hiddenProjectOrder: moveInOrder(v.hiddenProjectOrder, layout.hidden.map((g) => g.title), group.title, dir),
                }))
              }
              onMoveSession={(id, dir) =>
                saveOrg((v) => ({ hiddenSessionOrder: moveInOrder(v.hiddenSessionOrder, group.items.map((x) => x.id), id, dir) }))
              }
              onReorderSession={(id, to) =>
                saveOrg((v) => ({ hiddenSessionOrder: placeInOrder(v.hiddenSessionOrder, group.items.map((x) => x.id), id, to) }))
              }
            />
          );
        })}
        {hiddenReorder.drag?.line != null ? (
          <DropLine y={hiddenReorder.drag.line} left={PAD} color={theme.colors.accent} />
        ) : null}
        </View>
      </Zone>
      {settings.saveError ? <Text style={note}>{settings.saveError}</Text> : null}
      {menu?.kind === "project" && values ? (
        <ProjectMenu
          name={menu.name}
          theme={theme}
          pinned={values.pinnedProjects.includes(menu.name)}
          hidden={values.hiddenProjects.includes(menu.name)}
          notProject={isNotProject(rules, menu.name)}
          system={menu.name === NO_PROJECT || menu.name === OTHER}
          aliases={aliasesOf(rules, menu.name)}
          roots={rootsOf(rules, menu.name)}
          mergeOptions={projectNames.filter((n) => n !== menu.name && n !== NO_PROJECT)}
          onClose={() => setMenu(null)}
          onTogglePin={() => saveOrg((v) => pinProject(v, menu.name))}
          onToggleHide={() => saveOrg((v) => hideProject(v, menu.name))}
          onToggleNotProject={() => void commitRules((r) => setNotProject(r, menu.name, !isNotProject(r, menu.name)), stripProject(menu.name))}
          onRename={(typed) => renameProjectTo(menu.name, typed)}
          onAddAlias={async (text) => {
            const error = aliasError(text, menu.name, projectNames, rules);
            if (error) return error;
            return (await commitRules((r) => addAlias(r, menu.name, text.trim()))) ? null : "保存失败，请再试一次";
          }}
          onRemoveAlias={(alias) => void commitRules((r) => removeAlias(r, alias))}
          onAddRoot={async (text) => {
            const error = rootError(text, rules);
            if (error) return error;
            return (await commitRules((r) => addRoot(r, menu.name, text.trim()))) ? null : "保存失败，请再试一次";
          }}
          onRemoveRoot={(path) => void commitRules((r) => removeRoot(r, path))}
          onMerge={(into) => {
            const plan = planMerge(rules, values, menu.name, into);
            void commitRules(() => plan.rules, plan.org);
          }}
        />
      ) : null}
      {menu?.kind === "new" ? (
        <NewSessionMenu
          project={menu.project}
          theme={theme}
          providers={providers}
          initialProvider={settings.status === "ready" ? settings.values.lastProvider : ""}
          onClose={() => setMenu(null)}
          onCreate={(provider, text) => createSession(menu.project, provider, text)}
          onOpenWorkspace={() => void openDefaultWorkspace(menu.project)}
        />
      ) : null}
      {menu?.kind === "search" ? (
        <SearchMenu
          theme={theme}
          sessions={sessions ?? []}
          now={now}
          compact={compact}
          complete={complete}
          activeId={activeId}
          pinned={new Set((layout.pinned?.items ?? []).map((x) => x.id))}
          hidden={new Set(layout.hidden.flatMap((g) => g.items.map((x) => x.id)))}
          onPick={pickResult}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {menu?.kind === "import" ? (
        <ImportMenu
          theme={theme}
          compact={compact}
          load={() => client.rpc(codexThreads, {})}
          onImport={async (items) => (await client.rpc(codexImport, { items })).results}
          loadRepairs={() => client.rpc(codexRepairs, {})}
          loadLog={() => client.rpc(codexLog, {})}
          onUndo={(batchId) => client.rpc(codexUndo, { batchId })}
          onRepair={async (items) => (await client.rpc(codexRepair, { items })).results}
          onImported={refresh}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {menu?.kind === "rules" ? (
        <RulesMenu
          theme={theme}
          rules={rules}
          titles={new Map((sessions ?? []).map((x) => [x.id, x.title]))}
          onClose={() => setMenu(null)}
          onRestoreNotProject={(name) => void commitRules((r) => setNotProject(r, name, false))}
          onRestoreName={(base) => {
            const shown = rules.renames[base] ?? base;
            void commitRules(
              (r) => restoreName(r, base),
              values
                ? {
                    pinnedProjects: renameInList(values.pinnedProjects, shown, base),
                    hiddenProjects: renameInList(values.hiddenProjects, shown, base),
                    projectOrder: renameInList(values.projectOrder, shown, base),
                    hiddenProjectOrder: renameInList(values.hiddenProjectOrder, shown, base),
                  }
                : undefined,
            );
          }}
          onClearMove={(id) => void commitRules((r) => clearMove(r, id))}
          onRemoveAlias={(alias) => void commitRules((r) => removeAlias(r, alias))}
          onRemoveRoot={(path) => void commitRules((r) => removeRoot(r, path))}
          onPrune={() => void commitRules((r) => pruneMoves(r, new Set((sessions ?? []).map((x) => x.id))).rules)}
        />
      ) : null}
      {menu?.kind === "session" && values
        ? (() => {
            const target = (sessions ?? []).find((x) => x.id === menu.id);
            if (!target) return null;
            return (
              <SessionMenu
                title={target.title}
                providerSessionId={target.sessionId}
                theme={theme}
                currentProject={target.group}
                projects={projectNames}
                moved={Boolean(rules.moves[target.id])}
                pinned={values.pinnedSessions.includes(target.id)}
                hidden={values.archived.includes(target.id)}
                projectHidden={values.hiddenProjects.includes(target.group)}
                onClose={() => setMenu(null)}
                currentTitle={target.title === "(无标题)" ? "" : target.title}
                onRename={(typed) => renameSession(target.id, typed)}
                onMove={(project) => void commitRules((r) => moveSession(r, target.id, project))}
                onClearMove={() => void commitRules((r) => clearMove(r, target.id))}
                onTogglePin={() => saveOrg((v) => pinSession(v, target.id))}
                onToggleHide={() => saveOrg((v) => hideSession(v, target.id))}
              />
            );
          })()
        : null}
      </View>
    </ScrollView>
    </RowRefs.Provider>
    </TouchContext.Provider>
    </HoverContext.Provider>
  );
}

function Problem({
  note,
  status,
  error,
  reload,
  reset,
}: {
  note: object;
  status: "invalid" | "error";
  error: string;
  reload: () => void;
  reset: () => void;
}) {
  return (
    <View>
      <Text style={note}>{error}</Text>
      <Pressable accessibilityRole="button" onPress={reload}>
        <Text style={note}>重新加载</Text>
      </Pressable>
      {status === "invalid" ? (
        <Pressable accessibilityRole="button" onPress={reset}>
          <Text style={note}>重置设置</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Choice<T extends string>({
  options,
  value,
  onChange,
  view,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  view: PluginSidebarViewProps;
}) {
  const { colors } = view.theme;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="button"
          accessibilityState={{ selected: o.value === value }}
          onPress={() => onChange(o.value)}
          style={{
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 4,
            backgroundColor: o.value === value ? colors.surface2 : undefined,
          }}
        >
          <Text
            style={{
              fontSize: 11,
              color: o.value === value ? colors.foreground : colors.foregroundMuted,
              fontWeight: o.value === value ? "600" : "400",
            }}
          >
            {o.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const TouchContext = createContext(false);
/** Where each drawn session row can be reached, so the list can scroll to one. */
const RowRefs = createContext<Map<string, unknown> | null>(null);

const DOT = 7;

function PulseDot({ style }: { style: object }) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.3, duration: 700, useNativeDriver: false }),
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={{ ...style, opacity }} />;
}

function Dot({ kind, colors }: { kind: DotKind; colors: PluginSidebarViewProps["theme"]["colors"] }) {
  const base = { width: DOT, height: DOT, borderRadius: DOT / 2, marginRight: 5 };
  if (kind === "working") return <PulseDot style={{ ...base, backgroundColor: colors.statusSuccess }} />;
  if (kind === "error") return <View style={{ ...base, backgroundColor: colors.statusDanger }} />;
  if (kind === "ready") return <View style={{ ...base, borderWidth: 1.5, borderColor: colors.statusSuccess }} />;
  return <View style={{ ...base, backgroundColor: "transparent" }} />;
}

/** Follows the live agent, so the marker changes the moment its turn starts or ends. */
function LiveDot({ agentRef, colors }: { agentRef: AgentRef; colors: PluginSidebarViewProps["theme"]["colors"] }) {
  const status = useAgent(agentRef, (agent) => agent.status);
  return <Dot kind={dotKind(status)} colors={colors} />;
}

const TIP_LINE = 22;
const TOOL = 22;
const PROJECT_ROW = 32;

function TipBubble({ text, colors }: { text: string; colors: PluginSidebarViewProps["theme"]["colors"] }) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        right: 6,
        top: -TIP_LINE,
        zIndex: 40,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface2,
      }}
    >
      <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 11 }}>
        {text}
      </Text>
    </View>
  );
}

function Tool({
  icon,
  solid,
  label,
  color,
  onPress,
  onTip,
}: {
  icon?: string;
  solid?: boolean;
  label: string;
  color: string;
  onPress: () => void;
  onTip: (label: string | null) => void;
}) {
  const touch = useContext(TouchContext);
  const box = touch ? TOUCH_TOOL : TOOL;
  const glyph = touch ? 18 : 13;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onHoverIn={() => onTip(label)}
      onHoverOut={() => onTip(null)}
      style={{ width: box, height: box, alignItems: "center", justifyContent: "center" }}
    >
      {solid ? <Icon icon={{ svg: solidPin }} size={glyph} color={color} /> : <Icon name={icon ?? "Circle"} size={glyph} color={color} />}
    </Pressable>
  );
}

function Arrows({ color, onUp, onDown, onTip }: { color: string; onUp: () => void; onDown: () => void; onTip: (l: string | null) => void }) {
  return (
    <>
      <Tool icon="ChevronUp" label="上移" color={color} onPress={onUp} onTip={onTip} />
      <Tool icon="ChevronDown" label="下移" color={color} onPress={onDown} onTip={onTip} />
    </>
  );
}

function Zone({
  view,
  styles,
  compact,
  first,
  title,
  count,
  showCount,
  summary,
  collapsed,
  onToggle,
  sorts,
  empty,
  isEmpty,
  children,
}: {
  view: PluginSidebarViewProps;
  styles: TitleStyles;
  compact: boolean;
  first?: boolean;
  title: string;
  count: number;
  showCount: boolean;
  summary?: DotKind;
  collapsed: boolean;
  onToggle: () => void;
  sorts: { label: string; options: { value: string; label: string }[]; value: string; onChange: (value: never) => void }[];
  empty: string;
  isEmpty: boolean;
  children: React.ReactNode;
}) {
  const { colors } = view.theme;
  const row = useRowHover(`z:${title}`, compact);
  const [sortOpen, setSortOpen] = useState(false);
  const zone = styles.zone;
  return (
    <View style={first ? undefined : { marginTop: 8 }}>
      {first ? null : <View style={{ height: 1, backgroundColor: colors.border, opacity: 0.35 }} />}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${collapsed ? "展开" : "收起"}${title}`}
        onPress={onToggle}
        style={{
          height: rowHeight(zone, compact),
          flexDirection: "row",
          alignItems: "center",
          paddingLeft: PAD,
          paddingRight: 8,
          backgroundColor: row.hovered ? colors.surface2 : undefined,
          zIndex: row.tip ? 30 : 0,
        }}
        {...row.hover}
      >
        <Text style={{ color: zone.color, fontSize: zone.size, lineHeight: lineHeightFor(zone.size), fontWeight: "600" }}>{title}</Text>
        {showCount ? <Text style={{ color: colors.foregroundMuted, fontSize: Math.max(11, zone.size - 3), marginLeft: 4 }}>{`(${count})`}</Text> : null}
        <View style={{ marginLeft: 4 }}>
          <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={Math.max(ICON, zone.size - 1)} color={zone.color} />
        </View>
        <View style={{ flex: 1 }} />
        {collapsed && summary && summary !== "none" ? <Dot kind={summary} colors={colors} /> : null}
        <Tool icon="ArrowUpDown" label="排序" color={colors.foregroundMuted} onPress={() => setSortOpen((o) => !o)} onTip={row.setTip} />
        {row.tip ? <TipBubble text={row.tip} colors={colors} /> : null}
      </Pressable>
      {collapsed ? null : (
        <View>
          {sortOpen ? (
            <View style={{ paddingBottom: 4 }}>
              {sorts.map((s) => (
                <View key={s.label} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: PAD, paddingVertical: 3 }}>
                  <Text style={{ color: colors.foregroundMuted, fontSize: 11, width: 28 }}>{s.label}</Text>
                  <Choice options={s.options} value={s.value} onChange={s.onChange as (v: string) => void} view={view} />
                </View>
              ))}
            </View>
          ) : null}
          {isEmpty ? (
            <Text style={{ color: colors.foregroundMuted, fontSize: 11, paddingLeft: INDENT, paddingVertical: 6 }}>{empty}</Text>
          ) : (
            children
          )}
        </View>
      )}
    </View>
  );
}

type Mode = "normal" | "pinned" | "hidden";

interface GroupProps {
  group: Group | HiddenGroup;
  mode: Mode;
  view: PluginSidebarViewProps;
  styles: TitleStyles;
  now: number;
  compact: boolean;
  collapsed: boolean;
  expanded: boolean;
  busyId: string | null;
  activeId: string | null;
  byWorkspace: boolean;
  showCount: boolean;
  liveById: ReadonlyMap<string, AgentRef>;
  manualProjects: boolean;
  manualSessions: boolean;
  onToggle: () => void;
  onMore: () => void;
  onOpen: (session: Session) => void;
  onPinSession: (id: string) => void;
  onHideSession: (id: string) => void;
  onPinProject: () => void;
  onHideProject: () => void;
  onMoveProject: (direction: -1 | 1) => void;
  onMoveSession: (id: string, direction: -1 | 1) => void;
  onReorderSession: (id: string, to: number) => void;
  projectDrag?: { reorder: Reorder; ids: readonly string[] };
  onMenuProject: (name: string) => void;
  onNewInProject: (name: string) => void;
  onMenuSession: (id: string) => void;
}

function GroupView(props: GroupProps) {
  const { group, mode, view, collapsed, expanded } = props;
  const { colors } = view.theme;
  const row = useRowHover(`g:${mode}:${group.title}`, props.compact);
  const { items, hidden } = mode === "pinned" ? { items: group.items, hidden: 0 } : visibleItems(group, expanded);
  const projectHidden = "projectHidden" in group && group.projectHidden;
  const muted = colors.foregroundMuted;
  const showHeader = mode !== "pinned";
  const project = props.styles.project;
  const layered = props.byWorkspace && mode !== "pinned";
  const manualSessions = props.manualSessions && !layered;
  const sessionReorder = useReorder((id, to) => props.onReorderSession(id, to));
  const sessionIds = items.map((x) => x.id);
  const projectDragging = props.projectDrag?.reorder.drag?.id === group.title ? props.projectDrag.reorder.drag : null;
  const dragProject = props.manualProjects && !props.compact && props.projectDrag ? props.projectDrag : null;
  return (
    <View
      onLayout={props.projectDrag?.reorder.layout(group.title)}
      style={
        projectDragging
          ? { transform: [{ translateY: projectDragging.dy }], zIndex: 60, opacity: 0.92, backgroundColor: colors.surface1 }
          : undefined
      }
    >
      {showHeader ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${collapsed ? "展开" : "折叠"} ${group.title}`}
          onPress={() => {
            if (props.projectDrag?.reorder.recentlyDragged()) return;
            props.onToggle();
          }}
          style={{
            height: rowHeight(project, props.compact),
            marginTop: 4,
            flexDirection: "row",
            alignItems: "center",
            paddingLeft: PAD,
            paddingRight: 8,
            backgroundColor: row.hovered ? colors.surface2 : undefined,
            zIndex: row.tip ? 30 : 0,
          }}
          {...row.hover}
        >
          <Icon name={collapsed ? "Folder" : "FolderOpen"} size={ICON} color={project.color} />
          <Text
            numberOfLines={1}
            style={{ flexShrink: 1, marginLeft: GAP, color: project.color, fontSize: project.size, lineHeight: lineHeightFor(project.size), fontWeight: "700" }}
          >
            {group.title}
          </Text>
          {props.showCount ? <Text style={{ marginLeft: 4, color: muted, fontSize: Math.max(11, project.size - 1) }}>{`(${group.items.length})`}</Text> : null}
          {group.pinned && mode === "normal" ? (
            <View style={{ marginLeft: 4 }}>
              <Icon icon={{ svg: solidPin }} size={11} color={muted} />
            </View>
          ) : null}
          <View style={{ flex: 1 }} />
          {row.showTools || projectDragging ? (
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              {dragProject ? (
                <Grip color={muted} size={TOOL_HEIGHT} handlers={dragProject.reorder.handlers(group.title, dragProject.ids)} />
              ) : null}
              {props.manualProjects && props.compact ? (
                <Arrows color={muted} onUp={() => props.onMoveProject(-1)} onDown={() => props.onMoveProject(1)} onTip={row.setTip} />
              ) : null}
              {mode === "normal" ? (
                <>
                  <Tool
                    icon="Pin"
                    solid={group.pinned}
                    label={group.pinned ? "取消置顶项目" : "置顶项目"}
                    color={group.pinned ? colors.foreground : muted}
                    onPress={props.onPinProject}
                    onTip={row.setTip}
                  />
                  <Tool icon="EyeOff" label="隐藏项目" color={muted} onPress={props.onHideProject} onTip={row.setTip} />
                </>
              ) : projectHidden ? (
                <Tool icon="Undo2" label="取消隐藏项目" color={muted} onPress={props.onHideProject} onTip={row.setTip} />
              ) : null}
              {mode === "normal" && group.title !== OTHER ? (
                <Tool icon="Plus" label="新建会话" color={muted} onPress={() => props.onNewInProject(group.title)} onTip={row.setTip} />
              ) : null}
              <Tool icon="MoreHorizontal" label="更多" color={muted} onPress={() => props.onMenuProject(group.title)} onTip={row.setTip} />
            </View>
          ) : (
            <>
              {collapsed && summaryKind(group.items.map((x) => x.status)) !== "none" ? (
                <Dot kind={summaryKind(group.items.map((x) => x.status))} colors={colors} />
              ) : null}
            </>
          )}
          {row.tip ? <TipBubble text={row.tip} colors={colors} /> : null}
        </Pressable>
      ) : null}
      {collapsed
        ? null
        : (layered ? bucketByWorkspace(items) : [{ key: "", name: "", items }]).flatMap((bucket) => [
            layered ? <WorkspaceHeader key={`ws:${bucket.key}`} name={bucket.name} count={bucket.items.length} colors={colors} /> : null,
            ...bucket.items.map((session) => (
            <SessionRow
              key={session.id}
              session={session}
              mode={mode}
              projectHidden={projectHidden}
              view={view}
              style={props.styles.session}
              now={props.now}
              compact={props.compact}
              busy={props.busyId === session.id}
              selected={props.activeId === session.id}
              liveRef={props.liveById.get(session.id)}
              manual={manualSessions}
              reorder={sessionReorder}
              ids={sessionIds}
              onOpen={props.onOpen}
              onPin={props.onPinSession}
              onHide={props.onHideSession}
              onMove={props.onMoveSession}
              onMenu={props.onMenuSession}
            />
            )),
          ])}
      {sessionReorder.drag?.line != null ? (
        <DropLine y={sessionReorder.drag.line} left={INDENT} color={colors.accent} />
      ) : null}
      {!collapsed && mode !== "pinned" && group.items.length > GROUP_LIMIT ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={expanded ? `收起 ${group.title}` : `显示更多 ${group.title}`}
          onPress={props.onMore}
          style={{ paddingLeft: INDENT, paddingVertical: 4 }}
        >
          <Text style={{ color: muted, fontSize: 11 }}>{expanded ? "收起" : `显示更多（${hidden}）`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A workspace's caption inside a project: its icon sits under the project icon, its name lines up with the sessions below. */
function WorkspaceHeader({ name, count, colors }: { name: string; count: number; colors: PluginSidebarViewProps["theme"]["colors"] }) {
  const mark = 11;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        height: 22,
        paddingLeft: PAD + (ICON - mark) / 2,
        paddingRight: 8,
        marginTop: 2,
      }}
    >
      <Icon name="Layers" size={mark} color={colors.foregroundMuted} />
      <Text
        numberOfLines={1}
        style={{ flexShrink: 1, marginLeft: INDENT - (PAD + (ICON - mark) / 2) - mark, color: colors.foregroundMuted, fontSize: 11, fontWeight: "600" }}
      >
        {name}
      </Text>
      <Text style={{ marginLeft: 6, color: colors.foregroundMuted, fontSize: 11, opacity: 0.7 }}>{count}</Text>
    </View>
  );
}

function SessionRow({
  session,
  mode,
  projectHidden,
  view,
  style,
  now,
  compact,
  busy,
  selected,
  liveRef,
  manual,
  reorder,
  ids,
  onOpen,
  onPin,
  onHide,
  onMove,
  onMenu,
}: {
  session: Session;
  mode: Mode;
  projectHidden: boolean;
  view: PluginSidebarViewProps;
  style: TitleStyle;
  now: number;
  compact: boolean;
  busy: boolean;
  selected: boolean;
  liveRef: AgentRef | undefined;
  manual: boolean;
  reorder: Reorder;
  ids: readonly string[];
  onOpen: (session: Session) => void;
  onPin: (id: string) => void;
  onHide: (id: string) => void;
  onMove: (id: string, direction: -1 | 1) => void;
  onMenu: (id: string) => void;
}) {
  const { colors } = view.theme;
  const refs = useContext(RowRefs);
  const rowRef = useCallback(
    (node: unknown) => {
      if (!refs) return;
      if (node) refs.set(session.id, node);
      else refs.delete(session.id);
    },
    [refs, session.id],
  );
  const row = useRowHover(`s:${mode}:${session.id}`, compact);
  const dragging = reorder.drag?.id === session.id ? reorder.drag : null;
  const title = `${busy ? "恢复中… " : ""}${session.title}`;
  const muted = colors.foregroundMuted;
  const canUnhide = mode === "hidden" && !projectHidden;
  const hasTools = true;
  const showTools = hasTools && (row.showTools || dragging !== null);
  return (
    <Pressable
      ref={rowRef}
      accessibilityRole="button"
      accessibilityLabel={`打开 ${session.title}`}
      onPress={() => {
        if (reorder.recentlyDragged()) return;
        onOpen(session);
      }}
      {...sessionRowProps(session.id)}
      onLongPress={compact ? () => onMenu(session.id) : undefined}
      onLayout={reorder.layout(session.id)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        ...(compact ? { minHeight: rowHeight(style, true), paddingVertical: 4 } : { height: rowHeight(style) }),
        paddingLeft: INDENT,
        paddingRight: 8,
        backgroundColor: dragging ? colors.surface2 : selected ? tint(colors.foreground, SELECTED_ALPHA, colors.surface2) : row.hovered ? tint(colors.foreground, HOVER_ALPHA, colors.surface2) : undefined,
        zIndex: dragging ? 60 : row.tip ? 30 : 0,
        ...(dragging ? { transform: [{ translateY: dragging.dy }], opacity: 0.95, borderWidth: 1, borderColor: colors.border } : {}),
      }}
      {...row.hover}
    >
      {liveRef ? <LiveDot agentRef={liveRef} colors={colors} /> : <Dot kind={dotKind(session.status)} colors={colors} />}
      <View style={{ marginRight: 5 }}>
        <ProviderIcon provider={session.provider} size={12} color={muted} />
      </View>
      {compact ? (
        <View style={{ flex: 1 }}>
          <Text numberOfLines={2} style={{ color: style.color, fontSize: style.size, lineHeight: lineHeightFor(style.size) }}>
            {title}
          </Text>
          <Text numberOfLines={1} style={{ color: muted, fontSize: 11 }}>
            {[formatTime(session.lastActivityAt, now), mode === "pinned" ? session.group : ""].filter(Boolean).join(" · ")}
          </Text>
        </View>
      ) : (
        <MarqueeText text={title} hovered={row.hovered} style={{ color: style.color, fontSize: style.size, lineHeight: lineHeightFor(style.size) }} />
      )}
      {mode === "pinned" && !compact ? (
        <Text numberOfLines={1} style={{ color: muted, fontSize: 11, marginLeft: 6, maxWidth: 72 }}>
          {session.group}
        </Text>
      ) : null}
      {showTools ? (
        <View style={{ flexDirection: "row", alignItems: "center", marginLeft: 4 }}>
          {manual && !compact ? <Grip color={muted} size={TOOL_HEIGHT} handlers={reorder.handlers(session.id, ids)} /> : null}
          {manual && compact ? (
            <Arrows color={muted} onUp={() => onMove(session.id, -1)} onDown={() => onMove(session.id, 1)} onTip={row.setTip} />
          ) : null}
          {mode === "hidden" ? (
            canUnhide ? <Tool icon="Undo2" label="取消隐藏" color={muted} onPress={() => onHide(session.id)} onTip={row.setTip} /> : null
          ) : (
            <>
              <Tool
                icon="Pin"
                solid={mode === "pinned"}
                label={mode === "pinned" ? "取消置顶" : "置顶"}
                color={mode === "pinned" ? colors.foreground : muted}
                onPress={() => onPin(session.id)}
                onTip={row.setTip}
              />
              <Tool icon="EyeOff" label="从侧边栏隐藏" color={muted} onPress={() => onHide(session.id)} onTip={row.setTip} />
            </>
          )}
          <Tool icon="MoreHorizontal" label="更多" color={muted} onPress={() => onMenu(session.id)} onTip={row.setTip} />
        </View>
      ) : compact ? null : (
        <Text style={{ color: muted, fontSize: 11, marginLeft: 8 }}>{formatTime(session.lastActivityAt, now)}</Text>
      )}
      {row.tip ? <TipBubble text={row.tip} colors={colors} /> : null}
    </Pressable>
  );
}
