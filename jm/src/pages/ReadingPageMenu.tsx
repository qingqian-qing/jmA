import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Home,
  List,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Settings as SettingsIcon,
  Smartphone,
  Tablet,
  Timer,
  X,
} from "lucide-react";
import { formatChapterTitle, toNavigationId } from "../reading/navigation";
import type { ChapterNavItem } from "../reading/navigation";
import type { ReaderOrientation } from "../settings/readerPrefs";

/** 供上层（返回键处理）关闭最上面那层浮层。 */
export type ReadingMenuApi = {
  closeTop: () => boolean;
};

export type ReadingPageMenuProps = {
  visible: boolean;
  title: string;
  page: number;
  total: number;
  onSeek: (page: number) => void;
  chapterTitle: string;
  chapters: ChapterNavItem[];
  chapterId: string;
  onOpenChapter: (chapterId: string, chapterTitle: string) => void;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  hasPrevChapter: boolean;
  hasNextChapter: boolean;
  onBack: () => void;
  backLabel?: string;
  onGoHome: () => void;
  onClose: () => void;
  /** 夜间模式开关 */
  nightMode: boolean;
  onToggleNightMode: () => void;
  /** 屏幕方向：竖 / 横 / 自动 */
  orientation: ReaderOrientation;
  onCycleOrientation: () => void;
  /** 自动翻页 */
  autoTurning: boolean;
  onToggleAutoTurn: () => void;
  autoTurnTitle: string;
  autoTurnValue: number;
  autoTurnUnit: string;
  onAutoTurnDelta: (delta: number) => void;
  onStopAutoTurn: () => void;
  /** 阅读器内的设置面板 */
  settingsPanel: ReactNode;
  apiRef?: RefObject<ReadingMenuApi | null>;
};

type Overlay = "chapters" | "jump" | "settings" | null;

const button =
  "flex h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2 text-xs hover:bg-white/10 active:bg-white/15 disabled:opacity-35";
const bar = "fixed left-0 right-0 z-50 bg-[#241c19]/95 text-sm text-[#fff6ed] motion-safe:transition motion-safe:duration-200";

export default function ReadingPageMenu(props: ReadingPageMenuProps) {
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [jumpValue, setJumpValue] = useState("");
  const current = useRef<HTMLButtonElement>(null);
  const index = props.chapters.findIndex((item) => toNavigationId(item.id) === props.chapterId);

  const open = (item: ChapterNavItem) => {
    setOverlay(null);
    props.onOpenChapter(toNavigationId(item.id), formatChapterTitle(item));
  };

  useEffect(() => {
    if (!props.visible) setOverlay(null);
    setJumpValue("");
  }, [props.visible, props.chapterId]);

  useEffect(() => {
    if (overlay === "chapters") current.current?.scrollIntoView({ block: "center" });
  }, [overlay, props.chapterId]);

  // 上层的返回键先问这里有没有浮层要关。
  useEffect(() => {
    const api = props.apiRef;
    if (!api) return;
    api.current = {
      closeTop: () => {
        if (!overlay) return false;
        setOverlay(null);
        return true;
      },
    };
    return () => {
      api.current = null;
    };
  }, [overlay, props.apiRef]);

  const orientationIcon = useMemo(() => {
    if (props.orientation === "landscape") return <Tablet size={17} />;
    if (props.orientation === "portrait") return <Smartphone size={17} />;
    return <RotateCcw size={17} />;
  }, [props.orientation]);

  const orientationLabel = useMemo(() => {
    if (props.orientation === "landscape") return "横屏";
    if (props.orientation === "portrait") return "竖屏";
    return "自动";
  }, [props.orientation]);

  const total = Math.max(1, props.total || 0);
  const page = Math.min(Math.max(1, props.page || 1), total);

  // Outside the pull-to-refresh surface so swiping the directory never changes chapters.
  return createPortal(
    <div data-reader-menu inert={!props.visible} onClick={(event) => event.stopPropagation()}>
      <div
        className={`${bar} top-0 pt-[var(--safe-area-top,0px)] ${
          props.visible ? "opacity-100" : "pointer-events-none -translate-y-full opacity-0"
        }`}
      >
        <div className="mx-auto flex max-w-[900px] items-center gap-1 px-2 py-2">
          <button
            type="button"
            aria-label={props.backLabel ?? "返回详情"}
            className={button}
            onClick={props.onBack}
          >
            <ArrowLeft size={21} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{props.title}</div>
            <div className="truncate text-xs text-[#ffc59d]">{props.chapterTitle}</div>
          </div>
          <button
            type="button"
            aria-label="打开目录"
            className={button}
            onClick={() => setOverlay(overlay === "chapters" ? null : "chapters")}
          >
            <List size={19} />
          </button>
          <button
            type="button"
            aria-label="打开设置"
            className={button}
            onClick={() => setOverlay(overlay === "settings" ? null : "settings")}
          >
            <SettingsIcon size={18} />
          </button>
          <button type="button" aria-label="返回主页" className={button} onClick={props.onGoHome}>
            <Home size={19} />
          </button>
          <button type="button" aria-label="关闭菜单" className={button} onClick={props.onClose}>
            <X size={21} />
          </button>
        </div>
      </div>

      {props.visible && overlay === "chapters" ? (
        <div
          className="fixed inset-0 z-[60] flex justify-end bg-black/55"
          onClick={() => setOverlay(null)}
        >
          <nav
            aria-label="章节目录"
            className="flex h-full w-[82vw] max-w-[360px] flex-col bg-[#241c19] text-[#fff6ed] shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 pb-2 pt-[calc(var(--safe-area-top,0px)+1rem)]">
              <span className="text-sm font-semibold">目录</span>
              <button
                type="button"
                aria-label="关闭目录"
                className={button}
                onClick={() => setOverlay(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-2 pb-[var(--safe-area-bottom,0px)]">
              {props.chapters.map((item, i) => (
                <button
                  type="button"
                  key={toNavigationId(item.id)}
                  ref={i === index ? current : null}
                  aria-current={i === index ? "true" : undefined}
                  className="block min-h-11 w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-white/10 aria-[current=true]:bg-[#ffad79]/15 aria-[current=true]:text-[#ffbc92]"
                  onClick={() => open(item)}
                >
                  {formatChapterTitle(item)}
                </button>
              ))}
            </div>
          </nav>
        </div>
      ) : null}

      {props.visible && overlay === "jump" ? (
        <div
          className="fixed inset-0 z-[60] grid place-items-center bg-black/55 px-6"
          onClick={() => setOverlay(null)}
        >
          <div
            role="dialog"
            aria-label="跳页对话框"
            className="w-full max-w-[320px] rounded-2xl bg-[#241c19] p-4 text-[#fff6ed] shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 text-sm font-semibold">跳页</div>
            <input
              type="number"
              inputMode="numeric"
              aria-label="页码"
              min={1}
              max={total}
              value={jumpValue}
              placeholder={String(page)}
              className="mb-3 h-11 w-full rounded-xl bg-white/10 px-3 text-base text-white outline-none placeholder:text-white/40"
              onChange={(event) => setJumpValue(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                const value = Number(jumpValue);
                if (Number.isFinite(value)) props.onSeek(Math.min(total, Math.max(1, Math.round(value))));
                setOverlay(null);
              }}
            />
            <div className="flex justify-end gap-2">
              <button type="button" aria-label="取消跳页" className={button} onClick={() => setOverlay(null)}>
                取消
              </button>
              <button
                type="button"
                aria-label="确定跳页"
                className="flex h-11 items-center rounded-full bg-[#ffad79] px-4 text-[#241c19]"
                onClick={() => {
                  const value = Number(jumpValue);
                  if (Number.isFinite(value)) props.onSeek(Math.min(total, Math.max(1, Math.round(value))));
                  setOverlay(null);
                }}
              >
                确定
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {props.visible && overlay === "settings" ? (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/55"
          onClick={() => setOverlay(null)}
        >
          <div
            role="dialog"
            aria-label="阅读设置"
            className="max-h-[78dvh] w-full max-w-[720px] overflow-y-auto overscroll-contain rounded-t-3xl bg-zinc-50 p-4 text-zinc-900"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-zinc-900">阅读设置</span>
              <button
                type="button"
                aria-label="关闭设置"
                className="grid h-9 w-9 place-items-center rounded-full bg-white text-zinc-600"
                onClick={() => setOverlay(null)}
              >
                <X size={18} />
              </button>
            </div>
            {props.settingsPanel}
          </div>
        </div>
      ) : null}

      <div
        className={`${bar} bottom-0 pb-[var(--safe-area-bottom,0px)] ${
          props.visible ? "opacity-100" : "pointer-events-none translate-y-full opacity-0"
        }`}
      >
        <div className="mx-auto max-w-[900px] px-3 pb-2 pt-1 accent-[#ffad79]">
          {props.autoTurning ? (
            <div className="mb-1 flex h-11 items-center gap-2 rounded-2xl bg-white/10 px-2">
              <span className="min-w-0 flex-1 truncate text-xs text-[#ffc59d]">
                {props.autoTurnTitle} {props.autoTurnValue}
                {props.autoTurnUnit}
              </span>
              <button
                type="button"
                aria-label="减少自动翻页"
                className={button}
                onClick={() => props.onAutoTurnDelta(-1)}
              >
                <Minus size={16} />
              </button>
              <button
                type="button"
                aria-label="增加自动翻页"
                className={button}
                onClick={() => props.onAutoTurnDelta(1)}
              >
                <Plus size={16} />
              </button>
              <button
                type="button"
                aria-label="停止自动翻页"
                className="flex h-9 items-center rounded-full bg-[#ffad79] px-3 text-xs font-semibold text-[#241c19]"
                onClick={props.onStopAutoTurn}
              >
                停止
              </button>
            </div>
          ) : null}

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="上一话"
              className={button}
              disabled={!props.hasPrevChapter}
              onClick={props.onPrevChapter}
            >
              <ChevronLeft size={17} />
            </button>
            <input
              type="range"
              aria-label="进度"
              min={1}
              max={total}
              disabled={props.total < 2}
              value={page}
              className="h-11 min-w-0 flex-1 touch-none"
              onChange={(event) => props.onSeek(event.currentTarget.valueAsNumber)}
            />
            <button
              type="button"
              aria-label="跳页"
              className="h-8 shrink-0 rounded-full bg-white/10 px-3 text-xs tabular-nums text-[#ffc59d]"
              onClick={() => setOverlay("jump")}
            >
              {props.total ? `${page} / ${props.total}` : "—"}
            </button>
            <button
              type="button"
              aria-label="下一话"
              className={button}
              disabled={!props.hasNextChapter}
              onClick={props.onNextChapter}
            >
              <ChevronRight size={17} />
            </button>
          </div>

          <div className="mt-1 flex items-center justify-between gap-1 text-[13px]">
            <button
              type="button"
              aria-label="夜间模式"
              aria-pressed={props.nightMode}
              className={button}
              onClick={props.onToggleNightMode}
            >
              <Moon size={17} />
              夜间
            </button>
            <button
              type="button"
              aria-label="屏幕方向"
              className={button}
              onClick={props.onCycleOrientation}
            >
              {orientationIcon}
              {orientationLabel}
            </button>
            <button
              type="button"
              aria-label="自动翻页"
              aria-pressed={props.autoTurning}
              className={button}
              onClick={props.onToggleAutoTurn}
            >
              <Timer size={17} />
              自动
            </button>
            <button
              type="button"
              aria-label="目录"
              className={button}
              aria-expanded={overlay === "chapters"}
              onClick={() => setOverlay(overlay === "chapters" ? null : "chapters")}
            >
              <List size={17} />
              目录
            </button>
            <button
              type="button"
              aria-label="设置"
              className={button}
              aria-expanded={overlay === "settings"}
              onClick={() => setOverlay(overlay === "settings" ? null : "settings")}
            >
              <SettingsIcon size={16} />
              设置
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
