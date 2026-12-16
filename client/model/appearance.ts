export interface TitleStyle {
  size: number;
  color: string;
  /** Space above and below the text, in px. */
  gap: number;
}

export interface TitleStyles {
  zone: TitleStyle;
  project: TitleStyle;
  session: TitleStyle;
}

export interface AppearanceValues {
  zoneSize: number;
  zoneColor: string;
  projectSize: number;
  projectColor: string;
  sessionSize: number;
  sessionColor: string;
  zoneGap: number;
  projectGap: number;
  sessionGap: number;
}

export interface ThemeColors {
  surface0: string;
  foreground: string;
}

export const MIN_SIZE = 10;
export const MAX_SIZE = 22;
export const MAX_GAP = 24;
/** The tallest hover tool. A row is never shorter, so hovering cannot change its height. */
export const TOOL_HEIGHT = 22;
/** Tool buttons and rows on a touch layout, sized compactly for narrow phone screens. */
export const TOUCH_TOOL = 28;
export const TOUCH_ROW = 44;

export const DEFAULT_APPEARANCE: AppearanceValues = {
  zoneSize: 14,
  zoneColor: "",
  projectSize: 13,
  projectColor: "",
  sessionSize: 13,
  sessionColor: "",
  zoneGap: 5,
  projectGap: 5,
  sessionGap: 5,
};

export const DEEP_GRAY = "#4B5563";
export const LIGHT_GRAY = "#D1D5DB";

/** Returns `#rrggbb` for `#rgb` or `#rrggbb` (any case), otherwise null. */
export function parseColor(input: string): string | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.trim());
  if (!m) return null;
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${hex.toUpperCase()}`;
}

function rgbOf(color: string): [number, number, number] | null {
  const hex = parseColor(color);
  if (hex) return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  const m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i.exec(color.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Whether a background color is dark. An unreadable color counts as light. */
export function isDarkColor(color: string): boolean {
  const rgb = rgbOf(color);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5;
}

export function clampSize(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(value)));
}

/** A custom color wins when it is valid; an empty or invalid one falls back to `fallback`. */
export function pickColor(custom: string, fallback: string): string {
  return parseColor(custom) ?? fallback;
}

export function clampGap(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(MAX_GAP, Math.max(0, Math.round(value)));
}

export function resolveStyles(values: AppearanceValues, theme: ThemeColors): TitleStyles {
  const zoneDefault = isDarkColor(theme.surface0) ? LIGHT_GRAY : DEEP_GRAY;
  return {
    zone: {
      size: clampSize(values.zoneSize, DEFAULT_APPEARANCE.zoneSize),
      color: pickColor(values.zoneColor, zoneDefault),
      gap: clampGap(values.zoneGap, DEFAULT_APPEARANCE.zoneGap),
    },
    project: {
      size: clampSize(values.projectSize, DEFAULT_APPEARANCE.projectSize),
      color: pickColor(values.projectColor, theme.foreground),
      gap: clampGap(values.projectGap, DEFAULT_APPEARANCE.projectGap),
    },
    session: {
      size: clampSize(values.sessionSize, DEFAULT_APPEARANCE.sessionSize),
      color: pickColor(values.sessionColor, theme.foreground),
      gap: clampGap(values.sessionGap, DEFAULT_APPEARANCE.sessionGap),
    },
  };
}

export function lineHeightFor(size: number): number {
  return Math.round(size * 1.35);
}

/** Row height: text plus the gap above and below, but never shorter than a hover tool. */
export function rowHeight(style: TitleStyle, touch = false): number {
  return Math.max(touch ? TOUCH_ROW : TOOL_HEIGHT, lineHeightFor(style.size) + 2 * style.gap);
}
