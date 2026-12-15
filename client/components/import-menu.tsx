import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSettings, type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { FixedBody, FixedModal } from "./fixed-body.tsx";
import type { CodexThread, LogBatch, RepairItem } from "../../shared/codex-import.ts";
import { addMap, importPathsSettings, mapError, removeMap, type PathMap } from "../../shared/import-paths.ts";
import { batchNames, batchTitle, DEFAULT_FILTER, defaultRepairSelection, formatWhen, groupThreads, importable, missingCount, missingDirs, pruneSelection, remaining, repairRequests, repairSummary, summaryText, toggle, toggleAll, undoSummary, visibleThreads, type ImportResult, type UndoResultLike } from "../model/import-model.ts";
import { Divider, MenuRow, MenuSection } from "./menus.tsx";
import { HOVER_ALPHA, tint } from "../model/tint.ts";

type Theme = PluginSidebarViewProps["theme"];

export interface ImportMenuProps {
  theme: Theme;
  load: () => Promise<{ threads: CodexThread[]; error?: string }>;
  onImport: (items: { id: string; cwd: string }[]) => Promise<ImportResult[]>;
  loadRepairs: () => Promise<{ items: RepairItem[]; error?: string }>;
  loadLog: () => Promise<{ batches: LogBatch[] }>;
  onUndo: (batchId: string) => Promise<{ results: UndoResultLike[]; error?: string }>;
  onRepair: (items: { threadId: string; fixLabels: boolean; fixTitle: boolean }[]) => Promise<{ threadId: string; ok: boolean; error?: string }[]>;
  /** A phone or narrow window, where the popup is a bottom sheet of a size the host decides. */
  compact: boolean;
  /** Called once an import finished, so the sidebar list reloads. */
  onImported: () => void;
  onClose: () => void;
}

function Box({ checked, disabled, theme }: { checked: boolean; disabled: boolean; theme: Theme }) {
  return (
    <View
      style={{
        width: 16,
        height: 16,
        borderRadius: 4,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
        borderColor: checked ? theme.colors.accent : theme.colors.border,
        backgroundColor: checked ? theme.colors.accent : undefined,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      {checked ? <Icon name="Check" size={12} color={theme.colors.accentForeground} /> : null}
    </View>
  );
}

function ThreadRow({ thread, selected, theme, onPress }: { thread: CodexThread; selected: boolean; theme: Theme; onPress: () => void }) {
  const [hovered, setHovered] = useState(false);
  const can = importable(thread);
  const note = thread.agentId ? "已导入" : !thread.cwdExists ? "目录不存在，可用「目录映射」" : "";
  const detail = [formatWhen(thread.recencyMs), thread.archived ? "已归档" : "", thread.branch, thread.mappedCwd !== thread.cwd ? `${thread.cwd} → ${thread.mappedCwd}` : thread.cwd].filter(Boolean).join(" · ");
  return (
    <Pressable
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      accessibilityRole="checkbox"
      accessibilityLabel={thread.name}
      accessibilityState={{ checked: selected, disabled: !can }}
      disabled={!can}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        minHeight: 40,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: hovered && can ? tint(theme.colors.foreground, HOVER_ALPHA, theme.colors.surface2) : undefined,
      }}
    >
      <Box checked={selected} disabled={!can} theme={theme} />
      <View style={{ flex: 1, gap: 1, opacity: can ? 1 : 0.55 }}>
        <Text numberOfLines={1} style={{ color: theme.colors.foreground, fontSize: 13 }}>
          {thread.name}
        </Text>
        <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
          {detail}
        </Text>
      </View>
      {note ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>{note}</Text> : null}
    </Pressable>
  );
}

function RepairBody({ theme, compact, items, onBack, onRun }: { theme: Theme; compact: boolean; items: RepairItem[]; onBack: () => void; onRun: (requests: ReturnType<typeof repairRequests>) => Promise<string> }) {
  const [selected, setSelected] = useState<Set<string>>(() => defaultRepairSelection(items.map((i) => ({ threadId: i.threadId, name: i.name, labels: i.labels, title: i.title }))));
  const [fixTitles, setFixTitles] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const rows = items.map((i) => ({ threadId: i.threadId, name: i.name, labels: i.labels, title: i.title }));
  const requests = repairRequests(rows, selected, fixTitles);
  const titleCount = items.filter((i) => i.title).length;
  const hint = { color: theme.colors.foregroundMuted, fontSize: 11, paddingHorizontal: 10 } as const;
  const run = async () => {
    if (busy || !requests.length) return;
    setBusy(true);
    try {
      const text = await onRun(requests);
      if (alive.current) setMessage(text);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return (
    <FixedBody
      theme={theme}
      compact={compact}
      header={<MenuRow label="返回导入" icon="ChevronLeft" theme={theme} onPress={onBack} />}
      footer={
        <>
          {message ? <Text style={{ ...hint, color: theme.colors.foreground }}>{message}</Text> : null}
          <View style={{ flexDirection: "row", justifyContent: "flex-end", paddingHorizontal: 10 }}>
            <Pressable
              accessibilityRole="button"
              disabled={!requests.length || busy}
              onPress={() => void run()}
              style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, backgroundColor: theme.colors.accent, opacity: !requests.length || busy ? 0.5 : 1 }}
            >
              <Text style={{ fontSize: 13, color: theme.colors.accentForeground }}>{busy ? "正在修复…" : `修复 ${requests.length} 条`}</Text>
            </Pressable>
          </View>
        </>
      }
    >
      {items.length ? (
        <MenuSection title={`需要修复（${items.length}）`} theme={theme}>
          {items.map((item) => {
            const picked = selected.has(item.threadId);
            const what = [item.labels ? "缺少项目标签" : "", item.title ? `标题和 Codex 不同（现在是「${item.currentTitle}」）` : ""].filter(Boolean).join("；");
            return (
              <Pressable
                key={item.threadId}
                accessibilityRole="checkbox"
                accessibilityLabel={item.name}
                accessibilityState={{ checked: picked }}
                onPress={() => setSelected((s) => toggle(s, item.threadId))}
                style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 40, paddingHorizontal: 10, paddingVertical: 4 }}
              >
                <Box checked={picked} disabled={false} theme={theme} />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text numberOfLines={1} style={{ color: theme.colors.foreground, fontSize: 13 }}>
                    {item.name}
                  </Text>
                  <Text numberOfLines={2} style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                    {`${item.project} · ${what}`}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </MenuSection>
      ) : (
        <Text style={hint}>已导入的会话都有完整的标签，标题也和 Codex 一致。</Text>
      )}
      {titleCount ? (
        <>
          <Divider theme={theme} />
          <MenuRow label={`同时把标题改成 Codex 里的名字（${titleCount} 条不同）`} icon="Pencil" checked={fixTitles} theme={theme} onPress={() => setFixTitles((v) => !v)} />
          <Text style={hint}>默认不改标题：不同可能是你在 Paseo 里改过名。</Text>
        </>
      ) : null}
    </FixedBody>
  );
}

function LogBody({ theme, compact, batches, onBack, onUndo }: { theme: Theme; compact: boolean; batches: LogBatch[]; onBack: () => void; onUndo: (batch: LogBatch) => Promise<string> }) {
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const hint = { color: theme.colors.foregroundMuted, fontSize: 11, paddingHorizontal: 10 } as const;
  const press = async (batch: LogBatch) => {
    if (busy) return;
    if (armed !== batch.id) {
      setArmed(batch.id);
      return;
    }
    setBusy(true);
    setArmed(null);
    try {
      const text = await onUndo(batch);
      if (alive.current) setMessage(text);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return (
    <FixedBody
      theme={theme}
      compact={compact}
      header={<MenuRow label="返回导入" icon="ChevronLeft" theme={theme} onPress={onBack} />}
      footer={message ? <Text style={{ ...hint, color: theme.colors.foreground }}>{message}</Text> : undefined}
    >
      {batches.length ? (
        batches.map((batch) => {
          const left = remaining(batch);
          return (
            <MenuSection key={batch.id} title={batchTitle(batch)} theme={theme}>
              <Text numberOfLines={2} style={hint}>
                {batchNames(batch)}
              </Text>
              {left ? (
                <MenuRow
                  label={busy ? "正在撤销…" : armed === batch.id ? `再点一次确认：撤销 ${left} 条` : `撤销这次导入（${left} 条）`}
                  icon="Undo2"
                  danger={armed === batch.id}
                  disabled={busy}
                  theme={theme}
                  onPress={() => void press(batch)}
                />
              ) : (
                <Text style={hint}>已全部撤销</Text>
              )}
            </MenuSection>
          );
        })
      ) : (
        <Text style={hint}>还没有导入记录。</Text>
      )}
      <Text style={hint}>撤销 = 在 Paseo 里归档这些会话，不删除任何内容。Codex 里的原会话会保留；Paseo 的归档可能连带归档 Codex 里的同一个会话，这里会把它恢复并回读确认。撤销后，这些会话在导入列表里仍显示为"已导入"。</Text>
    </FixedBody>
  );
}

function PathsBody({ theme, compact, threads, maps, onSave, onBack }: { theme: Theme; compact: boolean; threads: CodexThread[]; maps: PathMap[]; onSave: (next: PathMap[]) => Promise<boolean>; onBack: () => void }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const missing = missingDirs(threads);
  const hint = { color: theme.colors.foregroundMuted, fontSize: 11, paddingHorizontal: 10 } as const;
  const field = (value: string, set: (v: string) => void, placeholder: string) => (
    <TextInput
      value={value}
      onChangeText={(v) => {
        set(v);
        setError(null);
      }}
      autoCapitalize="none"
      autoCorrect={false}
      placeholder={placeholder}
      placeholderTextColor={theme.colors.foregroundMuted}
      style={{ fontSize: 13, color: theme.colors.foreground, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 7 }}
    />
  );
  const add = async () => {
    const problem = mapError(from, to, maps);
    if (problem) return setError(problem);
    setSaving(true);
    const ok = await onSave(addMap(maps, from, to));
    setSaving(false);
    if (!ok) return setError("保存冲突：别处刚改过，请再试一次");
    setFrom("");
    setTo("");
  };
  return (
    <FixedBody theme={theme} compact={compact} header={<MenuRow label="返回导入" icon="ChevronLeft" theme={theme} onPress={onBack} />}>
      {missing.length ? (
        <MenuSection title={`目录不存在的会话（${missingCount(threads)}）`} theme={theme}>
          {missing.map((m) => (
            <MenuRow key={m.path} label={`${m.path}（${m.count} 条）`} icon="Folder" theme={theme} onPress={() => setFrom(m.path)} />
          ))}
          <Text style={hint}>点一行，把它填进下面的「旧路径」，再改短到共同的上级目录。</Text>
        </MenuSection>
      ) : (
        <Text style={hint}>没有因为目录不存在而无法导入的会话。</Text>
      )}
      <Divider theme={theme} />
      <MenuSection title={`已设置的映射（${maps.length}）`} theme={theme}>
        {maps.map((m) => (
          <MenuRow key={m.from} label={`${m.from} → ${m.to}`} icon="X" theme={theme} onPress={() => void onSave(removeMap(maps, m.from))} />
        ))}
        {maps.length ? <Text style={hint}>点一行删除。</Text> : null}
      </MenuSection>
      <Divider theme={theme} />
      <MenuSection title="新增映射" theme={theme}>
        <View style={{ paddingHorizontal: 10, gap: 6 }}>
          {field(from, setFrom, "旧路径前缀，例如 /Users/kevin/Documents/ChatGPT")}
          {field(to, setTo, "新路径前缀，例如 /Volumes/workspace/ChatGPT")}
          {error ? <Text style={{ fontSize: 11, color: theme.colors.statusDanger }}>{error}</Text> : null}
          <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
            <Pressable accessibilityRole="button" disabled={saving} onPress={() => void add()} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, backgroundColor: theme.colors.accent, opacity: saving ? 0.5 : 1 }}>
              <Text style={{ fontSize: 13, color: theme.colors.accentForeground }}>{saving ? "正在保存…" : "添加映射"}</Text>
            </Pressable>
          </View>
        </View>
      </MenuSection>
      <Text style={hint}>只整段匹配目录名，最长的前缀优先。映射只影响这里的导入，不会改动 Codex 的数据。新目录必须已经存在。</Text>
    </FixedBody>
  );
}

/** Lists the Codex sessions that are not in Paseo yet, grouped by Codex project, and imports the ones the user ticks. */
export function ImportMenu(props: ImportMenuProps) {
  const { theme } = props;
  const [threads, setThreads] = useState<CodexThread[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState(DEFAULT_FILTER);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [mode, setMode] = useState<"import" | "repair" | "log" | "paths">("import");
  const pathSettings = useSettings(importPathsSettings);
  const maps = pathSettings.status === "ready" ? pathSettings.values.maps : [];
  const [batches, setBatches] = useState<LogBatch[]>([]);
  const [repairs, setRepairs] = useState<RepairItem[]>([]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const loadRepairs = async () => {
    try {
      const result = await props.loadRepairs();
      if (alive.current) setRepairs(result.items);
    } catch {
      // the repair entry just stays hidden
    }
  };
  const loadLog = async () => {
    try {
      const result = await props.loadLog();
      if (alive.current) setBatches(result.batches);
    } catch {
      // the log entry just stays hidden
    }
  };
  const load = async () => {
    try {
      const result = await props.load();
      if (!alive.current) return;
      setThreads(result.threads);
      setError(result.error ?? null);
      setSelected((s) => pruneSelection(s, result.threads));
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : String(e));
    }
  };
  useEffect(() => {
    void load();
    void loadRepairs();
    void loadLog();
  }, []);

  const shown = useMemo(() => visibleThreads(threads ?? [], filter), [threads, filter]);
  const groups = useMemo(() => groupThreads(shown), [shown]);
  const ready = shown.filter(importable);
  const chosen = ready.filter((t) => selected.has(t.id));
  const allChosen = ready.length > 0 && chosen.length === ready.length;
  const missing = useMemo(() => missingCount(threads ?? []), [threads]);
  const saveMaps = async (next: PathMap[]): Promise<boolean> => {
    if (pathSettings.status !== "ready") return false;
    const saved = await pathSettings.save({ ...pathSettings.values, maps: next }, pathSettings.revision);
    if (saved) await load();
    return Boolean(saved);
  };
  const names = useMemo(() => new Map((threads ?? []).map((t) => [t.id, t.name])), [threads]);

  const run = async () => {
    if (busy || !chosen.length) return;
    setBusy(true);
    setMessage(null);
    try {
      const results = await props.onImport(chosen.map((t) => ({ id: t.id, cwd: t.mappedCwd })));
      if (!alive.current) return;
      setMessage(summaryText(results, (id) => names.get(id) ?? id.slice(0, 8)));
      props.onImported();
      await Promise.all([load(), loadRepairs(), loadLog()]);
    } catch (e) {
      if (alive.current) setMessage(`导入失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const hint = { color: theme.colors.foregroundMuted, fontSize: 11, paddingHorizontal: 10 } as const;
  const titles = { import: "从 Codex 导入会话", repair: "修复已导入的会话", log: "导入记录", paths: "目录映射" } as const;
  const back = () => setMode("import");
  const body =
    mode === "paths" ? (
      <PathsBody theme={theme} compact={props.compact} threads={threads ?? []} maps={maps} onSave={saveMaps} onBack={back} />
    ) : mode === "log" ? (
      <LogBody
        theme={theme}
        compact={props.compact}
        batches={batches}
        onBack={back}
        onUndo={async (batch) => {
          const result = await props.onUndo(batch.id);
          props.onImported();
          await Promise.all([loadLog(), load(), loadRepairs()]);
          return undoSummary(result.results, (id) => batch.items.find((i) => i.threadId === id)?.name ?? id.slice(0, 8), result.error);
        }}
      />
    ) : mode === "repair" ? (
      <RepairBody
        theme={theme}
        compact={props.compact}
        items={repairs}
        onBack={back}
        onRun={async (requests) => {
          const results = await props.onRepair(requests);
          props.onImported();
          await loadRepairs();
          return repairSummary(results, (id) => repairs.find((r) => r.threadId === id)?.name ?? id.slice(0, 8));
        }}
      />
    ) : (
      <FixedBody
        theme={theme}
        compact={props.compact}
        header={
          <View style={{ paddingHorizontal: 10 }}>
            <TextInput
              value={filter.query}
              onChangeText={(query) => setFilter((f) => ({ ...f, query }))}
              placeholder="按标题、项目、目录筛选"
              placeholderTextColor={theme.colors.foregroundMuted}
              style={{ fontSize: 13, color: theme.colors.foreground, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 7 }}
            />
          </View>
        }
        footer={
          <>
            {message ? (
              <Text numberOfLines={4} style={{ ...hint, color: theme.colors.foreground }}>
                {message}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10, gap: 8 }}>
              <Pressable accessibilityRole="button" disabled={!ready.length || busy} onPress={() => setSelected((s) => toggleAll(s, shown))}>
                <Text style={{ fontSize: 13, color: theme.colors.foreground, opacity: ready.length && !busy ? 1 : 0.5 }}>{allChosen ? "取消全选" : `全选（${ready.length}）`}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={!chosen.length || busy}
                onPress={() => void run()}
                style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, backgroundColor: theme.colors.accent, opacity: !chosen.length || busy ? 0.5 : 1 }}
              >
                <Text style={{ fontSize: 13, color: theme.colors.accentForeground }}>{busy ? "正在导入…" : `导入 ${chosen.length} 条`}</Text>
              </Pressable>
            </View>
          </>
        }
      >
        <MenuRow label="只显示还没导入的" icon="Layers" checked={filter.onlyNew} theme={theme} onPress={() => setFilter((f) => ({ ...f, onlyNew: !f.onlyNew }))} />
        <MenuRow label="包含已归档的" icon="Folder" checked={filter.includeArchived} theme={theme} onPress={() => setFilter((f) => ({ ...f, includeArchived: !f.includeArchived }))} />
        {repairs.length ? <MenuRow label={`修复已导入的会话（${repairs.length}）`} icon="Tag" theme={theme} onPress={() => setMode("repair")} /> : null}
        {missing || maps.length ? <MenuRow label={`目录映射（${maps.length} 条规则${missing ? `，${missing} 条会话目录不存在` : ""}）`} icon="Folder" theme={theme} onPress={() => setMode("paths")} /> : null}
        {batches.length ? <MenuRow label={`导入记录与撤销（${batches.length}）`} icon="Undo2" theme={theme} onPress={() => setMode("log")} /> : null}
        <Divider theme={theme} />
        {error ? <Text style={{ ...hint, color: theme.colors.statusDanger }}>{error}</Text> : null}
        {threads === null && !error ? <Text style={hint}>正在读取 Codex 的会话…</Text> : null}
        {threads && !error && !groups.length ? <Text style={hint}>{filter.onlyNew ? "没有还没导入的会话。" : "没有符合条件的会话。"}</Text> : null}
        {groups.map((group) => (
          <MenuSection key={group.project} title={`${group.project}（${group.threads.length}）`} theme={theme}>
            {group.threads.map((thread) => (
              <ThreadRow key={thread.id} thread={thread} selected={selected.has(thread.id)} theme={theme} onPress={() => setSelected((s) => toggle(s, thread.id))} />
            ))}
          </MenuSection>
        ))}
        <Text style={hint}>导入后会话按它的目录进入对应项目，并带上 Codex 里的标题和项目标签。</Text>
      </FixedBody>
    );
  return (
    <FixedModal title={titles[mode]} compact={props.compact} onClose={props.onClose}>
      {body}
    </FixedModal>
  );
}
