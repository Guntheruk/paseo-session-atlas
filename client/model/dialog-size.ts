export const DIALOG_MIN = 300;
export const DIALOG_MAX = 480;

/**
 * A fixed height for the body of a popup, so it does not grow and shrink as the list inside changes:
 * a share of the window, kept between a size that still shows several rows and one that is not huge.
 */
export function dialogBodyHeight(windowHeight: number, share = 0.6): number {
  if (!Number.isFinite(windowHeight) || windowHeight <= 0) return DIALOG_MIN;
  return Math.max(DIALOG_MIN, Math.min(DIALOG_MAX, Math.round(windowHeight * share)));
}
