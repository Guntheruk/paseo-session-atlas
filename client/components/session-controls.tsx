import { createContext, useContext, useEffect, useRef } from "react";
import { Animated, Pressable, Text, View } from "react-native";
import { useAgent, type AgentRef, type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { dotKind, type DotKind } from "../model/model.ts";
import { TOUCH_TOOL } from "../model/appearance.ts";
import { solidPin } from "./icons.ts";
import { useT } from "../i18n.ts";

export const ICON = 14;
export const GAP = 6;
export const PAD = 12;
export const INDENT = PAD + ICON + GAP;

export function Problem({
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
  const { t } = useT();
  return (
    <View>
      <Text style={note}>{error}</Text>
      <Pressable accessibilityRole="button" onPress={reload}>
        <Text style={note}>{t("common.reload")}</Text>
      </Pressable>
      {status === "invalid" ? (
        <Pressable accessibilityRole="button" onPress={reset}>
          <Text style={note}>{t("common.resetSettings")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Choice<T extends string>({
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

export const TouchContext = createContext(false);
/** Where each drawn session row can be reached, so the list can scroll to one. */
export const RowRefs = createContext<Map<string, unknown> | null>(null);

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

export function Dot({ kind, colors }: { kind: DotKind; colors: PluginSidebarViewProps["theme"]["colors"] }) {
  const base = { width: DOT, height: DOT, borderRadius: DOT / 2, marginRight: 5 };
  if (kind === "working") return <PulseDot style={{ ...base, backgroundColor: colors.statusSuccess }} />;
  if (kind === "error") return <View style={{ ...base, backgroundColor: colors.statusDanger }} />;
  if (kind === "ready") return <View style={{ ...base, borderWidth: 1.5, borderColor: colors.statusSuccess }} />;
  return <View style={{ ...base, backgroundColor: "transparent" }} />;
}

/** Follows the live agent, so the marker changes the moment its turn starts or ends. */
export function LiveDot({ agentRef, colors }: { agentRef: AgentRef; colors: PluginSidebarViewProps["theme"]["colors"] }) {
  const status = useAgent(agentRef, (agent) => agent.status);
  return <Dot kind={dotKind(status)} colors={colors} />;
}

const TIP_LINE = 22;
const TOOL = 22;
export const PROJECT_ROW = 32;

export function TipBubble({ text, colors }: { text: string; colors: PluginSidebarViewProps["theme"]["colors"] }) {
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

export function Tool({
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

export function Arrows({ color, onUp, onDown, onTip }: { color: string; onUp: () => void; onDown: () => void; onTip: (l: string | null) => void }) {
  const { t } = useT();
  return (
    <>
      <Tool icon="ChevronUp" label={t("common.moveUp")} color={color} onPress={onUp} onTip={onTip} />
      <Tool icon="ChevronDown" label={t("common.moveDown")} color={color} onPress={onDown} onTip={onTip} />
    </>
  );
}
