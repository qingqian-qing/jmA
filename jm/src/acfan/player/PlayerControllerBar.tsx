import { Gauge, ListVideo, Lock, Maximize, Minimize, Pause, Play, SkipForward } from "lucide-react";

import ProgressSlider from "./ProgressSlider";
import { cx, formatSpeed, formatTime } from "./format";

/**
 * Bottom controller bar.
 *
 * While expanded it shows two rows above the actions: the time text and the
 * progress slider. The action row holds play / pause, next episode, the
 * options switcher (episodes, aspect ratio), the speed switcher, the lock and
 * fullscreen.
 */
export default function PlayerControllerBar({
  dark,
  playing,
  currentTime,
  duration,
  buffered,
  onTogglePlay,
  onSeek,
  onScrubbingChange,
  nextEpisodeTitle,
  onNextEpisode,
  optionsOpen,
  onToggleOptions,
  speed,
  speedOpen,
  onToggleSpeed,
  fullscreen,
  onToggleFullscreen,
  onLock,
}: {
  dark: boolean;
  playing: boolean;
  currentTime: number;
  duration: number;
  buffered: number;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onScrubbingChange: (active: boolean) => void;
  nextEpisodeTitle?: string;
  onNextEpisode?: () => void;
  optionsOpen: boolean;
  onToggleOptions: () => void;
  speed: number;
  speedOpen: boolean;
  onToggleSpeed: () => void;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  onLock: () => void;
}) {
  const button = cx(
    "grid size-10 shrink-0 place-items-center rounded-full hover:bg-current/10 disabled:opacity-40",
  );
  const textButton = cx(
    "h-10 shrink-0 rounded-full px-2.5 text-xs font-medium hover:bg-current/10 aria-expanded:bg-current/15",
  );
  return (
    <div
      data-testid="player-bottom-bar"
      className={cx(
        "px-3 pb-[max(0.5rem,var(--safe-area-bottom))] pt-8",
        dark
          ? "bg-gradient-to-t from-black/80 to-transparent text-white"
          : "bg-gradient-to-t from-white/90 to-transparent text-zinc-900",
      )}
    >
      {/* Row 1: time text. */}
      <div className="flex items-center justify-between px-1 text-xs tabular-nums">
        <span data-testid="player-time">{formatTime(currentTime)}</span>
        <span data-testid="player-duration">{formatTime(duration)}</span>
      </div>
      {/* Row 2: progress slider with the preview time on the thumb while dragging. */}
      <ProgressSlider
        dark={dark}
        currentTime={currentTime}
        duration={duration}
        buffered={buffered}
        onSeek={onSeek}
        onScrubbingChange={onScrubbingChange}
      />
      {/* Action row. */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={button}
          aria-label={playing ? "暂停" : "播放"}
          onClick={onTogglePlay}
        >
          {playing ? <Pause className="size-5" /> : <Play className="size-5 translate-x-0.5 fill-current" />}
        </button>
        <button
          type="button"
          className={button}
          aria-label={nextEpisodeTitle ? `下一集：${nextEpisodeTitle}` : "下一集"}
          disabled={!onNextEpisode}
          onClick={onNextEpisode}
        >
          <SkipForward className="size-5" />
        </button>
        <span className="min-w-0 flex-1" />
        <button
          type="button"
          className={textButton}
          aria-label="选项"
          aria-expanded={optionsOpen}
          onClick={onToggleOptions}
        >
          <span className="inline-flex items-center gap-1">
            <ListVideo className="size-4" />
            选项
          </span>
        </button>
        <button
          type="button"
          className={textButton}
          aria-label="倍速"
          aria-expanded={speedOpen}
          onClick={onToggleSpeed}
        >
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Gauge className="size-4" />
            {speed === 1 ? "倍速" : `${formatSpeed(speed)}x`}
          </span>
        </button>
        <button type="button" className={button} aria-label="锁屏" onClick={onLock}>
          <Lock className="size-4" />
        </button>
        <button
          type="button"
          className={button}
          aria-label={fullscreen ? "退出全屏" : "全屏"}
          onClick={onToggleFullscreen}
        >
          {fullscreen ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
        </button>
      </div>
    </div>
  );
}
