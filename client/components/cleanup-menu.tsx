import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { coldArchiveCandidates, type CleanupPreset } from "../model/cold-archive.ts";
import { formatTime, type Session } from "../model/model.ts";
import { HOVER_ALPHA, tint } from "../model/tint.ts";
import { FixedBody, FixedModal } from "./fixed-body.tsx";
import { MenuSection } from "./menus.tsx";
import { displayGroup, useT } from "../i18n.ts";

type Theme = PluginSidebarViewProps["theme"];

export interface CleanupMenuProps {
  theme: Theme;
  compact: boolean;
  sessions: readonly Session[];
  pinned: ReadonlySet<string>;
  hidden: ReadonlySet<string>;
  now: number;
  onColdArchive: (items: { agentId: string; status?: string }[]) => Promise<{ done: number; failed: number; error?: string }>;
  onClose: () => void;
}

const PRESETS: readonly CleanupPreset[] = ["hidden_14d", "archived_14d", "inactive_30d"];

function CheckRow({
  session,
  selected,
  now,
  theme,
  onPress,
}: {
  session: Session;
  selected: boolean;
  now: number;
  theme: Theme;
  onPress: () => void;
}) {
  const { t } = useT();
  const [hovered, setHovered] = useState(false);
  const { colors } = theme;
  return (
    <Pressable
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        minHeight: 40,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 6,
        backgroundColor: hovered ? tint(colors.foreground, HOVER_ALPHA, colors.surface2) : undefined,
      }}
    >
      <View
        style={{
          width: 16,
          height: 16,
          borderRadius: 4,
          borderWidth: 1,
          alignItems: "center",
          justifyContent: "center",
          borderColor: selected ? colors.accent : colors.border,
          backgroundColor: selected ? colors.accent : undefined,
        }}
      >
        {selected ? <Icon name="Check" size={12} color={colors.accentForeground} /> : null}
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: 13, color: colors.foreground }}>
          {session.title}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 11, color: colors.foregroundMuted }}>
          {[displayGroup(session.group, t), session.provider, formatTime(session.lastActivityAt, now)].filter(Boolean).join(" · ")}
        </Text>
      </View>
    </Pressable>
  );
}

export function CleanupMenu(props: CleanupMenuProps) {
  const { t } = useT();
  const { theme } = props;
  const [preset, setPreset] = useState<CleanupPreset>("hidden_14d");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const candidates = useMemo(
    () => coldArchiveCandidates(props.sessions, { pinnedIds: props.pinned, hiddenIds: props.hidden }, preset, props.now),
    [props.sessions, props.pinned, props.hidden, preset, props.now],
  );

  const chosen = useMemo(() => candidates.filter((s) => selected.has(s.id)), [candidates, selected]);
  const allChosen = candidates.length > 0 && chosen.length === candidates.length;

  const presetLabel = (p: CleanupPreset) =>
    p === "hidden_14d"
      ? t("cleanupMenu.presetHidden14d")
      : p === "archived_14d"
        ? t("cleanupMenu.presetArchived14d")
        : t("cleanupMenu.presetInactive30d");

  const toggleOne = (id: string) => {
    setConfirming(false);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setConfirming(false);
    if (allChosen) setSelected(new Set());
    else setSelected(new Set(candidates.map((c) => c.id)));
  };

  const run = async () => {
    if (busy || !chosen.length) return;
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    setConfirming(false);
    setMessage(null);
    try {
      const res = await props.onColdArchive(chosen.map((s) => ({ agentId: s.id, status: s.status })));
      if (res.error) setMessage(res.error);
      else if (res.failed) setMessage(t("cleanupMenu.partialSummary", { done: res.done, failed: res.failed }));
      else setMessage(t("cleanupMenu.doneSummary", { done: res.done }));
      setSelected(new Set());
    } finally {
      setBusy(false);
    }
  };

  const hint = { color: theme.colors.foregroundMuted, fontSize: 11, paddingHorizontal: 10 } as const;

  return (
    <FixedModal title={t("cleanupMenu.title")} compact={props.compact} onClose={props.onClose}>
      <FixedBody
        theme={theme}
        compact={props.compact}
        header={
          <View style={{ paddingHorizontal: 10, gap: 6 }}>
            <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted, lineHeight: 16 }}>
              {t("cleanupMenu.safeHint")}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {PRESETS.map((p) => {
                const active = preset === p;
                return (
                  <Pressable
                    key={p}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      setPreset(p);
                      setSelected(new Set());
                      setConfirming(false);
                    }}
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: active ? theme.colors.accent : theme.colors.border,
                      backgroundColor: active ? theme.colors.surface2 : undefined,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: active ? "600" : "400", color: active ? theme.colors.accent : theme.colors.foregroundMuted }}>
                      {presetLabel(p)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        }
        footer={
          <>
            {message ? <Text style={{ ...hint, color: theme.colors.foreground }}>{message}</Text> : null}
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10, gap: 8 }}>
              <Pressable accessibilityRole="button" disabled={!candidates.length || busy} onPress={toggleAll}>
                <Text style={{ fontSize: 13, color: theme.colors.foreground, opacity: candidates.length && !busy ? 1 : 0.5 }}>
                  {allChosen ? t("importMenu.deselectAll") : t("importMenu.selectAll", { count: candidates.length })}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={!chosen.length || busy}
                onPress={() => void run()}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 6,
                  backgroundColor: confirming ? theme.colors.statusWarning : theme.colors.accent,
                  opacity: !chosen.length || busy ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 13, color: theme.colors.accentForeground }}>
                  {busy
                    ? t("cleanupMenu.archiving")
                    : confirming
                      ? t("cleanupMenu.confirmButton", { count: chosen.length })
                      : t("cleanupMenu.actionButton", { count: chosen.length })}
                </Text>
              </Pressable>
            </View>
          </>
        }
      >
        {candidates.length ? (
          <MenuSection title={t("cleanupMenu.candidateSection", { count: candidates.length })} theme={theme}>
            {candidates.map((s) => (
              <CheckRow key={s.id} session={s} selected={selected.has(s.id)} now={props.now} theme={theme} onPress={() => toggleOne(s.id)} />
            ))}
          </MenuSection>
        ) : (
          <Text style={hint}>{t("cleanupMenu.empty")}</Text>
        )}
      </FixedBody>
    </FixedModal>
  );
}
