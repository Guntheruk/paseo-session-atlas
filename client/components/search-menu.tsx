import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { FixedBody, FixedModal } from "./fixed-body.tsx";
import { formatTime, type Session } from "../model/model.ts";
import { listing, RESULT_LIMIT } from "../model/search.ts";
import { MenuSection } from "./menus.tsx";
import { HOVER_ALPHA, SELECTED_ALPHA, tint } from "../model/tint.ts";
import { displayGroup, useT } from "../i18n.ts";
import type { ColdSessionSummary } from "../../shared/reservoir.ts";

type Theme = PluginSidebarViewProps["theme"];
export type SearchScope = "all" | "paseo" | "cold";

export interface SearchMenuProps {
  theme: Theme;
  sessions: readonly Session[];
  now: number;
  /** A phone or narrow window, where the popup is a bottom sheet of a size the host decides. */
  compact: boolean;
  /** False while more sessions are still being loaded, so a result may be missing. */
  complete: boolean;
  activeId: string | null;
  pinned: ReadonlySet<string>;
  hidden: ReadonlySet<string>;
  reservoirAvailable?: boolean;
  initialScope?: SearchScope;
  searchCold?: (query: string) => Promise<ColdSessionSummary[]>;
  onPick: (session: Session) => void;
  onPickCold?: (session: ColdSessionSummary) => void;
  onClose: () => void;
}

function Result({
  title,
  first,
  detail,
  snippet,
  rightHint,
  theme,
  openLabel,
  onPress,
}: {
  title: string;
  first: boolean;
  detail: string;
  snippet?: string;
  rightHint?: string;
  theme: Theme;
  openLabel: string;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const { colors } = theme;
  const shade = first ? tint(colors.foreground, SELECTED_ALPHA, colors.surface2) : hovered ? tint(colors.foreground, HOVER_ALPHA, colors.surface2) : undefined;
  return (
    <Pressable
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      accessibilityRole="button"
      accessibilityLabel={openLabel}
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, backgroundColor: shade }}
    >
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 13 }}>
          {title}
        </Text>
        <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 11 }}>
          {detail}
        </Text>
        {snippet ? (
          <Text numberOfLines={2} style={{ color: colors.foregroundMuted, fontSize: 11, marginTop: 1 }}>
            {snippet}
          </Text>
        ) : null}
      </View>
      {rightHint ? <Text style={{ color: colors.accent, fontSize: 11 }}>{rightHint}</Text> : first ? <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>↵</Text> : null}
    </Pressable>
  );
}

/** Finds a session by title, project, directory or id, including hidden and optional Cold Reservoir sessions. */
export function SearchMenu(props: SearchMenuProps) {
  const { t } = useT();
  const { theme } = props;
  const hasCold = Boolean(props.reservoirAvailable && props.searchCold && props.onPickCold);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>(hasCold ? (props.initialScope ?? "all") : "paseo");
  const [coldItems, setColdItems] = useState<ColdSessionSummary[]>([]);
  const [coldLoading, setColdLoading] = useState(false);
  const reqId = useRef(0);

  const shown = useMemo(() => listing(props.sessions, query), [props.sessions, query]);
  const searching = query.trim().length > 0;
  const showPaseo = !hasCold || scope === "all" || scope === "paseo";
  const showCold = hasCold && (scope === "all" || scope === "cold");

  useEffect(() => {
    if (!showCold || !props.searchCold) {
      setColdItems([]);
      setColdLoading(false);
      return;
    }
    const id = ++reqId.current;
    setColdLoading(true);
    const delay = query.trim() ? 300 : 0;
    const timer = setTimeout(() => {
      void props.searchCold!(query)
        .then((items) => {
          if (reqId.current === id) setColdItems(items);
        })
        .catch(() => {
          if (reqId.current === id) setColdItems([]);
        })
        .finally(() => {
          if (reqId.current === id) setColdLoading(false);
        });
    }, delay);
    return () => clearTimeout(timer);
  }, [query, showCold, props.searchCold]);

  const hint = { color: theme.colors.foregroundMuted, fontSize: 11, paddingHorizontal: 10 } as const;
  const detailOf = (s: Session) =>
    [
      formatTime(s.lastActivityAt, props.now),
      s.id === props.activeId ? t("search.tagActive") : "",
      props.pinned.has(s.id) ? t("search.tagPinned") : "",
      props.hidden.has(s.id) ? t("search.tagHidden") : "",
      s.paseoArchived ? t("search.tagArchived") : "",
      s.workspace,
    ]
      .filter(Boolean)
      .join(" · ");

  const coldDetailOf = (c: ColdSessionSummary) =>
    [
      t("search.coldBadge"),
      c.agent,
      c.project,
      c.endedAt ? formatTime(c.endedAt, props.now) : "",
      !c.localSource && c.machine ? c.machine : "",
    ]
      .filter(Boolean)
      .join(" · ");

  const status = searching
    ? shown.total
      ? shown.truncated
        ? t("search.foundTruncated", { count: shown.total, limit: RESULT_LIMIT })
        : t("search.found", { count: shown.total })
      : t("search.empty")
    : t("search.recent");

  return (
    <FixedModal title={t("search.title")} compact={props.compact} onClose={props.onClose}>
      <FixedBody
        theme={theme}
        compact={props.compact}
        header={
          <View style={{ paddingHorizontal: 10, gap: 6 }}>
            <TextInput
              autoFocus
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={() => {
                if (showPaseo && shown.flat[0]) {
                  props.onPick(shown.flat[0]);
                } else if (showCold && coldItems[0] && props.onPickCold) {
                  props.onPickCold(coldItems[0]);
                }
              }}
              placeholder={t("search.placeholder")}
              placeholderTextColor={theme.colors.foregroundMuted}
              style={{ fontSize: 13, color: theme.colors.foreground, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 7 }}
            />
            {hasCold ? (
              <View style={{ flexDirection: "row", gap: 6 }}>
                {(["all", "paseo", "cold"] as const).map((s) => {
                  const active = scope === s;
                  const labelText = s === "all" ? t("search.scopeAll") : s === "paseo" ? t("search.scopePaseo") : t("search.scopeCold");
                  return (
                    <Pressable
                      key={s}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      onPress={() => setScope(s)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: active ? theme.colors.accent : theme.colors.border,
                        backgroundColor: active ? theme.colors.surface2 : undefined,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: active ? "600" : "400", color: active ? theme.colors.accent : theme.colors.foregroundMuted }}>
                        {labelText}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {showPaseo ? (
              <Text numberOfLines={2} style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                {status}
                {props.complete ? "" : t("search.incompleteSuffix")}
              </Text>
            ) : null}
          </View>
        }
      >
        {showPaseo
          ? shown.groups.map((group) => (
              <MenuSection key={group.key} title={t("search.groupTitle", { title: displayGroup(group.title, t), count: group.items.length })} theme={theme}>
                {group.items.map((session) => (
                  <Result
                    key={session.id}
                    title={session.title}
                    first={searching && session.id === shown.flat[0]?.id}
                    detail={detailOf(session)}
                    theme={theme}
                    openLabel={t("search.openSession", { title: session.title })}
                    onPress={() => props.onPick(session)}
                  />
                ))}
              </MenuSection>
            ))
          : null}
        {showCold ? (
          <MenuSection title={t("search.coldSection", { count: coldItems.length })} theme={theme}>
            {coldLoading ? <Text style={hint}>{t("search.coldLoading")}</Text> : null}
            {!coldLoading && !coldItems.length ? <Text style={hint}>{t("search.coldEmpty")}</Text> : null}
            {coldItems.map((item) => (
              <Result
                key={item.id}
                title={item.title}
                first={false}
                detail={coldDetailOf(item)}
                snippet={item.snippet}
                rightHint={t("search.coldPreviewHint")}
                theme={theme}
                openLabel={t("search.openSession", { title: item.title })}
                onPress={() => props.onPickCold?.(item)}
              />
            ))}
          </MenuSection>
        ) : null}
        {showPaseo && searching && shown.total ? <Text style={hint}>{t("search.enterHint")}</Text> : null}
      </FixedBody>
    </FixedModal>
  );
}
