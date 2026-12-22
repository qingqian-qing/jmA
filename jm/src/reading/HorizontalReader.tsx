import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReadImage } from "../sources/readingAdapter";
import type { PagedFit } from "../settings/readerPrefs";
import PageImage from "./PageImage";
import type { ProcessedMap, Ref } from "./types";

/** 页面还没解码时的宽高比（宽 / 高），漫画竖页大约 0.7。 */
const DEFAULT_RATIO = 0.7;
const END_TILE_WIDTH = "42vw";

export type HorizontalReaderProps = {
  images: ReadImage[];
  processed: ProcessedMap;
  total: number;
  startPage?: number;
  fit: PagedFit;
  pageGap: number;
  preloadCount: number;
  onPageChange: (page: number) => void;
  onWindowChange: (start: number, end: number) => void;
  onRetry: (index: number) => void;
  onReachEnd?: (dir: 1 | -1) => void;
  hasPrevChapter?: boolean;
  hasNextChapter?: boolean;
  scrollApiRef?: Ref<{ scrollBy: (dx: number) => void } | null>;
  seekRef?: Ref<((page: number) => void) | null>;
};

/**
 * 连续 · 左右：一章的图片横向排成一条，按页面高度定宽，横向连续滚动。
 *
 * 每一页的宽度由 `aspect-ratio` 从高度推出，图片解码后再换成真实比例；比例
 * 变化会让后面的页面位移，所以每次都把滚动位置重新锚回当前页。首尾各有一块
 * 「上一话 / 下一话」，点一下进入相邻章节。
 */
export default function HorizontalReader(props: HorizontalReaderProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tilesRef = useRef<(HTMLDivElement | null)[]>([]);
  const [ratios, setRatios] = useState<Record<number, number>>({});
  const lastRatioRef = useRef(DEFAULT_RATIO);
  const anchorRef = useRef<{ index: number; offset: number }>({ index: 0, offset: 0 });
  const initialRef = useRef(false);
  const propsRef = useRef(props);
  propsRef.current = props;

  const report = useCallback(() => {
    const el = containerRef.current;
    const current = propsRef.current;
    const length = current.images.length;
    if (!el || !length) return;
    const left = el.scrollLeft;
    let index = 0;
    for (let i = 0; i < length; i += 1) {
      const tile = tilesRef.current[i];
      if (!tile) break;
      if (tile.offsetLeft <= left + 4) index = i;
      else break;
    }
    anchorRef.current = { index, offset: left - (tilesRef.current[index]?.offsetLeft ?? 0) };
    current.onPageChange(index + 1);
    current.onWindowChange(
      Math.max(0, index - 2),
      Math.min(length, index + current.preloadCount + 1),
    );
  }, []);

  const scrollToPage = useCallback((page: number) => {
    const current = propsRef.current;
    const el = containerRef.current;
    const length = current.images.length;
    if (!el || !length) return;
    const index = Math.max(0, Math.min(length - 1, page - 1));
    const tile = tilesRef.current[index];
    if (!tile) return;
    el.scrollLeft = tile.offsetLeft;
    report();
  }, [report]);

  useEffect(() => {
    if (initialRef.current || !props.images.length) return;
    initialRef.current = true;
    const start = props.startPage ?? 1;
    if (start > 1) scrollToPage(start);
    else report();
  }, [props.images.length, props.startPage, report, scrollToPage]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    const anchor = anchorRef.current;
    const tile = tilesRef.current[anchor.index];
    if (!el || !tile) return;
    const target = tile.offsetLeft + anchor.offset;
    if (Math.abs(el.scrollLeft - target) >= 1) el.scrollLeft = target;
  }, [ratios]);

  useEffect(() => {
    const api = props.scrollApiRef;
    if (!api) return undefined;
    api.current = {
      scrollBy: (dx: number) => {
        const el = containerRef.current;
        if (el) el.scrollLeft += dx;
      },
    };
    return () => {
      api.current = null;
    };
  }, [props.scrollApiRef]);

  useEffect(() => {
    const ref = props.seekRef;
    if (!ref) return undefined;
    ref.current = scrollToPage;
    return () => {
      ref.current = null;
    };
  }, [props.seekRef, scrollToPage]);

  const handleImageLoad = useCallback((index: number, ratio: number) => {
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    lastRatioRef.current = ratio;
    setRatios((prev) => (prev[index] === ratio ? prev : { ...prev, [index]: ratio }));
  }, []);

  return (
    <div
      ref={containerRef}
      data-reader-horizontal="true"
      className="h-full w-full overflow-x-auto overflow-y-hidden overscroll-x-contain"
      style={{ touchAction: "pan-x" }}
      onScroll={report}
    >
      <div className="relative flex h-full items-stretch">
        {props.hasPrevChapter ? (
          <button
            type="button"
            className="flex h-full flex-none flex-col items-center justify-center gap-2 bg-black/80 text-sm text-white"
            style={{ width: END_TILE_WIDTH }}
            onClick={() => props.onReachEnd?.(-1)}
          >
            <ChevronLeft size={28} />
            上一话
          </button>
        ) : null}
        {props.images.map((image, index) => {
          const ratio = ratios[index] ?? lastRatioRef.current;
          const entry = props.processed[index];
          return (
            <div
              key={`${index}-${image.url}`}
              ref={(node) => {
                tilesRef.current[index] = node;
              }}
              className="h-full flex-none"
              style={{ aspectRatio: String(ratio), marginRight: `${props.pageGap}px` }}
            >
              <PageImage
                index={index}
                processedUrl={entry?.url}
                error={entry?.error}
                retries={entry?.retries}
                isQueued={!entry?.url && !entry?.error}
                fit={props.fit}
                onRetry={props.onRetry}
                onImageLoad={handleImageLoad}
              />
            </div>
          );
        })}
        {props.hasNextChapter ? (
          <button
            type="button"
            className="flex h-full flex-none flex-col items-center justify-center gap-2 bg-black/80 text-sm text-white"
            style={{ width: END_TILE_WIDTH }}
            onClick={() => props.onReachEnd?.(1)}
          >
            下一话
            <ChevronRight size={28} />
          </button>
        ) : null}
      </div>
    </div>
  );
}
