interface RowNode {
  scrollIntoView?: (options: { block: "center"; behavior: "smooth" }) => void;
  measureLayout?: (relativeTo: unknown, onSuccess: (x: number, y: number, width: number, height: number) => void, onFail: () => void) => void;
}

/**
 * Brings a row into view. On the web the row is an element that can scroll itself into view; on
 * phones its position inside the scrolling content is measured and the list scrolled there.
 * Returns false while the row is not drawn yet or cannot be placed, so the caller can try again.
 */
export function scrollToRow(row: unknown, content: unknown, scrollTo: (y: number) => void, margin: number, web: boolean): boolean {
  if (!row) return false;
  const node = row as RowNode;
  if (web && typeof node.scrollIntoView === "function") {
    node.scrollIntoView({ block: "center", behavior: "smooth" });
    return true;
  }
  if (typeof node.measureLayout !== "function" || !content) return false;
  node.measureLayout(content, (_x, y) => scrollTo(Math.max(0, y - margin)), () => undefined);
  return true;
}
