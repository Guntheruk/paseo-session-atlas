import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";

interface Tip {
  key: string;
  label: string;
}

/**
 * One hovered row and one tooltip for the whole list. A new hover replaces the old one, so a hover-out
 * that never arrives (scrolling, a row that moved or was removed) cannot leave marks behind.
 */
export class HoverStore {
  private hoveredKey: string | null = null;
  private tipValue: Tip | null = null;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit() {
    for (const l of this.listeners) l();
  }

  isHovered = (key: string) => this.hoveredKey === key;
  tipFor = (key: string): string | null => (this.tipValue?.key === key ? this.tipValue.label : null);

  enter = (key: string) => {
    if (this.hoveredKey === key) return;
    this.hoveredKey = key;
    if (this.tipValue && this.tipValue.key !== key) this.tipValue = null;
    this.emit();
  };

  leave = (key: string) => {
    if (this.hoveredKey !== key && this.tipValue?.key !== key) return;
    if (this.hoveredKey === key) this.hoveredKey = null;
    if (this.tipValue?.key === key) this.tipValue = null;
    this.emit();
  };

  showTip = (key: string, label: string | null) => {
    const next = label === null ? (this.tipValue?.key === key ? null : this.tipValue) : { key, label };
    if (next === this.tipValue || (next && this.tipValue && next.key === this.tipValue.key && next.label === this.tipValue.label)) return;
    this.tipValue = next;
    if (label !== null) this.hoveredKey = key;
    this.emit();
  };

  clear = () => {
    if (this.hoveredKey === null && this.tipValue === null) return;
    this.hoveredKey = null;
    this.tipValue = null;
    this.emit();
  };
}

export const HoverContext = createContext<HoverStore>(new HoverStore());

export function useRowHover(key: string, compact: boolean) {
  const store = useContext(HoverContext);
  const hovered = useSyncExternalStore(store.subscribe, () => store.isHovered(key));
  const tip = useSyncExternalStore(store.subscribe, () => store.tipFor(key));
  const hover = useMemo(() => ({ onHoverIn: () => store.enter(key), onHoverOut: () => store.leave(key) }), [store, key]);
  const setTip = useCallback((label: string | null) => store.showTip(key, label), [store, key]);
  return { hovered, showTools: hovered || compact, tip, setTip, hover };
}
