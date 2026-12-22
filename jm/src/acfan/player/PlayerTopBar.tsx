import { ChevronLeft, Download, LoaderCircle } from "lucide-react";

import { cx, formatTime } from "./format";

/**
 * Top bar of the player: back / leave fullscreen, title and the current time.
 * It fades together with the controller bar.
 */
export default function PlayerTopBar({
  dark,
  title,
  currentTime,
  fullscreen,
  onBack,
  onDownload,
  downloading,
  canDownload,
}: {
  dark: boolean;
  title?: string;
  currentTime: number;
  fullscreen: boolean;
  onBack: () => void;
  onDownload?: () => void;
  downloading?: boolean;
  canDownload: boolean;
}) {
  return (
    <div
      data-testid="player-top-bar"
      className={cx(
        "flex items-center gap-1 px-1 pb-6 pt-[max(0.25rem,var(--safe-area-top))]",
        dark
          ? "bg-gradient-to-b from-black/70 to-transparent text-white"
          : "bg-gradient-to-b from-white/85 to-transparent text-zinc-900",
      )}
    >
      <button
        type="button"
        aria-label={fullscreen ? "退出全屏" : "返回"}
        onClick={onBack}
        className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-current/10"
      >
        <ChevronLeft className="size-6" />
      </button>
      <span className="min-w-0 flex-1 truncate px-1 text-sm font-medium">{title}</span>
      <span
        data-testid="player-top-time"
        className="shrink-0 px-1 text-xs tabular-nums opacity-80"
        aria-label="当前时间"
      >
        {formatTime(currentTime)}
      </span>
      {onDownload && (
        <button
          type="button"
          aria-label="下载视频"
          disabled={downloading || !canDownload}
          onClick={onDownload}
          className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-current/10 disabled:opacity-50"
        >
          {downloading ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-5" />}
        </button>
      )}
    </div>
  );
}
