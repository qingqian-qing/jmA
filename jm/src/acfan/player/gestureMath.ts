/**
 * Pure geometry of the player gestures, kept separate so it can be reasoned
 * about (and tested) without a DOM.
 */

/** Movement (px) before a press turns into a swipe. */
export const SWIPE_SLOP_PX = 12;

/** Fraction of the player height that covers the whole brightness / volume range. */
export const LEVEL_TRAVEL = 0.6;

export type DoubleTapZone = "back" | "center" | "forward";

/** Left third seeks back, right third seeks forward, the middle toggles playback. */
export function doubleTapZone(xRatio: number): DoubleTapZone {
  if (!Number.isFinite(xRatio)) return "center";
  if (xRatio < 1 / 3) return "back";
  if (xRatio > 2 / 3) return "forward";
  return "center";
}

/**
 * Seconds a horizontal drag of `dxPx` stands for. Dragging across the whole
 * width seeks `maxSeconds`; a fraction of the width seeks the same fraction.
 */
export function swipeSeekSeconds(dxPx: number, widthPx: number, maxSeconds: number): number {
  if (!(widthPx > 0) || !Number.isFinite(dxPx)) return 0;
  return Math.round((dxPx / widthPx) * maxSeconds);
}

/**
 * Level change for a vertical drag. Up is positive, matching how every
 * brightness / volume slider behaves.
 */
export function swipeLevelDelta(dyPx: number, heightPx: number): number {
  if (!(heightPx > 0) || !Number.isFinite(dyPx)) return 0;
  return -dyPx / (heightPx * LEVEL_TRAVEL);
}

/** Which level a vertical drag controls, decided by where the press started. */
export function verticalSwipeTarget(xRatio: number): "brightness" | "volume" {
  return Number.isFinite(xRatio) && xRatio >= 0.5 ? "volume" : "brightness";
}
