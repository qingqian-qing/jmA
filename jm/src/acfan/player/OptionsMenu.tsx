import { Check } from "lucide-react";

import { cx } from "./format";

export type AspectMode = "fit" | "fill" | "zoom";

const ASPECTS: { value: AspectMode; label: string }[] = [
  { value: "fit", label: "适应" },
  { value: "fill", label: "填充" },
  { value: "zoom", label: "裁剪" },
];

/**
 * Options switcher: episode list, picture ratio and (when the stream offers
 * several levels) the quality.
 */
export default function OptionsMenu({
  dark,
  episodes,
  currentKey,
  onSelectEpisode,
  aspect,
  onAspect,
  qualities,
  quality,
  onQuality,
}: {
  dark: boolean;
  episodes: ReadonlyArray<{ id: string; title: string }>;
  currentKey?: string;
  onSelectEpisode: (id: string) => void;
  aspect: AspectMode;
  onAspect: (mode: AspectMode) => void;
  qualities: { index: number; label: string }[];
  quality: number;
  onQuality: (index: number) => void;
}) {
  const item = cx(
    "flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-current/10",
  );
  return (
    <div
      role="dialog"
      aria-label="选项"
      data-testid="player-options-menu"
      className={cx(
        "max-h-[60vh] w-72 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-2xl border p-2 shadow-xl",
        dark ? "border-white/10 bg-zinc-900/95 text-white" : "border-zinc-200 bg-white/95 text-zinc-900",
      )}
    >
      <div className="px-2.5 pb-1 pt-1 text-[11px] uppercase tracking-wide opacity-60">画面比例</div>
      <div className="flex gap-1 pb-2">
        {ASPECTS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={aspect === value}
            onClick={() => onAspect(value)}
            className={cx(item, "justify-center", aspect === value && "bg-current/10 font-semibold")}
          >
            {label}
          </button>
        ))}
      </div>
      {qualities.length > 1 && (
        <>
          <div className="px-2.5 pb-1 pt-1 text-[11px] uppercase tracking-wide opacity-60">清晰度</div>
          <div className="flex flex-wrap gap-1 pb-2">
            <button
              type="button"
              aria-pressed={quality < 0}
              onClick={() => onQuality(-1)}
              className={cx(item, "justify-center", quality < 0 && "bg-current/10 font-semibold")}
            >
              自动
            </button>
            {qualities.map((entry) => (
              <button
                key={entry.index}
                type="button"
                aria-pressed={quality === entry.index}
                onClick={() => onQuality(entry.index)}
                className={cx(item, "justify-center", quality === entry.index && "bg-current/10 font-semibold")}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </>
      )}
      {episodes.length > 0 && (
        <>
          <div className="px-2.5 pb-1 pt-1 text-[11px] uppercase tracking-wide opacity-60">选集</div>
          <div className="flex flex-col">
            {episodes.map((episode, index) => {
              const active = episode.id === currentKey;
              return (
                <button
                  key={episode.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectEpisode(episode.id)}
                  className={cx(item, active && "font-semibold text-[#ff974f]")}
                >
                  <span className="min-w-0 flex-1 truncate">{episode.title || `第 ${index + 1} 集`}</span>
                  {active && <Check className="size-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
