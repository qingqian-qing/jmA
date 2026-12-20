import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, Home, List, SlidersHorizontal, X } from "lucide-react";
import { formatChapterTitle, toNavigationId } from "../reading/navigation";
import type { ChapterNavItem } from "../reading/navigation";

type ReadingPageMenuProps = {
  visible: boolean;
  title: string;
  page: number;
  total: number;
  onSeek: (page: number) => void;
  chapterTitle: string;
  chapters: ChapterNavItem[];
  chapterId: string;
  onOpenChapter: (chapterId: string, chapterTitle: string) => void;
  onGoHome: () => void;
  onBack: () => void;
  backLabel?: string;
  onClose: () => void;
  localScale: number | null;
  effectiveScale: number;
  minScalePercent: number;
  maxScalePercent: number;
  defaultScalePercent: number;
  onLocalScaleChange: (value: number) => void;
  onLocalScaleReset: () => void;
  onLocalScaleFollow: () => void;
  wheelMultiplier: number;
  onWheelMultiplierChange: (value: number) => void;
  continuousReading: boolean;
  onContinuousReadingChange: (enabled: boolean) => void;
};

const button = "flex h-11 min-w-11 items-center justify-center gap-1 rounded-full hover:bg-white/10 active:bg-white/15 disabled:opacity-35";
const bar = "fixed left-0 right-0 z-50 bg-[#241c19]/95 text-sm text-[#fff6ed] motion-safe:transition motion-safe:duration-200";

export default function ReadingPageMenu(props: ReadingPageMenuProps) {
  const [panel, setPanel] = useState<"chapters" | "settings" | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const current = useRef<HTMLButtonElement>(null);
  const index = props.chapters.findIndex((item) => toNavigationId(item.id) === props.chapterId);
  const open = (item: ChapterNavItem) => props.onOpenChapter(toNavigationId(item.id), formatChapterTitle(item));
  useEffect(() => {
    if (!props.visible) setPanel(null);
    setPreview(null);
  }, [props.visible, props.chapterId]);
  useEffect(() => {
    if (panel === "chapters") current.current?.scrollIntoView({ block: "center" });
  }, [panel, props.chapterId]);

  // Outside the pull-to-refresh surface so swiping the directory never changes chapters.
  return createPortal(
    <div data-reader-menu inert={!props.visible} onClick={(event) => event.stopPropagation()}>
      <div className={`${bar} top-0 pt-[var(--safe-area-top,0px)] ${props.visible ? "opacity-100" : "pointer-events-none -translate-y-full opacity-0"}`}>
        <div className="mx-auto flex max-w-[900px] items-center gap-1 px-2 py-2">
          <button type="button" aria-label={props.backLabel ?? "返回详情"} className={button} onClick={props.onBack}><ArrowLeft size={21} /></button>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{props.title}</div>
            <div className="truncate text-xs text-[#ffc59d]">{props.chapterTitle}</div>
          </div>
          <button type="button" aria-label="返回主页" className={button} onClick={props.onGoHome}><Home size={19} /></button>
          <button type="button" aria-label="关闭菜单" className={button} onClick={props.onClose}><X size={21} /></button>
        </div>
      </div>
      <div className={`${bar} bottom-0 pb-[var(--safe-area-bottom,0px)] ${props.visible ? "opacity-100" : "pointer-events-none translate-y-full opacity-0"}`}>
        <div className="mx-auto max-w-[900px] px-4 pb-2 pt-1 accent-[#ffad79]">
          {panel === "chapters" && (
            <nav aria-label="章节目录" className="max-h-[45dvh] overflow-y-auto overscroll-contain border-b border-white/15 py-2">
              {props.chapters.map((item, i) => (
                <button type="button" key={toNavigationId(item.id)} ref={i === index ? current : null}
                  aria-current={i === index ? "true" : undefined}
                  className="block min-h-11 w-full rounded-xl px-3 py-2 text-left hover:bg-white/10 aria-[current=true]:bg-[#ffad79]/15 aria-[current=true]:text-[#ffbc92]"
                  onClick={() => open(item)}>{formatChapterTitle(item)}</button>
              ))}
            </nav>
          )}
          {panel === "settings" && (
            <div className="max-h-[45dvh] space-y-3 overflow-y-auto overscroll-contain border-b border-white/15 py-3">
              <label className="flex min-h-11 items-center justify-between">连续阅读
                <input type="checkbox" checked={props.continuousReading} className="size-5" onChange={(e) => props.onContinuousReadingChange(e.currentTarget.checked)} />
              </label>
              <label className="block">本书缩放 {Math.round((props.localScale ?? 1) * 100)}% · 实际 {Math.round(props.effectiveScale * 100)}%
                <input type="range" min={props.minScalePercent} max={props.maxScalePercent} step={5} value={Math.round((props.localScale ?? 1) * 100)}
                  className="block h-8 w-full" onChange={(e) => props.onLocalScaleChange(e.currentTarget.valueAsNumber / 100)} />
              </label>
              <div className="flex gap-4 text-[#ffc59d]">
                <button type="button" className={button} onClick={props.onLocalScaleReset}>重置局部（{props.defaultScalePercent}%）</button>
                <button type="button" className={button} onClick={props.onLocalScaleFollow}>跟随全局</button>
              </div>
              <label className="hidden [@media(min-width:768px)_and_(pointer:fine)_and_(hover:hover)]:block">滚动倍率（全局） {props.wheelMultiplier.toFixed(1)}x
                <input type="range" min={1} max={6} step={0.1} value={props.wheelMultiplier} className="block h-8 w-full"
                  onChange={(e) => props.onWheelMultiplierChange(e.currentTarget.valueAsNumber)} />
              </label>
            </div>
          )}
          <div className="flex items-center gap-4">
            <input type="range" aria-label="跳转页码" min={1} max={props.total || 1} disabled={props.total < 2}
              value={preview ?? props.page} className="h-11 min-w-0 flex-1 touch-none"
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setPreview(props.page); }}
              onChange={(e) => {
                const page = e.currentTarget.valueAsNumber;
                if (preview === null) props.onSeek(page);
                else setPreview(page);
              }}
              onPointerUp={(e) => { props.onSeek(e.currentTarget.valueAsNumber); setPreview(null); }}
              onPointerCancel={() => setPreview(null)} />
            <output className="text-xs tabular-nums text-[#ffc59d]">{props.total ? `${preview ?? props.page} / ${props.total}` : "—"}</output>
          </div>
          <div className="flex items-center justify-between text-[13px]">
            <button type="button" className={button} disabled={index <= 0} onClick={() => open(props.chapters[index - 1])}><ChevronLeft size={17} />上一话</button>
            <button type="button" className={button} aria-expanded={panel === "chapters"} onClick={() => setPanel(panel === "chapters" ? null : "chapters")}><List size={17} />目录</button>
            <button type="button" className={button} aria-expanded={panel === "settings"} onClick={() => setPanel(panel === "settings" ? null : "settings")}><SlidersHorizontal size={16} />设置</button>
            <button type="button" className={button} disabled={index < 0 || index >= props.chapters.length - 1} onClick={() => open(props.chapters[index + 1])}>下一话<ChevronRight size={17} /></button>
          </div>
        </div>
      </div>
    </div>, document.body,
  );
}
