import { Platform } from "react-native";
import { scrollToRow } from "../model/scroll.ts";

interface ContextElement {
  addEventListener(type: string, listener: (event: ContextEvent) => void): void;
  removeEventListener(type: string, listener: (event: ContextEvent) => void): void;
}

interface ContextEvent {
  target: { closest?: (selector: string) => { getAttribute(name: string): string | null } | null } | null;
  preventDefault(): void;
  stopPropagation(): void;
}

/** Marks a row so a right click can tell which session it landed on. Native views get no extra props. */
export function sessionRowProps(id: string) {
  return Platform.OS === "web" ? { dataSet: { csSession: id } } : {};
}

/**
 * Opens a session's menu on right click, in place of the browser's own menu. Web only: React Native
 * has no right click, and phones use a long press instead.
 */
export function bindSessionContextMenu(view: unknown, open: (sessionId: string) => void): (() => void) | undefined {
  if (Platform.OS !== "web" || !view) return undefined;
  const root = view as Partial<ContextElement>;
  if (typeof root.addEventListener !== "function" || typeof root.removeEventListener !== "function") return undefined;
  const onContext = (event: ContextEvent) => {
    const row = event.target?.closest?.("[data-cs-session]");
    const id = row?.getAttribute("data-cs-session");
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    open(id);
  };
  root.addEventListener("contextmenu", onContext);
  return () => root.removeEventListener?.("contextmenu", onContext);
}

/** Brings a session row into view; see `scrollToRow`. */
export function scrollToSessionRow(row: unknown, content: unknown, scrollTo: (y: number) => void): boolean {
  return scrollToRow(row, content, scrollTo, 56, Platform.OS === "web");
}
