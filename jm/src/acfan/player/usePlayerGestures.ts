/**
 * Gesture host of the web player.
 *
 * Everything the player reacts to is a pointer gesture so that touch and
 * mouse behave the same:
 *
 * - horizontal drag  → seek (the centre shows the delta and the target time)
 * - vertical drag on the left half  → brightness
 * - vertical drag on the right half → volume
 * - long press        → temporary speed boost
 * - double tap on the left / right third → skip backwards / forwards
 * - double tap in the middle          → play / pause
 * - single tap        → toggle the controller
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { clamp } from "./format";
import {
  SWIPE_SLOP_PX,
  doubleTapZone,
  swipeLevelDelta,
  swipeSeekSeconds,
  verticalSwipeTarget,
  type DoubleTapZone,
} from "./gestureMath";

export type GestureIndicatorState =
  | { kind: "seek"; deltaSeconds: number; previewTime: number }
  | { kind: "brightness"; ratio: number }
  | { kind: "volume"; ratio: number }
  | { kind: "speed"; value: number }
  | { kind: "paused" }
  | { kind: "playing" }
  | null;

export type PlayerGestureOptions = {
  enabled: boolean;
  duration: number;
  currentTime: number;
  volume: number;
  brightness: number;
  swipeSeekSeconds: number;
  longPressSpeed: number;
  onSeek: (time: number) => void;
  onVolume: (ratio: number) => void;
  onBrightness: (ratio: number) => void;
  onSpeedBoost: (active: boolean) => void;
  onDoubleTapSeek: (direction: 1 | -1) => void;
  onDoubleTapToggle: () => void;
  onSingleTap: () => void;
};

const LONG_PRESS_MS = 500;
const DOUBLE_TAP_MS = 300;
const FLASH_MS = 700;

type ActiveGesture = {
  id: number;
  startX: number;
  startY: number;
  left: number;
  top: number;
  width: number;
  height: number;
  startVolume: number;
  startBrightness: number;
  kind: "pending" | "seek" | "brightness" | "volume" | "longpress";
  previewTime: number;
};

export type PlayerGestures = {
  indicator: GestureIndicatorState;
  flash: (state: GestureIndicatorState) => void;
  handlers: {
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
    onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => void;
    onPointerCancel: (event: React.PointerEvent<HTMLDivElement>) => void;
  };
};

export function usePlayerGestures(options: PlayerGestureOptions): PlayerGestures {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const active = useRef<ActiveGesture | null>(null);
  const longPressTimer = useRef<number | undefined>(undefined);
  const singleTapTimer = useRef<number | undefined>(undefined);
  const flashTimer = useRef<number | undefined>(undefined);
  const lastTap = useRef<{ time: number; zone: DoubleTapZone } | null>(null);

  const [indicator, setIndicator] = useState<GestureIndicatorState>(null);
  const [flashState, setFlashState] = useState<GestureIndicatorState>(null);

  const clearLongPress = useCallback(() => {
    if (longPressTimer.current !== undefined) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = undefined;
    }
  }, []);

  const flash = useCallback((state: GestureIndicatorState) => {
    setFlashState(state);
    if (flashTimer.current !== undefined) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => {
      flashTimer.current = undefined;
      setFlashState(null);
    }, FLASH_MS);
  }, []);

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const opts = optionsRef.current;
      if (!opts.enabled) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (active.current) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const pointerId = event.pointerId ?? 0;
      active.current = {
        id: pointerId,
        startX: event.clientX,
        startY: event.clientY,
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        startVolume: opts.volume,
        startBrightness: opts.brightness,
        kind: "pending",
        previewTime: opts.currentTime,
      };
      try {
        event.currentTarget.setPointerCapture(pointerId);
      } catch {
        // jsdom / older WebViews do not implement pointer capture.
      }
      clearLongPress();
      longPressTimer.current = window.setTimeout(() => {
        const gesture = active.current;
        if (!gesture || gesture.kind !== "pending") return;
        gesture.kind = "longpress";
        optionsRef.current.onSpeedBoost(true);
        setIndicator({ kind: "speed", value: optionsRef.current.longPressSpeed });
      }, LONG_PRESS_MS);
    },
    [clearLongPress],
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const gesture = active.current;
      if (!gesture || gesture.id !== (event.pointerId ?? 0)) return;
      const opts = optionsRef.current;
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      if (gesture.kind === "longpress") return;
      if (gesture.kind === "pending") {
        if (Math.abs(dx) < SWIPE_SLOP_PX && Math.abs(dy) < SWIPE_SLOP_PX) return;
        clearLongPress();
        const xRatio = (gesture.startX - gesture.left) / Math.max(1, gesture.width);
        gesture.kind = Math.abs(dx) >= Math.abs(dy) ? "seek" : verticalSwipeTarget(xRatio);
      }
      if (gesture.kind === "seek") {
        const delta = swipeSeekSeconds(dx, gesture.width, opts.swipeSeekSeconds);
        const preview = clamp(
          opts.currentTime + delta,
          0,
          opts.duration > 0 ? opts.duration : opts.currentTime + delta,
        );
        gesture.previewTime = preview;
        setIndicator({ kind: "seek", deltaSeconds: delta, previewTime: preview });
        return;
      }
      if (gesture.kind === "brightness") {
        const ratio = clamp(
          gesture.startBrightness + swipeLevelDelta(dy, gesture.height),
          0.1,
          1,
        );
        opts.onBrightness(ratio);
        setIndicator({ kind: "brightness", ratio });
        return;
      }
      const ratio = clamp(gesture.startVolume + swipeLevelDelta(dy, gesture.height), 0, 1);
      opts.onVolume(ratio);
      setIndicator({ kind: "volume", ratio });
    },
    [clearLongPress],
  );

  const finish = useCallback(
    (event: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
      const gesture = active.current;
      if (!gesture || gesture.id !== (event.pointerId ?? 0)) return;
      active.current = null;
      clearLongPress();
      const opts = optionsRef.current;
      if (gesture.kind === "longpress") {
        opts.onSpeedBoost(false);
        setIndicator(null);
        return;
      }
      if (gesture.kind === "seek") {
        setIndicator(null);
        if (commit) opts.onSeek(gesture.previewTime);
        return;
      }
      if (gesture.kind === "brightness" || gesture.kind === "volume") {
        setIndicator(null);
        return;
      }
      // A plain tap: wait for the double tap window before reacting.
      const now = Date.now();
      const zone = doubleTapZone((gesture.startX - gesture.left) / Math.max(1, gesture.width));
      const previous = lastTap.current;
      if (previous && now - previous.time < DOUBLE_TAP_MS && previous.zone === zone) {
        lastTap.current = null;
        if (singleTapTimer.current !== undefined) {
          window.clearTimeout(singleTapTimer.current);
          singleTapTimer.current = undefined;
        }
        if (zone === "center") {
          opts.onDoubleTapToggle();
        } else {
          opts.onDoubleTapSeek(zone === "forward" ? 1 : -1);
        }
        return;
      }
      lastTap.current = { time: now, zone };
      if (singleTapTimer.current !== undefined) window.clearTimeout(singleTapTimer.current);
      singleTapTimer.current = window.setTimeout(() => {
        singleTapTimer.current = undefined;
        lastTap.current = null;
        opts.onSingleTap();
      }, DOUBLE_TAP_MS);
    },
    [clearLongPress],
  );

  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      finish(event, true);
    },
    [finish],
  );

  const onPointerCancel = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      finish(event, false);
    },
    [finish],
  );

  useEffect(() => {
    return () => {
      clearLongPress();
      if (singleTapTimer.current !== undefined) window.clearTimeout(singleTapTimer.current);
      if (flashTimer.current !== undefined) window.clearTimeout(flashTimer.current);
    };
  }, [clearLongPress]);

  return {
    indicator: indicator ?? flashState,
    flash,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel },
  };
}
