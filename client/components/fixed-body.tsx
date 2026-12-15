import type { ReactNode } from "react";
import { View, useWindowDimensions } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { dialogBodyHeight } from "../model/dialog-size.ts";
import { Divider } from "./menus.tsx";

type Theme = PluginSidebarViewProps["theme"];

/**
 * A popup whose size does not depend on what is inside. A wide dialog grows and shrinks with its
 * content, so it holds a fixed-height body; a bottom sheet already has a fixed height, so its body
 * is told to fill it and the host stops scrolling it (the body scrolls its own list).
 */
export function FixedModal({ title, compact, onClose, children }: { title: string; compact: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Modal title={title} open onOpenChange={(next) => (next ? undefined : onClose())}>
      <Modal.Content scrollable={!compact} contentContainerStyle={compact ? { padding: 8, flex: 1, minHeight: 0 } : { padding: 8 }}>
        {children}
      </Modal.Content>
    </Modal>
  );
}

/** A header that stays at the top, a list that scrolls, and a footer that stays at the bottom. */
export function FixedBody({ theme, compact, header, footer, children }: { theme: Theme; compact: boolean; header?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  const { height } = useWindowDimensions();
  const frame = compact ? { flex: 1, minHeight: 0 } : { height: dialogBodyHeight(height) };
  return (
    <View style={frame}>
      {header ? <View style={{ paddingBottom: 6, gap: 6 }}>{header}</View> : null}
      <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ gap: 8, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {footer ? (
        <>
          <Divider theme={theme} />
          <View style={{ paddingTop: 8, gap: 6 }}>{footer}</View>
        </>
      ) : null}
    </View>
  );
}
