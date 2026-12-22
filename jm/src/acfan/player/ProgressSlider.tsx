import { useCallback, useRef, useState } from "react";

import { clamp, cx, formatTime } from "./format";

/**
 * Progress slider with a buffered track.
 *
 * Dragging does not seek immediately: the thumb follows the finger and a
 * bubble above it shows the time it would jump to; the seek is committed on
 * release.
 */
export default function ProgressSlider({
  dark,
  currentTime,
  duration,
  buffered,
  onSeek,
  onScrubbingChange,
}: {
  dark: boolean;
  currentTime: number;
  duration: number;
  buffered: number;
  onSeek: (time: number) => void;
  onScrubbingChange?: (active: boolean) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [preview, setPreview] = useState<number | null>(null);

  const ratioAt = useCallback(
    (clientX: number) => {
      const rect = track.current?.getBoundingClientRect();
      if (!rect || !(rect.width > 0)) return 0;
      return clamp((clientX - rect.left) / rect.width, 0, 1);
    },
    [],
  );

  const setScrubbing = useCallback(
    (active: boolean) => {
      dragging.current = active;
      if (!active) setPreview(null);
      onScrubbingChange?.(active);
    },
    [onScrubbingChange],
  );

  const shown = preview ?? currentTime;
  const percent = duration > 0 ? clamp((shown / duration) * 100, 0, 100) : 0;
  const bufferedPercent = duration > 0 ? clamp((buffered / duration) * 100, 0, 100) : 0;

  return (
    <div
      ref={track}
      role="slider"
      tabIndex={0}
      aria-label="播放进度"
      aria-valuemin={0}
      aria-valuemax={Math.max(0, Math.round(duration))}
      aria-valuenow={Math.round(shown)}
      aria-valuetext={formatTime(shown)}
      data-testid="player-progress-slider"
      className="relative h-6 w-full touch-none select-none outline-none"
      onPointerDown={(event) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        if (!(duration > 0)) return;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Pointer capture is optional.
        }
        setScrubbing(true);
        setPreview(ratioAt(event.clientX) * duration);
      }}
      onPointerMove={(event) => {
        if (!dragging.current) return;
        setPreview(ratioAt(event.clientX) * duration);
      }}
      onPointerUp={(event) => {
        if (!dragging.current) return;
        const time = ratioAt(event.clientX) * duration;
        setScrubbing(false);
        onSeek(time);
      }}
      onPointerCancel={() => {
        if (dragging.current) setScrubbing(false);
      }}
      onKeyDown={(event) => {
        if (!(duration > 0)) return;
        const step = event.shiftKey ? 30 : 5;
        let next: number | null = null;
        if (event.key === "ArrowRight") next = currentTime + step;
        else if (event.key === "ArrowLeft") next = currentTime - step;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = duration;
        if (next === null) return;
        event.preventDefault();
        onSeek(clamp(next, 0, duration));
      }}
    >
      <div
        className={cx(
          "absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full",
          dark ? "bg-white/25" : "bg-zinc-900/20",
        )}
      >
        <div
          className={cx("h-full", dark ? "bg-white/40" : "bg-zinc-900/30")}
          style={{ width: `${bufferedPercent}%` }}
        />
        <div
          className={cx(
            "absolute inset-y-0 left-0",
            dark ? "bg-[#ff974f]" : "bg-accent",
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
      <div
        className={cx(
          "absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full shadow",
          dark ? "bg-white" : "bg-accent",
        )}
        style={{ left: `${percent}%` }}
      />
      {preview !== null && (
        <div
          data-testid="player-slider-preview"
          className={cx(
            "pointer-events-none absolute bottom-full mb-1 -translate-x-1/2 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium tabular-nums shadow",
            dark ? "bg-zinc-900/90 text-white" : "bg-white/95 text-zinc-900",
          )}
          style={{ left: `${percent}%` }}
        >
          {formatTime(preview)}
        </div>
      )}
    </div>
  );
}
