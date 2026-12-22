import type { ReactNode } from "react";
import { FastForward, Rewind, Pause, Play, Sun, Volume2, VolumeX } from "lucide-react";

import { cx, formatDelta, formatSpeed, formatTime } from "./format";
import type { GestureIndicatorState } from "./usePlayerGestures";

/**
 * The pill in the middle of the picture that reports what a gesture is doing.
 * It only renders while a gesture (or a short flash after a double tap) is
 * active, so the DOM always mirrors the gesture state.
 */
export default function GestureIndicator({
  state,
  dark,
}: {
  state: GestureIndicatorState;
  dark: boolean;
}) {
  if (!state) return null;
  const iconClass = "size-5 shrink-0";
  let body: ReactNode;
  if (state.kind === "seek") {
    const forward = state.deltaSeconds >= 0;
    body = (
      <>
        {forward ? <FastForward className={iconClass} /> : <Rewind className={iconClass} />}
        <span className="font-mono text-sm font-semibold tabular-nums">
          {forward ? "+" : "-"}
          {formatDelta(state.deltaSeconds)}
        </span>
        <span className="text-xs tabular-nums opacity-75" data-testid="player-indicator-preview">
          {formatTime(state.previewTime)}
        </span>
      </>
    );
  } else if (state.kind === "brightness" || state.kind === "volume") {
    const muted = state.kind === "volume" && state.ratio <= 0;
    body = (
      <>
        {state.kind === "brightness" ? (
          <Sun className={iconClass} />
        ) : muted ? (
          <VolumeX className={iconClass} />
        ) : (
          <Volume2 className={iconClass} />
        )}
        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-current/25" aria-hidden>
          <span
            className="block h-full rounded-full bg-current"
            style={{ width: `${Math.round(state.ratio * 100)}%` }}
          />
        </span>
        <span className="w-9 text-right text-xs tabular-nums">{Math.round(state.ratio * 100)}%</span>
      </>
    );
  } else if (state.kind === "speed") {
    body = (
      <>
        <FastForward className={iconClass} />
        <span className="text-sm font-semibold tabular-nums">{formatSpeed(state.value)}x</span>
      </>
    );
  } else {
    body = state.kind === "paused" ? <Pause className={iconClass} /> : <Play className={iconClass} />;
  }
  return (
    <div
      data-testid="player-indicator"
      data-indicator={state.kind}
      role="status"
      aria-live="polite"
      className={cx(
        "pointer-events-none absolute left-1/2 top-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-lg px-3 py-2 shadow",
        dark ? "bg-zinc-900/80 text-white" : "bg-white/85 text-zinc-900",
      )}
    >
      {body}
    </div>
  );
}
