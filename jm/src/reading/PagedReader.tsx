import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import type { ReadImage } from "../sources/readingAdapter";
import type { PagedFit, PageAnimation } from "../settings/readerPrefs";
import PageImage from "./PageImage";
import type { ProcessedMap } from "./types";

const ANIM_MS = 240;
/** 拖动超过页面宽度的这个比例就翻页。 */
const SWIPE_RATIO = 0.2;
const DRAG_START_PX = 8;

type AnimState = {
  from: number;
  to: number;
  dir: 1 | -1;
  /** idle = 只显示当前页；out = 旧页已就位、新页在屏外；in = 过渡进行中 */
  phase: "idle" | "out" | "in";
};

export type PagedReaderProps = {
  images: ReadImage[];
  processed: ProcessedMap;
  /** 当前页（1 起） */
  page: number;
  total: number;
  animation: PageAnimation;
  /** 从右到左：下一页在左边 */
  rtl: boolean;
  fit: PagedFit;
  /** 滑动翻页：+1 下一页，-1 上一页。越界时由上层决定是否进入相邻章节。 */
  onSwipe: (dir: 1 | -1) => void;
  onRetry: (index: number) => void;
};

/**
 * 分页模式的一屏：单页铺满，横向拖动翻页，可选滑动 / 淡入动画。
 *
 * 页码由上层持有（它要据此调度图片与保存进度），这里只负责把「页码变了」变成
 * 一次可见的过渡：旧页退场、新页入场。点击不归这里管 —— 点击分区在根节点上。
 */
export default function PagedReader(props: PagedReaderProps) {
  const { page } = props;
  const [anim, setAnim] = useState<AnimState>({ from: page, to: page, dir: 1, phase: "idle" });
  const [trackedPage, setTrackedPage] = useState(page);
  const [drag, setDrag] = useState(0);
  const dragRef = useRef<{ id: number; x: number; y: number; active: boolean } | null>(null);
  const suppressClickUntilRef = useRef(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // 渲染期同步状态：页码一变就把旧页留在场上，否则第一帧会闪一下新页。
  if (trackedPage !== page) {
    const dir: 1 | -1 = page > trackedPage ? 1 : -1;
    setTrackedPage(page);
    setAnim({
      from: trackedPage,
      to: page,
      dir,
      phase: props.animation === "none" ? "idle" : "out",
    });
  }

  useEffect(() => {
    if (anim.phase === "out") {
      // 不用 rAF：页面在后台时 rAF 不触发，动画会永远停在「旧页」上。
      const timer = window.setTimeout(() => {
        setAnim((prev) => (prev.phase === "out" ? { ...prev, phase: "in" } : prev));
      }, 20);
      return () => window.clearTimeout(timer);
    }
    if (anim.phase === "in") {
      const timer = window.setTimeout(() => {
        setAnim((prev) => (prev.phase === "in" ? { ...prev, phase: "idle" } : prev));
      }, ANIM_MS + 40);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [anim]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, active: false };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // jsdom / 合成事件没有可捕获的指针，忽略即可。
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state || state.id !== event.pointerId) return;
    const dx = event.clientX - state.x;
    const dy = event.clientY - state.y;
    if (!state.active) {
      if (Math.abs(dx) < DRAG_START_PX && Math.abs(dy) < DRAG_START_PX) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        dragRef.current = null;
        return;
      }
      state.active = true;
    }
    setDrag(dx);
  };

  const finishDrag = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const state = dragRef.current;
    dragRef.current = null;
    if (!state || !state.active) {
      setDrag(0);
      return;
    }
    const dx = event.clientX - state.x;
    const width = containerRef.current?.clientWidth || window.innerWidth || 1;
    // 浏览器在拖动结束后仍会在共同祖先上派发 click；真拖动过就把它吞掉，
    // 否则一次滑动会既翻页又触发点击分区。
    suppressClickUntilRef.current = Date.now() + 350;
    setDrag(0);
    if (cancelled || Math.abs(dx) < width * SWIPE_RATIO) return;
    const forward = props.rtl ? dx > 0 : dx < 0;
    props.onSwipe(forward ? 1 : -1);
  };

  const showOld = anim.phase !== "idle" && anim.from !== anim.to;
  const sign = props.rtl ? -1 : 1;
  const incomingStart = sign * anim.dir * 100;
  const outgoingEnd = -incomingStart;
  const inPhase = anim.phase === "in";
  const isFade = props.animation === "fade";
  const transition = inPhase
    ? `transform ${ANIM_MS}ms ease-out, opacity ${ANIM_MS}ms ease-out`
    : "none";

  const oldStyle: CSSProperties = {
    transition,
    transform: isFade ? "none" : `translateX(${inPhase ? outgoingEnd : 0}%)`,
    opacity: isFade ? (inPhase ? 0 : 1) : 1,
  };
  const newStyle: CSSProperties = {
    transition,
    transform: isFade
      ? "none"
      : `translateX(${inPhase ? 0 : incomingStart}%)${drag ? ` translateX(${drag}px)` : ""}`,
    opacity: isFade ? (inPhase ? 1 : 0) : 1,
  };

  const renderLayer = (index: number, style: CSSProperties, key: string) => {
    const entry = props.processed[index];
    const image = props.images[index];
    if (!image) return null;
    return (
      <div key={key} className="absolute inset-0 flex items-center justify-center" style={style}>
        <PageImage
          index={index}
          processedUrl={entry?.url}
          error={entry?.error}
          retries={entry?.retries}
          isQueued={!entry?.url && !entry?.error}
          fit={props.fit}
          onRetry={props.onRetry}
        />
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      data-reader-paged="true"
      data-page={page}
      data-total={props.total}
      className="relative h-full w-full overflow-hidden"
      style={{ touchAction: "none" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => finishDrag(event, false)}
      onPointerCancel={(event) => finishDrag(event, true)}
      onClickCapture={(event) => {
        if (Date.now() > suppressClickUntilRef.current) return;
        suppressClickUntilRef.current = 0;
        event.stopPropagation();
        event.preventDefault();
      }}
    >
      {showOld ? renderLayer(anim.from - 1, oldStyle, `old-${anim.from}`) : null}
      {renderLayer(page - 1, newStyle, `page-${page}`)}
    </div>
  );
}
