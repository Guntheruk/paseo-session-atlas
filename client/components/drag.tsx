import { useCallback, useRef, useState } from "react";
import { PanResponder, View, type GestureResponderHandlers, type LayoutChangeEvent } from "react-native";
import { Icon } from "@getpaseo/plugin/client/ui";
import { createClickGuard, dropIndex, dropLineY, type Box } from "../model/order.ts";

export interface DragState {
  id: string;
  dy: number;
  to: number;
  line: number | null;
}

export interface Reorder {
  drag: DragState | null;
  /** onLayout for a row: records where it sits inside the list that is being reordered. */
  layout(id: string): (event: LayoutChangeEvent) => void;
  /** Pan handlers for the grip of row `id`; `ids` is the list it can move within, in shown order. */
  handlers(id: string, ids: readonly string[]): GestureResponderHandlers;
  /**
   * True while a drag is on and just after it ends. Pressing the grip and releasing still produces
   * a click that reaches the row, so rows ignore presses while this holds.
   */
  recentlyDragged(): boolean;
}


/**
 * Drag to reorder rows that share one parent. The row that is pressed follows the pointer and a
 * line shows where it will land. Nothing moves until release, when `onDrop` gets the new index.
 */
export function useReorder(onDrop: (id: string, to: number, ids: readonly string[]) => void): Reorder {
  const boxes = useRef(new Map<string, Box>());
  const [drag, setDrag] = useState<DragState | null>(null);
  const guard = useRef(createClickGuard());
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;
  const responders = useRef(new Map<string, { ids: readonly string[]; handlers: GestureResponderHandlers }>());

  const layout = useCallback(
    (id: string) => (event: LayoutChangeEvent) => {
      const { y, height } = event.nativeEvent.layout;
      boxes.current.set(id, { y, h: height });
    },
    [],
  );

  const handlers = useCallback((id: string, ids: readonly string[]) => {
    const existing = responders.current.get(id);
    if (existing) {
      existing.ids = ids;
      return existing.handlers;
    }
    const entry = { ids, handlers: {} as GestureResponderHandlers };
    entry.handlers = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        guard.current.begin();
        setDrag({ id, dy: 0, to: entry.ids.indexOf(id), line: null });
      },
      onPanResponderMove: (_event, g) => {
        const to = dropIndex(entry.ids, boxes.current, id, g.dy);
        setDrag({ id, dy: g.dy, to, line: dropLineY(entry.ids, boxes.current, id, to) });
      },
      onPanResponderRelease: (_event, g) => {
        const from = entry.ids.indexOf(id);
        const to = dropIndex(entry.ids, boxes.current, id, g.dy);
        guard.current.end();
        setDrag(null);
        if (from >= 0 && to !== from) dropRef.current(id, to, entry.ids);
      },
      onPanResponderTerminate: () => {
        guard.current.end();
        setDrag(null);
      },
    }).panHandlers;
    responders.current.set(id, entry);
    return entry.handlers;
  }, []);

  const recentlyDragged = useCallback(() => guard.current.active(), []);

  return { drag, layout, handlers, recentlyDragged };
}

export function Grip({ color, handlers, size }: { color: string; handlers: GestureResponderHandlers; size: number }) {
  return (
    <View
      {...handlers}
      accessibilityLabel="拖动排序"
      style={[{ width: size, height: size, alignItems: "center", justifyContent: "center" }, { cursor: "grab" } as object]}
    >
      <Icon name="GripVertical" size={13} color={color} />
    </View>
  );
}

export function DropLine({ y, left, color }: { y: number; left: number; color: string }) {
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", left, right: 8, top: y - 1, height: 2, borderRadius: 1, backgroundColor: color, zIndex: 50 }}
    />
  );
}
