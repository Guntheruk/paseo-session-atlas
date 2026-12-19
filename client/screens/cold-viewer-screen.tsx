import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { PluginClientContext, PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, copyText, useToast } from "@getpaseo/plugin/client/ui";
import {
  buildHandoffPrompt,
  reservoirMessages,
  reservoirPromote,
  type ColdMessage,
  type ColdSessionSummary,
} from "../../shared/reservoir.ts";
import { formatTime } from "../model/model.ts";
import { useT } from "../i18n.ts";

const PAGE_SIZE = 25;

function MessageBubble({ msg, provider, theme, now }: { msg: ColdMessage; provider: string; theme: PluginScreenProps["theme"]; now: number }) {
  const { t } = useT();
  const [showThinking, setShowThinking] = useState(false);
  const { colors } = theme;
  const isUser = msg.role === "user";
  return (
    <View
      style={{
        alignSelf: isUser ? "flex-end" : "flex-start",
        maxWidth: "90%",
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: isUser ? colors.accent : colors.border,
        backgroundColor: isUser ? colors.surface2 : colors.surface1,
        gap: 6,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <Text style={{ fontSize: 11, fontWeight: "600", color: colors.foregroundMuted }}>
          {isUser ? "User" : provider}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {msg.hasToolUse ? <Text style={{ fontSize: 10, color: colors.foregroundMuted }}>{t("coldViewer.toolNote")}</Text> : null}
          {msg.timestamp ? <Text style={{ fontSize: 10, color: colors.foregroundMuted }}>{formatTime(msg.timestamp, now)}</Text> : null}
        </View>
      </View>
      {msg.thinking ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowThinking((v) => !v)}
          style={{
            paddingHorizontal: 8,
            paddingVertical: 5,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface0,
            gap: 4,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Icon name={showThinking ? "ChevronDown" : "ChevronRight"} size={12} color={colors.foregroundMuted} />
            <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>{t("coldViewer.thinkingToggle")}</Text>
          </View>
          {showThinking ? <Text style={{ fontSize: 11, color: colors.foregroundMuted, lineHeight: 16 }}>{msg.thinking}</Text> : null}
        </Pressable>
      ) : null}
      <Text selectable style={{ fontSize: 13, lineHeight: 20, color: colors.foreground }}>
        {msg.content}
      </Text>
      {msg.truncated ? <Text style={{ fontSize: 10, color: colors.foregroundMuted }}>{t("coldViewer.truncatedNote")}</Text> : null}
    </View>
  );
}

export function createColdViewerScreen(client: PluginClientContext) {
  return function ColdViewerScreen({ params, theme, navigation }: PluginScreenProps) {
    const { t } = useT();
    const toast = useToast();
    const { colors } = theme;
    const sessionId = params.sessionId ?? "";

    const [session, setSession] = useState<ColdSessionSummary | null>(null);
    const [messages, setMessages] = useState<ColdMessage[]>([]);
    const [hasMore, setHasMore] = useState(false);
    const [canNativePromote, setCanNativePromote] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadingEarlier, setLoadingEarlier] = useState(false);
    const [promoting, setPromoting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const loadInitial = useCallback(async () => {
      if (!sessionId) {
        setLoading(false);
        setError(t("coldViewer.missingSessionId"));
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await client.rpc(reservoirMessages, { sessionId, limit: PAGE_SIZE, offset: 0 });
        setSession(res.session);
        setMessages(res.messages);
        setHasMore(res.hasMore);
        setCanNativePromote(res.canNativePromote);
        if (res.error) setError(res.error);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    }, [sessionId, t]);

    useEffect(() => {
      void loadInitial();
    }, [loadInitial]);

    const loadEarlier = async () => {
      if (!sessionId || loadingEarlier || !hasMore) return;
      setLoadingEarlier(true);
      try {
        const res = await client.rpc(reservoirMessages, { sessionId, limit: PAGE_SIZE, offset: messages.length });
        setMessages((prev) => [...res.messages, ...prev]);
        setHasMore(res.hasMore);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoadingEarlier(false);
      }
    };

    const runNativePromote = async () => {
      if (!sessionId || promoting) return;
      setPromoting(true);
      setError(null);
      try {
        const res = await client.rpc(reservoirPromote, { sessionId, strategy: "native" });
        if (!res.ok) {
          setError(res.error ?? "Promote failed");
          return;
        }
        if (res.agentId) {
          navigation?.openAgent({ agentId: res.agentId });
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setPromoting(false);
      }
    };

    const copyHandoff = () => {
      if (!session) return;
      const text = buildHandoffPrompt(session, messages);
      copyText(text).then(
        () => toast.show(t("coldViewer.handoffCopied")),
        (e: unknown) => toast.error(e instanceof Error ? e.message : String(e)),
      );
    };

    const now = Date.now();
    const canPrimaryNative = Boolean(session?.paseoAgentId) || canNativePromote;
    const primaryLabel = promoting
      ? t("coldViewer.promoting")
      : session?.paseoAgentId
        ? t("coldViewer.openExisting")
        : canNativePromote
          ? t("coldViewer.promoteNative")
          : t("coldViewer.copyHandoff");

    return (
      <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
        <View
          style={{
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
            backgroundColor: colors.surface1,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <View style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.accent }}>
                  <Text style={{ fontSize: 10, fontWeight: "600", color: colors.accent }}>{t("coldViewer.badge")}</Text>
                </View>
                {session && !session.localSource ? (
                  <View style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: colors.surface2 }}>
                    <Text style={{ fontSize: 10, color: colors.foregroundMuted }}>{`${t("coldViewer.remoteBadge")} · ${session.machine}`}</Text>
                  </View>
                ) : null}
                <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: "600", color: colors.foreground, flexShrink: 1 }}>
                  {session?.title ?? (loading ? t("common.loading") : sessionId)}
                </Text>
              </View>
              {session ? (
                <Text numberOfLines={1} style={{ fontSize: 11, color: colors.foregroundMuted }}>
                  {[session.agent, session.project, session.endedAt ? formatTime(session.endedAt, now) : "", t("coldViewer.noPollute")].filter(Boolean).join(" · ")}
                </Text>
              ) : null}
            </View>
            {session ? (
              <Pressable
                accessibilityRole="button"
                disabled={promoting}
                onPress={() => (canPrimaryNative ? void runNativePromote() : copyHandoff())}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 6,
                  backgroundColor: colors.accent,
                  opacity: promoting ? 0.6 : 1,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: "600", color: colors.accentForeground }}>{primaryLabel}</Text>
              </Pressable>
            ) : null}
          </View>
          {error ? <Text style={{ fontSize: 12, color: colors.statusDanger }}>{error}</Text> : null}
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
          {hasMore ? (
            <Pressable
              accessibilityRole="button"
              disabled={loadingEarlier}
              onPress={() => void loadEarlier()}
              style={{
                alignSelf: "center",
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surface1,
              }}
            >
              <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>
                {loadingEarlier ? t("coldViewer.loadingEarlier") : t("coldViewer.loadEarlier")}
              </Text>
            </Pressable>
          ) : null}
          {loading ? <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>{t("common.loading")}</Text> : null}
          {!loading && !messages.length ? <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>{t("coldViewer.emptyMessages")}</Text> : null}
          {messages.map((m) => (
            <MessageBubble key={`${m.ordinal}-${m.role}`} msg={m} provider={session?.agent ?? "assistant"} theme={theme} now={now} />
          ))}
        </ScrollView>

        <View
          style={{
            paddingHorizontal: 16,
            paddingVertical: 8,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            backgroundColor: colors.surface1,
          }}
        >
          <Text numberOfLines={1} style={{ fontSize: 11, color: colors.foregroundMuted }}>
            {session?.cwd ? `${t("coldViewer.footerNote")} · ${session.cwd}` : t("coldViewer.footerNote")}
          </Text>
        </View>
      </View>
    );
  };
}
