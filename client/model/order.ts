export interface Box {
  y: number;
  h: number;
}

const centre = (b: Box) => b.y + b.h / 2;

/**
 * Where a dragged row would land after moving `dy` px: its index among the other rows (0 = first).
 * Rows with no measured box are unknown, so the row stays where it is.
 */
export function dropIndex(ids: readonly string[], boxes: ReadonlyMap<string, Box>, dragId: string, dy: number): number {
  const from = ids.indexOf(dragId);
  const own = boxes.get(dragId);
  if (from < 0 || !own) return Math.max(from, 0);
  const others = ids.filter((id) => id !== dragId);
  if (others.some((id) => !boxes.has(id))) return from;
  const middle = centre(own) + dy;
  return others.filter((id) => centre(boxes.get(id)!) < middle).length;
}

/** The y of the line that shows the drop position, or null when the row would not move. */
export function dropLineY(ids: readonly string[], boxes: ReadonlyMap<string, Box>, dragId: string, to: number): number | null {
  const from = ids.indexOf(dragId);
  if (from < 0 || to === from) return null;
  const others = ids.filter((id) => id !== dragId);
  if (others.length === 0 || others.some((id) => !boxes.has(id))) return null;
  if (to >= others.length) {
    const last = boxes.get(others[others.length - 1])!;
    return last.y + last.h;
  }
  return boxes.get(others[to])!.y;
}

/**
 * Puts `id` at index `to` among `visible` and returns the new full order. Ids not yet in `order`
 * are appended in the order shown. Only the places `visible` ids already hold are rewritten, so
 * ids from other lists keep their positions.
 */
export function placeInOrder(order: readonly string[], visible: readonly string[], id: string, to: number): string[] {
  const next = [...order];
  for (const v of visible) if (!next.includes(v)) next.push(v);
  if (!visible.includes(id)) return next;
  const sequence = visible.filter((v) => v !== id);
  sequence.splice(Math.min(Math.max(to, 0), sequence.length), 0, id);
  const slots = visible.map((v) => next.indexOf(v)).sort((a, b) => a - b);
  slots.forEach((slot, i) => {
    next[slot] = sequence[i];
  });
  return next;
}

export const CLICK_GUARD_MS = 400;

/**
 * Pressing a drag grip and releasing still produces a click that reaches the row. The guard holds
 * from the start of a drag until a moment after it ends, and rows ignore presses while it holds.
 */
export function createClickGuard(now: () => number = Date.now) {
  let until = 0;
  return {
    begin() {
      until = Infinity;
    },
    end() {
      until = now() + CLICK_GUARD_MS;
    },
    active() {
      return now() < until;
    },
  };
}
