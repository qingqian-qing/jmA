import { useEffect, useState } from "react";

import { cx, formatSpeed } from "./format";

export const SPEED_MIN = 0.5;
export const SPEED_MAX = 3;
export const SPEED_STEP = 0.05;

/**
 * Speed switcher popup: one slider covering 0.5× – 3×. Dragging previews the
 * speed live; releasing commits it.
 */
export default function SpeedPopup({
  dark,
  value,
  onPreview,
  onCommit,
}: {
  dark: boolean;
  value: number;
  onPreview: (speed: number) => void;
  onCommit: (speed: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => onCommit(draft);
  return (
    <div
      role="dialog"
      aria-label="播放速度"
      data-testid="player-speed-popup"
      className={cx(
        "w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl border p-3 shadow-xl",
        dark ? "border-white/10 bg-zinc-900/95 text-white" : "border-zinc-200 bg-white/95 text-zinc-900",
      )}
    >
      <div className="flex items-center justify-between text-xs">
        <span>播放速度</span>
        <span data-testid="player-speed-value" className="font-semibold tabular-nums">
          {formatSpeed(draft)}x
        </span>
      </div>
      <input
        type="range"
        aria-label="播放速度"
        min={SPEED_MIN}
        max={SPEED_MAX}
        step={SPEED_STEP}
        value={draft}
        onChange={(event) => {
          const next = Number(event.currentTarget.value);
          setDraft(next);
          onPreview(next);
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="mt-2 h-8 w-full cursor-pointer accent-[#ff974f]"
      />
      <div className="flex justify-between text-[10px] tabular-nums opacity-60">
        <span>0.5x</span>
        <span>1x</span>
        <span>2x</span>
        <span>3x</span>
      </div>
    </div>
  );
}
