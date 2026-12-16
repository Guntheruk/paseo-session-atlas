import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { FixedBody, FixedModal } from "./fixed-body.tsx";
import { formatTime, type Session } from "../model/model.ts";
import { listing, RESULT_LIMIT } from "../model/search.ts";
import { MenuSection } from "./menus.tsx";
import { HOVER_ALPHA, SELECTED_ALPHA, tint } from "../model/tint.ts";
import { displayGroup, useT } from "../i18n.ts";

type Theme = PluginSidebarViewProps["theme"];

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
  onPick: (session: Session) => void;
  onClose: () => void;
}

function Result({
  session,
  first,
  detail,
  theme,
  openLabel,
  onPress,
}: {
  session: Session;
  first: boolean;
  detail: string;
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
      style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, backgroundColor: shade }}
    >
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 13 }}>
          {session.title}
        </Text>
        <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 11 }}>
          {detail}
        </Text>
      </View>
      {first ? <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>↵</Text> : null}
    </Pressable>
  );
}

/** Finds a session by title, project, directory or id, including the ones the list hides, and opens it. */
export function SearchMenu(props: SearchMenuProps) {
  const { t } = useT();
  const { theme } = props;
  const [query, setQuery] = useState("");
  const shown = useMemo(() => listing(props.sessions, query), [props.sessions, query]);
  const searching = query.trim().length > 0;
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
                const top = shown.flat[0];
                if (top) props.onPick(top);
              }}
              placeholder={t("search.placeholder")}
              placeholderTextColor={theme.colors.foregroundMuted}
              style={{ fontSize: 13, color: theme.colors.foreground, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 7 }}
            />
            <Text numberOfLines={2} style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
              {status}
              {props.complete ? "" : t("search.incompleteSuffix")}
            </Text>
          </View>
        }
      >
        {shown.groups.map((group) => (
          <MenuSection key={group.key} title={t("search.groupTitle", { title: displayGroup(group.title, t), count: group.items.length })} theme={theme}>
            {group.items.map((session) => (
              <Result
                key={session.id}
                session={session}
                first={searching && session.id === shown.flat[0]?.id}
                detail={detailOf(session)}
                theme={theme}
                openLabel={t("search.openSession", { title: session.title })}
                onPress={() => props.onPick(session)}
              />
            ))}
          </MenuSection>
        ))}
        {searching && shown.total ? <Text style={hint}>{t("search.enterHint")}</Text> : null}
      </FixedBody>
    </FixedModal>
  );
}
