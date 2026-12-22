import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, MouseEvent as ReactMouseEvent, SetStateAction } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AlertTriangle, Info, RefreshCw } from "lucide-react";
import type { Session } from "../auth/session";
import { getImgBase } from "../config/endpoints";
import Loading from "../components/Loading";
import { useToast } from "../components/Toast";
import { upsertReadProgress } from "../reading/progress";
import type { ReadProgress } from "../reading/progress";
import { formatChapterTitle, toNavigationId } from "../reading/navigation";
import type { ChapterNavItem } from "../reading/navigation";
import { createReadingAdapter } from "../sources/readingAdapter";
import type { ReadImage, ReadingAdapter } from "../sources/readingAdapter";
import {
  registerBackHandler,
  setImmersive,
  setKeepScreenOn,
  setVolumeKeyPaging,
} from "../platform/shell";
import { startReadingClock } from "../stats/readingClock";
import ReadingPageMenu from "./ReadingPageMenu";
import type { ReadingMenuApi } from "./ReadingPageMenu";
import ReadingPullContainer from "./ReadingPullContainer";
import HorizontalReader from "../reading/HorizontalReader";
import PagedReader from "../reading/PagedReader";
import ReaderSettingsPanel from "../reading/ReaderSettingsPanel";
import { nightModeOverlayStyle } from "../reading/nightMode";
import { applyReaderOrientation, releaseReaderOrientation } from "../reading/orientation";
import type { ChapterMeta, ProcessedMap, Ref } from "../reading/types";
import { useProgressWriter } from "../reading/useProgressWriter";
import { useReaderPrefs, useUpdateReaderPrefs } from "../reading/useReaderPrefs";
import {
  MAX_AUTO_SCROLL_SPEED,
  MAX_AUTO_TURN_INTERVAL,
  MIN_AUTO_SCROLL_SPEED,
  MIN_AUTO_TURN_INTERVAL,
  READER_BACKGROUNDS,
  isHorizontalMode,
  isPagedMode,
  isRtlMode,
  tapActionFor,
} from "../settings/readerPrefs";
import type { PageAnimation, PagedFit, ReaderOrientation, TapZone } from "../settings/readerPrefs";
import {
  DEFAULT_READ_IMG_SCALE,
  getContinuousReading,
  getReadImageScale,
  getReadAwake,
  getPageStep,
  getReadImmersive,
  getReadMaxConcurrency,
  getReadVolumeKeys,
  getReadWheelMultiplier,
  MAX_READ_IMG_SCALE,
  MIN_READ_IMG_SCALE,
  setContinuousReading,
  setReadWheelMultiplier,
  subscribeSettings,
} from "../settings/userSettings";

type LoadInfoStats = {
  done: number;
  inFlight: number;
  errors: number;
};

/**
 * Height of a page that has not been measured yet, used to size the virtual
 * list's placeholders. Vertical manga pages run about 1.4–1.6x their width, and
 * the reader column is `min(900px, viewport - page padding)` — a flat 1060px is
 * calibrated for desktop and overshot a phone page by roughly 2x, which made
 * fast scrolling jump whenever a placeholder got its real height.
 */
function estimatePageHeight(): number {
  const viewport = typeof window === "undefined" ? 412 : window.innerWidth;
  const padding = viewport >= 640 ? 48 : 32;
  const column = Math.max(240, Math.min(900, viewport - padding));
  return Math.round(column * 1.5);
}

type ReadingSchedulerProps = {
  aid: string;
  chapterId: string;
  adapter: ReadingAdapter;
  startPage?: number;
  currentPage: number;
  visibleStart: number;
  visibleEnd: number;
  images: ReadImage[];
  segmentNums: number[] | null;
  processedRef: Ref<ProcessedMap>;
  setProcessed: Dispatch<SetStateAction<ProcessedMap>>;
  objectUrlsByIndex: Ref<Map<number, string>>;
  readKeyRef: Ref<string>;
  genRef: Ref<number>;
  leavingRef: Ref<boolean>;
  maxConcurrencyRef: Ref<number>;
  requestToken: number;
  onInflightChange: (pages: number[], count: number) => void;
};

const ReadingLoadInfo = memo(function ReadingLoadInfo(props: {
  imagesLength: number;
  imgBase: string;
  scrambleId: number | null;
  scrambleError: string;
  segmentReady: boolean;
  stats: LoadInfoStats | null;
  inflightPages: number[];
  errorCount: number;
  onRetryAllErrors: () => void;
}) {
  const [open, setOpen] = useState(false);
  const maxQueuedShow = 6;
  const inflightDisplay = props.inflightPages.slice(0, maxQueuedShow).map((p) => `p${p}`);
  const inflightTotal = props.stats?.inFlight ?? props.inflightPages.length;
  const inflightMore = Math.max(0, inflightTotal - inflightDisplay.length);
  const loadComplete = Boolean(
    props.stats &&
      props.imagesLength > 0 &&
      props.stats.done >= props.imagesLength &&
      props.stats.inFlight === 0 &&
      props.stats.errors === 0,
  );
  useEffect(() => {
    if (open && loadComplete) {
      setOpen(false);
    }
  }, [open, loadComplete]);
  const infoTone = props.errorCount > 0 ? "text-red-200" : loadComplete ? "text-emerald-200" : "text-white";
  return (
    <div className="fixed right-[calc(var(--safe-area-right,0px)+1rem)] top-[calc(var(--safe-area-top,0px)+2.5rem)] z-40 flex flex-col items-end">
      <button
        type="button"
        className="glass-scrim inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs text-white"
        onClick={() => setOpen((v) => !v)}
      >
        <Info className={`h-3.5 w-3.5 ${infoTone}`} />
        {loadComplete ? "加载完成" : "载入信息"}
        {props.errorCount > 0 ? (
          <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-red-500/90 px-2 py-0.5 text-[10px] font-semibold text-white">
            <AlertTriangle className="h-3 w-3" />
            {props.errorCount}
          </span>
        ) : null}
        <span className="ml-2 opacity-75">{open ? "收起" : "展开"}</span>
      </button>
      {open ? (
        <div className="glass mt-2 max-w-[85vw] rounded-xl p-3 text-xs text-zinc-700">
          <div>共 {props.imagesLength} 张（图片域名：{props.imgBase}）</div>
          {props.scrambleId != null ? <div>scramble_id：{props.scrambleId}</div> : null}
          {props.scrambleError ? <div>scramble获取失败：{props.scrambleError}</div> : null}
          <div>{props.segmentReady ? "已计算分割参数" : "计算分割参数中…"}</div>
          {props.segmentReady && props.stats ? (
            <div>
              已完成 {props.stats.done} · 处理中 {props.stats.inFlight} · 错误{" "}
              {props.stats.errors}
            </div>
          ) : null}
          {props.errorCount > 0 ? (
            <button
              type="button"
              className="mt-2 inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700 hover:bg-red-100"
              onClick={props.onRetryAllErrors}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重试全部错误
            </button>
          ) : null}
          {props.segmentReady && props.inflightPages.length ? (
            <div>
              处理中：【{inflightDisplay.join(",")}
              {inflightMore > 0 ? `…+${inflightMore}` : ""}】
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

const ReadingScheduler = memo(function ReadingScheduler(props: ReadingSchedulerProps) {
  const inFlight = useRef<Set<number>>(new Set());
  const pumpScheduled = useRef<number | null>(null);
  const pumpFnRef = useRef<(() => void) | null>(null);
  const imagesRef = useRef<ReadImage[]>(props.images);
  const segmentNumsRef = useRef<number[] | null>(props.segmentNums);
  const rampLimitRef = useRef(1);
  const additiveCounterRef = useRef(0);

  useEffect(() => {
    imagesRef.current = props.images;
  }, [props.images]);

  useEffect(() => {
    segmentNumsRef.current = props.segmentNums;
  }, [props.segmentNums]);

  const emitInflight = useCallback(() => {
    const total = imagesRef.current.length;
    const count = inFlight.current.size;
    if (total === 0 || count === 0) {
      props.onInflightChange([], count);
      return;
    }
    const pages: number[] = [];
    inFlight.current.forEach((idx) => {
      if (idx < 0 || idx >= total) return;
      pages.push(idx + 1);
    });
    pages.sort((a, b) => a - b);
    props.onInflightChange(pages, count);
  }, [props.onInflightChange]);

  const clearPump = useCallback(() => {
    if (pumpScheduled.current != null) {
      window.clearTimeout(pumpScheduled.current);
      pumpScheduled.current = null;
    }
  }, []);

  useEffect(() => {
    emitInflight();
  }, [props.segmentNums, props.images.length, emitInflight]);

  useEffect(() => {
    return () => {
      clearPump();
      inFlight.current.clear();
    };
  }, [clearPump]);

  const schedulePump = useCallback(() => {
    if (props.leavingRef.current) return;
    if (pumpScheduled.current != null) return;
    pumpScheduled.current = window.setTimeout(() => {
      pumpScheduled.current = null;
      pumpFnRef.current?.();
    }, 0);
  }, [props.leavingRef]);

  const clampRampLimit = useCallback(() => {
    const configuredMax = Math.max(1, props.maxConcurrencyRef.current);
    if (rampLimitRef.current > configuredMax) {
      rampLimitRef.current = configuredMax;
    }
    if (rampLimitRef.current < 1) {
      rampLimitRef.current = 1;
    }
    return configuredMax;
  }, [props.maxConcurrencyRef]);

  const increaseRampLimit = useCallback(() => {
    const configuredMax = clampRampLimit();
    const prev = rampLimitRef.current;
    if (prev >= configuredMax) return false;
    const threshold = Math.min(configuredMax, 4);
    if (prev < threshold) {
      rampLimitRef.current = Math.min(configuredMax, Math.max(1, prev * 2));
      additiveCounterRef.current = 0;
      return rampLimitRef.current !== prev;
    }

    additiveCounterRef.current += 1;
    if (additiveCounterRef.current >= prev) {
      rampLimitRef.current = Math.min(configuredMax, prev + 1);
      additiveCounterRef.current = 0;
    }
    return rampLimitRef.current !== prev;
  }, [clampRampLimit]);

  const decreaseRampLimit = useCallback(() => {
    const configuredMax = clampRampLimit();
    const prev = rampLimitRef.current;
    rampLimitRef.current = Math.max(1, Math.min(configuredMax, Math.floor(prev / 2)));
    additiveCounterRef.current = 0;
    return rampLimitRef.current !== prev;
  }, [clampRampLimit]);

  const pump = useCallback(async () => {
    if (props.leavingRef.current) return;
    const configuredMax = clampRampLimit();
    const maxConcurrency = Math.max(1, Math.min(configuredMax, rampLimitRef.current));

    const currentSegs = segmentNumsRef.current;
    const currentImages = imagesRef.current;
    if (!currentSegs?.length || currentImages.length === 0) return;
    if (currentSegs.length !== currentImages.length) return;
    if (inFlight.current.size >= maxConcurrency) return;

    const total = currentImages.length;
    let page = props.currentPage;
    if (page <= 1 && (props.startPage ?? 1) > 1) {
      page = props.startPage ?? 1;
    }
    page = Math.min(total, Math.max(1, page));
    const cur = page - 1;

    const gen = props.genRef.current;
    const available = maxConcurrency - inFlight.current.size;
    const startNow: number[] = [];
    const visibleStart = Math.max(0, Math.min(total, props.visibleStart));
    const visibleEnd = Math.max(visibleStart, Math.min(total, props.visibleEnd));
    const consider = (idx: number) => {
      if (startNow.length >= available) return;
      if (startNow.includes(idx)) return;
      if (idx < 0 || idx >= total) return;
      const done = props.processedRef.current[idx];
      if (done?.url || done?.error) return;
      if (inFlight.current.has(idx)) return;
      startNow.push(idx);
    };
    for (let i = visibleStart; i < visibleEnd && startNow.length < available; i += 1) {
      consider(i);
    }
    for (let i = cur; i < total && startNow.length < available; i += 1) {
      consider(i);
    }
    for (let i = cur - 1; i >= 0 && startNow.length < available; i -= 1) {
      consider(i);
    }
    if (!startNow.length) return;

    for (const idx of startNow) {
      inFlight.current.add(idx);
      emitInflight();
      (async () => {
        let needBackoff = false;
        let shouldRampUp = false;
        try {
          if (props.leavingRef.current) return;
          const segs = segmentNumsRef.current;
          const imgs = imagesRef.current;
          const img = imgs[idx];
          if (!img) return;
          const num = Math.max(1, segs?.[idx] ?? 1);
          const { convertFileSrc } = await import("@tauri-apps/api/core");
          const fileOrUrl = await props.adapter.resolveImage({
            aid: props.aid,
            chapterId: props.chapterId,
            image: img,
            index: idx,
            num,
            readKey: props.readKeyRef.current,
          });
          if (props.leavingRef.current) return;
          if (gen !== props.genRef.current) return;
          const objectUrl = fileOrUrl.startsWith("http")
            ? fileOrUrl
            : convertFileSrc(fileOrUrl, "jmcache");
          const prevUrl = props.objectUrlsByIndex.current.get(idx);
          if (prevUrl?.startsWith("blob:")) URL.revokeObjectURL(prevUrl);
          props.objectUrlsByIndex.current.set(idx, objectUrl);
          const retries = props.processedRef.current[idx]?.retries;
          props.processedRef.current = {
            ...props.processedRef.current,
            [idx]: { url: objectUrl, retries },
          };
          props.setProcessed((prev) => ({ ...prev, [idx]: { url: objectUrl, retries } }));
          shouldRampUp = true;
        } catch (e) {
          if (gen !== props.genRef.current) return;
          const msg = e instanceof Error ? e.message : String(e);
          if (msg === "cancelled") return;
          needBackoff = true;
          const retries = props.processedRef.current[idx]?.retries ?? 0;
          props.processedRef.current = {
            ...props.processedRef.current,
            [idx]: { error: msg, retries },
          };
          props.setProcessed((prev) => ({ ...prev, [idx]: { error: msg, retries } }));
        } finally {
          if (!props.leavingRef.current && gen === props.genRef.current) {
            inFlight.current.delete(idx);
            emitInflight();
            if (needBackoff) {
              decreaseRampLimit();
            } else if (shouldRampUp) {
              increaseRampLimit();
            }
            schedulePump();
          }
        }
      })();
    }
  }, [
    clampRampLimit,
    decreaseRampLimit,
    emitInflight,
    increaseRampLimit,
    props.aid,
    props.currentPage,
    props.genRef,
    props.leavingRef,
    props.maxConcurrencyRef,
    props.objectUrlsByIndex,
    props.processedRef,
    props.readKeyRef,
    props.visibleEnd,
    props.visibleStart,
    props.setProcessed,
    props.startPage,
    schedulePump,
  ]);

  useEffect(() => {
    pumpFnRef.current = () => {
      void pump();
    };
  }, [pump]);

  useEffect(() => {
    schedulePump();
  }, [
    schedulePump,
    props.segmentNums,
    props.images.length,
    props.currentPage,
    props.startPage,
    props.requestToken,
  ]);

  return null;
});


type ReadingImageListProps = {
  seekRef?: Ref<((page: number) => void) | null>;
  aid: string;
  chapterId: string;
  readTitle?: string;
  coverUrl?: string;
  startPage?: number;
  images: ReadImage[];
  segmentNums: number[] | null;
  chapterMeta: ChapterMeta;
  effectiveScale: number;
  defaultItemHeight: number;
  itemGap: number;
  overscan: number;
  processed: ProcessedMap;
  inflightSet: Set<number>;
  pageIndexRef: Ref<number | null>;
  onRetry: (index: number) => void;
  onPageChange: (page: number) => void;
  onWindowChange: (start: number, end: number) => void;
  onActivePage: (page: number, total: number) => void;
};

const ReadingImageList = memo(function ReadingImageList(props: ReadingImageListProps) {
  const {
    listRef,
    windowRange,
    currentPage,
    itemBaseHeights,
    setItemBaseHeights,
    heightPrefix,
    totalHeight,
    isViewportActive,
  } = useReadingWindow({
    aid: props.aid,
    readTitle: props.readTitle,
    coverUrl: props.coverUrl,
    startPage: props.startPage,
    imagesLength: props.images.length,
    effectiveScale: props.effectiveScale,
    defaultItemHeight: props.defaultItemHeight,
    itemGap: props.itemGap,
    overscan: props.overscan,
    chapterMeta: props.chapterMeta,
    pageIndexRef: props.pageIndexRef,
    resetKey: props.chapterId,
  });

  useLayoutEffect(() => {
    const ref = props.seekRef;
    if (!ref) return;
    ref.current = (page) => {
      const list = listRef.current;
      if (!list || !props.images.length) return;
      const index = Math.max(0, Math.min(props.images.length - 1, page - 1));
      window.scrollBy({ top: list.getBoundingClientRect().top + heightPrefix[index], behavior: "instant" });
    };
    return () => { ref.current = null; };
  }, [props.seekRef, props.images.length, heightPrefix, listRef]);

  useEffect(() => {
    props.onPageChange(currentPage);
  }, [currentPage, props.onPageChange]);

  useEffect(() => {
    props.onWindowChange(windowRange.start, windowRange.end);
  }, [props.onWindowChange, windowRange.end, windowRange.start]);

  useEffect(() => {
    if (isViewportActive) props.onActivePage(currentPage, props.images.length);
  }, [currentPage, isViewportActive, props.images.length, props.onActivePage]);

  const handleMeasured = useCallback(
    (index: number, height: number) => {
      setItemBaseHeights((prev) => (prev[index] === height ? prev : { ...prev, [index]: height }));
    },
    [setItemBaseHeights],
  );

  const handleVisible = useCallback((_index: number) => {}, []);

  return (
    <div className="flex flex-col">
      <div ref={listRef}>
        <div style={{ height: `${heightPrefix[windowRange.start] ?? 0}px` }} />
        {props.images.slice(windowRange.start, windowRange.end).map((img, offset) => {
          const idx = windowRange.start + offset;
          const done = props.processed[idx];
          const isQueued = !done?.url && !done?.error && !props.inflightSet.has(idx);
          const base = itemBaseHeights[idx] ?? props.defaultItemHeight;
          const height = Math.max(1, Math.round(base * props.effectiveScale));
          const num = props.segmentNums?.[idx] ?? 0;
          return (
            <div key={`${idx}-${img.url}`} style={{ paddingBottom: `${props.itemGap}px` }}>
              <ProcessedImage
                src={img.url}
                num={num}
                alt={`p${idx + 1}`}
                index={idx}
                height={height}
                onVisible={handleVisible}
                onRetry={props.onRetry}
                onMeasured={handleMeasured}
                processedUrl={props.processed[idx]?.url}
                error={props.processed[idx]?.error}
                retries={props.processed[idx]?.retries}
                isQueued={isQueued}
              />
            </div>
          );
        })}
        <div
          style={{
            height: `${Math.max(0, totalHeight - (heightPrefix[windowRange.end] ?? 0))}px`,
          }}
        />
      </div>
    </div>
  );
});

function isEditingKeyTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName);
}

function getLocalImageScaleKey(aid: string) {
  return `jm_read_image_scale_local_${aid}`;
}

function loadLocalImageScale(aid: string): number | null {
  if (!aid) return null;
  try {
    const raw = localStorage.getItem(getLocalImageScaleKey(aid));
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    return Math.min(MAX_READ_IMG_SCALE, Math.max(MIN_READ_IMG_SCALE, n));
  } catch {
    return null;
  }
}

function saveLocalImageScale(aid: string, v: number | null) {
  if (!aid) return;
  try {
    const key = getLocalImageScaleKey(aid);
    if (v == null) {
      localStorage.removeItem(key);
      return;
    }
    const n = Math.min(MAX_READ_IMG_SCALE, Math.max(MIN_READ_IMG_SCALE, v));
    localStorage.setItem(key, String(n));
  } catch {
    // ignore
  }
}

function makeReadKey(aid: string, chapterId: string) {
  const base = `${aid}-${chapterId}-${Date.now()}`;
  try {
    // webview should support crypto, but keep fallback.
    const rand = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(16).slice(2);
    return `${base}-${rand}`;
  } catch {
    return `${base}-${Math.random().toString(16).slice(2)}`;
  }
}

function ProcessedImage(props: {
  src: string;
  num: number;
  alt: string;
  index: number;
  height: number;
  onVisible: (index: number) => void;
  onRetry: (index: number) => void;
  onMeasured: (index: number, height: number) => void;
  processedUrl?: string;
  error?: string;
  retries?: number;
  isQueued: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const containerClass = props.error
    ? "relative w-full overflow-hidden rounded-md border border-zinc-200 bg-white"
    : "relative w-full overflow-hidden bg-white";
  const containerStyle = { height: `${props.height}px` };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) props.onVisible(props.index);
        }
      },
      { root: null, rootMargin: "1200px 0px", threshold: 0.01 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [props.index, props.onVisible]);

  if (props.error) {
    const retryCount = props.retries ?? 0;
    const retryNote = `重试次数：${retryCount}`;
    return (
      <div ref={ref} className={containerClass} style={containerStyle}>
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-sm text-red-600">
          <div>图片加载失败：{props.error}</div>
          <div className="text-xs text-red-500">{retryNote}</div>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-xs text-red-600 hover:bg-red-50"
            onClick={() => props.onRetry(props.index)}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </button>
        </div>
      </div>
    );
  }

  if (!props.processedUrl) {
    return (
      <div
        ref={ref}
        className={containerClass}
        style={containerStyle}
      >
        <div className="flex h-full w-full items-center justify-between p-3 text-sm text-zinc-600">
          <div>图片处理中…</div>
          <div>{props.isQueued ? "队列中" : "等待进入首屏/可视区"}</div>
        </div>
      </div>
    );
  }

  return (
    // `pointer-events-none` on the image: Android pops its own "save image /
    // search image" sheet on a long press, and `draggable` only covers the
    // desktop drag (`-webkit-touch-callout` is ignored there). Taps still reach
    // the container that owns the menu toggle.
    <div ref={ref} className={containerClass} style={containerStyle}>
      <img
        src={props.processedUrl}
        loading="lazy"
        decoding="async"
        className="pointer-events-none h-full w-full object-contain"
        alt={props.alt}
        draggable={false}
        onDragStart={(e) => e.preventDefault()}
        onLoad={(e) => {
          const img = e.currentTarget;
          if (img.naturalWidth && img.naturalHeight) {
            const ratio = img.naturalHeight / img.naturalWidth;
            const width = ref.current?.clientWidth ?? img.clientWidth;
            const next = Math.max(1, Math.round(width * ratio));
            if (next !== props.height) props.onMeasured(props.index, next);
          }
        }}
      />
    </div>
  );
}

function useReadSettingsState(aid: string) {
  const wheelMultiplierRef = useRef<number>(getReadWheelMultiplier());
  const maxConcurrencyRef = useRef<number>(getReadMaxConcurrency());
  const [wheelMultiplier, setWheelMultiplier] = useState(() => getReadWheelMultiplier());
  const [globalScale, setGlobalScale] = useState(() => getReadImageScale());
  const [localScale, setLocalScale] = useState<number | null>(() => loadLocalImageScale(aid));
  const [continuousReading, setContinuousReadingState] = useState(() => getContinuousReading());

  const effectiveScale = useMemo(
    () => localScale ?? globalScale ?? DEFAULT_READ_IMG_SCALE,
    [globalScale, localScale],
  );

  const handleLocalScaleChange = useCallback(
    (v: number) => {
      setLocalScale(v);
      saveLocalImageScale(aid, v);
    },
    [aid],
  );

  const handleLocalScaleReset = useCallback(() => {
    setLocalScale(DEFAULT_READ_IMG_SCALE);
    saveLocalImageScale(aid, DEFAULT_READ_IMG_SCALE);
  }, [aid]);

  const handleLocalScaleFollow = useCallback(() => {
    setLocalScale(null);
    saveLocalImageScale(aid, null);
  }, [aid]);

  const handleWheelMultiplierChange = useCallback((v: number) => {
    setWheelMultiplier(v);
    setReadWheelMultiplier(v);
  }, []);

  const handleContinuousReadingChange = useCallback((enabled: boolean) => {
    setContinuousReadingState(enabled);
    setContinuousReading(enabled);
  }, []);

  useEffect(() => {
    wheelMultiplierRef.current = getReadWheelMultiplier();
    maxConcurrencyRef.current = getReadMaxConcurrency();
    return subscribeSettings(() => {
      wheelMultiplierRef.current = getReadWheelMultiplier();
      maxConcurrencyRef.current = getReadMaxConcurrency();
      setGlobalScale(getReadImageScale());
      setWheelMultiplier(getReadWheelMultiplier());
      setContinuousReadingState(getContinuousReading());
    });
  }, []);

  return {
    wheelMultiplierRef,
    maxConcurrencyRef,
    wheelMultiplier,
    localScale,
    setLocalScale,
    effectiveScale,
    handleLocalScaleChange,
    handleLocalScaleReset,
    handleLocalScaleFollow,
    handleWheelMultiplierChange,
    continuousReading,
    handleContinuousReadingChange,
  };
}

function useInflightTracker() {
  const [inflightPages, setInflightPages] = useState<number[]>([]);
  const [inflightCount, setInflightCount] = useState(0);

  const handleInflightChange = useCallback((pages: number[], count: number) => {
    setInflightCount((prev) => (prev === count ? prev : count));
    setInflightPages((prev) => {
      if (prev.length === pages.length && prev.every((v, i) => v === pages[i])) return prev;
      return pages;
    });
  }, []);

  const inflightSet = useMemo(() => {
    return new Set(inflightPages.map((p) => p - 1));
  }, [inflightPages]);

  const resetInflight = useCallback(() => {
    setInflightCount(0);
    setInflightPages([]);
  }, []);

  return { inflightPages, inflightCount, inflightSet, handleInflightChange, resetInflight };
}

function useLoadInfoStats(
  processed: ProcessedMap,
  inflightCount: number,
  segmentNums: number[] | null,
) {
  const processedStats = useMemo(() => {
    let done = 0;
    let errors = 0;
    for (const v of Object.values(processed)) {
      if (v.url) done += 1;
      if (v.error) errors += 1;
    }
    return { done, errors };
  }, [processed]);

  const loadInfoStats = useMemo<LoadInfoStats | null>(() => {
    if (!segmentNums) return null;
    return { done: processedStats.done, inFlight: inflightCount, errors: processedStats.errors };
  }, [inflightCount, processedStats, segmentNums]);

  return { loadInfoStats, errorCount: processedStats.errors };
}

function useChapterLoad(params: {
  aid: string;
  chapterId: string;
  adapter: ReadingAdapter;
  showToast: (payload: { ok: boolean; text: string }) => void;
}) {
  const [raw, setRaw] = useState<unknown>(null);
  const [images, setImages] = useState<ReadImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [scrambleId, setScrambleId] = useState<number | null>(null);
  const [scrambleError, setScrambleError] = useState<string>("");
  const [segmentNums, setSegmentNums] = useState<number[] | null>(null);
  const chapterLoadToken = useRef(0);

  // Everything source-specific — which images exist, their order, how each one
  // becomes renderable, and the offline replay — lives behind the adapter.
  const loadChapter = useCallback(async () => {
    const token = ++chapterLoadToken.current;
    setLoading(true);
    try {
      const result = await params.adapter.loadSegment({
        aid: params.aid,
        chapterId: params.chapterId,
      });
      if (token !== chapterLoadToken.current) return;
      setRevision(token);
      setScrambleError("");
      setRaw(result.raw);
      setImages(result.images);
      setScrambleId(result.scrambleId);
      setSegmentNums(result.segmentNums);
    } catch (e) {
      if (token !== chapterLoadToken.current) return;
      const msg = e instanceof Error ? e.message : String(e);
      params.showToast({ ok: false, text: `章节加载失败：${msg}` });
      setRaw(null);
      setImages([]);
      setScrambleId(null);
      setSegmentNums(null);
    } finally {
      if (token === chapterLoadToken.current) setLoading(false);
    }
  }, [params.adapter, params.aid, params.chapterId, params.showToast]);

  useEffect(() => {
    setRaw(null);
    setImages([]);
    setScrambleId(null);
    setScrambleError("");
    setSegmentNums(null);
  }, [params.chapterId]);

  useEffect(() => {
    void loadChapter();
  }, [loadChapter]);

  useEffect(() => {
    if (!images.length || scrambleId == null) return;
    if (segmentNums?.length === images.length) return;
    let cancelled = false;
    const run = async () => {
      try {
        const nums = await params.adapter.computeSegmentNums({
          aid: params.aid,
          chapterId: params.chapterId,
          scrambleId,
          images,
          raw,
        });
        if (cancelled) return;
        setSegmentNums(nums?.length === images.length ? nums : images.map(() => 1));
      } catch (e) {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : String(e);
        setScrambleError(msg);
        // The scheduler needs a full-length array before it starts, and seed 1
        // is a no-op for the backend, so a failed lookup still lets pages load.
        setSegmentNums(images.map(() => 1));
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [images, params.adapter, params.aid, params.chapterId, raw, scrambleId, segmentNums]);

  return { revision, chapter: raw, images, loading, scrambleId, scrambleError, segmentNums, loadChapter };
}

function useReadingWindow(params: {
  aid: string;
  readTitle?: string;
  coverUrl?: string;
  startPage?: number;
  imagesLength: number;
  effectiveScale: number;
  defaultItemHeight: number;
  itemGap: number;
  overscan: number;
  chapterMeta: ChapterMeta;
  pageIndexRef: Ref<number | null>;
  resetKey: string;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [windowRange, setWindowRange] = useState<{ start: number; end: number }>(() => ({
    start: 0,
    end: 0,
  }));
  const [currentPage, setCurrentPage] = useState(1);
  const [isViewportActive, setIsViewportActive] = useState(false);
  const [itemBaseHeights, setItemBaseHeights] = useState<Record<number, number>>({});
  const savePageTimerRef = useRef<number | null>(null);
  /**
   * The progress write that is still waiting out the debounce window. Android
   * freezes timers once the WebView is backgrounded — and a kill runs no
   * cleanup at all — so the pending write is kept as a closure (`visibilitychange`,
   * `pagehide` and unmount flush it) instead of being dropped by `clearTimeout`.
   */
  const pendingPageWriteRef = useRef<(() => void) | null>(null);
  const initialScrollDoneRef = useRef(false);
  const viewportActiveRef = useRef(false);

  const heightPrefix = useMemo(() => {
    const prefix = new Array(params.imagesLength + 1);
    prefix[0] = 0;
    // Height of a page whose real height is not measured yet. Reusing the last
    // measured page beats the caller's flat guess, which is calibrated for a
    // ~700px-wide desktop column: on a phone that overshoots by ~2x, so every
    // placeholder that got its real height collapsed at once while scrolling.
    const measured = Object.values(itemBaseHeights);
    const fallback = measured.length > 0 ? measured[measured.length - 1] : params.defaultItemHeight;
    for (let i = 0; i < params.imagesLength; i += 1) {
      const base = itemBaseHeights[i] ?? fallback;
      const scaled = Math.max(1, Math.round(base * params.effectiveScale));
      prefix[i + 1] = prefix[i] + scaled + params.itemGap;
    }
    return prefix;
  }, [itemBaseHeights, params.defaultItemHeight, params.effectiveScale, params.imagesLength, params.itemGap]);

  const totalHeight = heightPrefix[params.imagesLength] ?? 0;

  useEffect(() => {
    setItemBaseHeights({});
    setWindowRange({ start: 0, end: 0 });
    setCurrentPage(1);
    setIsViewportActive(false);
    viewportActiveRef.current = false;
    initialScrollDoneRef.current = false;
  }, [params.resetKey]);

  useEffect(() => {
    let raf = 0;
    const recompute = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const total = params.imagesLength;
        if (!total) {
          setWindowRange({ start: 0, end: 0 });
          return;
        }
        const el = listRef.current;
        if (!el) {
          setWindowRange({ start: 0, end: Math.min(total, params.overscan * 2) });
          return;
        }
        const rect = el.getBoundingClientRect();
        const listTop = rect.top + window.scrollY;
        const y = window.scrollY;
        const viewportH = window.innerHeight;
        const visibleTop = Math.max(0, y - listTop);
        const visibleBottom = visibleTop + viewportH;
        const listBottom = listTop + totalHeight;
        const viewportCenter = y + viewportH / 2;
        const active = viewportCenter >= listTop && viewportCenter < listBottom;
        const becameActive = active && !viewportActiveRef.current;
        viewportActiveRef.current = active;
        setIsViewportActive((prev) => (prev === active ? prev : active));

        const findIndex = (offset: number) => {
          let lo = 0;
          let hi = total;
          while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (heightPrefix[mid + 1] <= offset) {
              lo = mid + 1;
            } else {
              hi = mid;
            }
          }
          return Math.min(total - 1, Math.max(0, lo));
        };

        const startIdx = findIndex(visibleTop);
        const endIdx = findIndex(visibleBottom);
        let start = Math.max(0, startIdx - params.overscan);
        let end = Math.min(total, endIdx + params.overscan + 1);
        if (end <= start) end = Math.min(total, start + 1);
        setWindowRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));

        const nextPage = startIdx + 1;
        if (active && (becameActive || nextPage !== params.pageIndexRef.current)) {
          params.pageIndexRef.current = nextPage;
          setCurrentPage(nextPage);
          if (savePageTimerRef.current) window.clearTimeout(savePageTimerRef.current);
          const entry: ReadProgress = {
            aid: params.aid,
            source: "jm",
            updatedAt: Date.now(),
            title: params.readTitle,
            coverUrl: params.coverUrl || undefined,
            chapterId: params.chapterMeta.chapterId,
            chapterSort: params.chapterMeta.chapterSort,
            chapterName: params.chapterMeta.chapterName,
            pageIndex: nextPage,
          };
          pendingPageWriteRef.current = () => {
            try {
              upsertReadProgress(entry);
              void (async () => {
                try {
                  const { invoke } = await import("@tauri-apps/api/core");
                  await invoke("api_read_progress_upsert", { entry });
                } catch {
                  // ignore
                }
              })();
            } catch {
              // ignore
            }
          };
          savePageTimerRef.current = window.setTimeout(() => {
            savePageTimerRef.current = null;
            const write = pendingPageWriteRef.current;
            pendingPageWriteRef.current = null;
            write?.();
          }, 400);
        }
      });
    };

    recompute();
    window.addEventListener("scroll", recompute, { passive: true });
    window.addEventListener("resize", recompute);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", recompute);
      window.removeEventListener("resize", recompute);
    };
  }, [
    heightPrefix,
    params.aid,
    params.chapterMeta.chapterId,
    params.chapterMeta.chapterName,
    params.chapterMeta.chapterSort,
    params.coverUrl,
    params.imagesLength,
    params.overscan,
    params.pageIndexRef,
    params.readTitle,
    totalHeight,
  ]);

  useEffect(() => {
    if (!params.startPage || params.startPage <= 1) return;
    if (initialScrollDoneRef.current) return;
    if (params.imagesLength === 0) return;
    const targetIndex = Math.min(params.imagesLength - 1, Math.max(0, params.startPage - 1));
    const offset = heightPrefix[targetIndex] ?? 0;
    const listTop = (listRef.current?.getBoundingClientRect().top ?? 0) + window.scrollY;
    initialScrollDoneRef.current = true;
    window.scrollTo({ top: listTop + offset, behavior: "instant" as ScrollBehavior });
  }, [heightPrefix, params.imagesLength, params.startPage]);

  useEffect(() => {
    const flush = () => {
      if (savePageTimerRef.current) {
        window.clearTimeout(savePageTimerRef.current);
        savePageTimerRef.current = null;
      }
      const write = pendingPageWriteRef.current;
      pendingPageWriteRef.current = null;
      write?.();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      // Walking away is as final as a kill: write whatever is still pending.
      flush();
    };
  }, []);

  return {
    listRef,
    windowRange,
    currentPage,
    itemBaseHeights,
    setItemBaseHeights,
    heightPrefix,
    totalHeight,
    isViewportActive,
  };
}

type ReadingSegmentActivity = {
  chapterId: string;
  chapterTitle: string;
  page: number;
  total: number;
};

type SegmentRenderMode = "vertical" | "paged" | "horizontal";

const ReadingChapterSegment = memo(function ReadingChapterSegment(props: {
  seekRef?: Ref<((page: number) => void) | null>;
  /** 分页模式：翻上一页 / 下一页（越界时交给上层进入相邻章节） */
  turnRef?: Ref<((dir: 1 | -1) => void) | null>;
  /** 横向连续模式：自动滚动用 */
  scrollApiRef?: Ref<{ scrollBy: (dx: number) => void } | null>;
  session: Session;
  aid: string;
  adapter: ReadingAdapter;
  chapterItem: ChapterNavItem;
  startPage?: number;
  readTitle: string;
  coverUrl: string;
  effectiveScale: number;
  active: boolean;
  showBoundary: boolean;
  maxConcurrencyRef: Ref<number>;
  showToast: (payload: { ok: boolean; text: string }) => void;
  onActivity: (activity: ReadingSegmentActivity) => void;
  onRegisterReload: (chapterId: string, reload: (() => Promise<void>) | null) => void;
  onRegisterReadKey: (chapterId: string, readKey: string | null) => void;
  sectionRef: (chapterId: string, node: HTMLElement | null) => void;
  renderMode: SegmentRenderMode;
  /** 只预加载图片、不渲染（分页模式下提前准备好的下一话） */
  preloadOnly?: boolean;
  /** 刚切换过阅读模式：回到切换前的那一页 */
  resumePage?: number;
  pageGap: number;
  preloadCount: number;
  pageAnimation: PageAnimation;
  rtl: boolean;
  pagedFit: PagedFit;
  onReachEnd?: (dir: 1 | -1) => void;
  hasPrevChapter?: boolean;
  hasNextChapter?: boolean;
}) {
  const chapterId = toNavigationId(props.chapterItem.id);
  const chapterTitle = formatChapterTitle(props.chapterItem);
  const pageIndexRef = useRef<number | null>(null);
  const [processed, setProcessed] = useState<ProcessedMap>({});
  const processedRef = useRef(processed);
  const objectUrlsByIndex = useRef<Map<number, string>>(new Map());
  const readKeyRef = useRef(makeReadKey(props.aid, chapterId));
  const genRef = useRef(0);
  const leavingRef = useRef(false);
  const segmentConcurrencyRef = useRef(1);
  const { inflightPages, inflightCount, inflightSet, handleInflightChange, resetInflight } =
    useInflightTracker();
  const [pumpToken, setPumpToken] = useState(0);
  const [visibleWindow, setVisibleWindow] = useState({ start: 0, end: 0 });
  const [currentPage, setCurrentPage] = useState(1);
  const [pagedPage, setPagedPage] = useState(1);
  const [stripPage, setStripPage] = useState(1);
  const pagedStartAppliedRef = useRef(false);
  const isPaged = props.renderMode === "paged";
  const isHorizontal = props.renderMode === "horizontal";
  const isVertical = props.renderMode === "vertical";

  segmentConcurrencyRef.current = props.active
    ? Math.max(1, props.maxConcurrencyRef.current)
    : 1;

  const chapterMeta = useMemo<ChapterMeta>(
    () => ({
      chapterId,
      chapterSort: props.chapterItem.sort != null ? String(props.chapterItem.sort) : undefined,
      chapterName: props.chapterItem.name ?? chapterTitle,
    }),
    [chapterId, chapterTitle, props.chapterItem.name, props.chapterItem.sort],
  );
  const { revision, chapter, images, loading, scrambleId, scrambleError, segmentNums, loadChapter } =
    useChapterLoad({
      aid: props.aid,
      chapterId,
      adapter: props.adapter,
      showToast: props.showToast,
    });
  const { loadInfoStats, errorCount } = useLoadInfoStats(processed, inflightCount, segmentNums);
  const recordProgress = useProgressWriter({
    aid: props.aid,
    readTitle: props.readTitle,
    coverUrl: props.coverUrl,
    chapterMeta,
  });

  useEffect(() => {
    if (props.active) setPumpToken((value) => value + 1);
  }, [props.active]);

  useEffect(() => {
    processedRef.current = processed;
  }, [processed]);

  useEffect(() => {
    props.onRegisterReload(chapterId, loadChapter);
    return () => props.onRegisterReload(chapterId, null);
  }, [chapterId, loadChapter, props.onRegisterReload]);

  useLayoutEffect(() => {
    processedRef.current = {};
    setProcessed(processedRef.current);
    const readKey = makeReadKey(props.aid, chapterId);
    readKeyRef.current = readKey;
    props.onRegisterReadKey(chapterId, readKey);
    leavingRef.current = false;
    return () => {
      props.onRegisterReadKey(chapterId, null);
      leavingRef.current = true;
      genRef.current += 1;
      resetInflight();
      for (const url of objectUrlsByIndex.current.values()) {
        if (url.startsWith("blob:")) URL.revokeObjectURL(url);
      }
      objectUrlsByIndex.current.clear();
      void invoke("api_read_cancel", { readKey }).catch(() => {
        // ignore segment cancellation failures
      });
    };
  }, [chapterId, props.aid, props.onRegisterReadKey, resetInflight, revision]);

  const handleWindowChange = useCallback((start: number, end: number) => {
    setVisibleWindow((prev) =>
      prev.start === start && prev.end === end ? prev : { start, end },
    );
  }, []);

  const onRetry = useCallback((index: number) => {
    setProcessed((prev) => {
      const current = prev[index] ?? {};
      return {
        ...prev,
        [index]: { ...current, error: undefined, retries: (current.retries ?? 0) + 1 },
      };
    });
    setPumpToken((value) => value + 1);
  }, []);

  const handleRetryAllErrors = useCallback(() => {
    if (errorCount === 0) return;
    setProcessed((prev) => {
      let changed = false;
      const next: ProcessedMap = { ...prev };
      for (const [key, value] of Object.entries(prev)) {
        if (!value?.error) continue;
        next[Number(key)] = {
          ...value,
          error: undefined,
          retries: (value.retries ?? 0) + 1,
        };
        changed = true;
      }
      return changed ? next : prev;
    });
    setPumpToken((value) => value + 1);
  }, [errorCount]);

  const handleActivePage = useCallback(
    (page: number, total: number) => {
      props.onActivity({ chapterId, chapterTitle, page, total });
    },
    [chapterId, chapterTitle, props.onActivity],
  );

  const clampPage = useCallback(
    (page: number) => Math.min(Math.max(1, Math.round(page)), Math.max(1, images.length)),
    [images.length],
  );

  const effectiveStart = props.resumePage ?? props.startPage ?? 1;

  // 分页：起始页只应用一次 —— 章节数据到位后才知道总页数。
  useEffect(() => {
    if (!isPaged || !images.length || pagedStartAppliedRef.current) return;
    pagedStartAppliedRef.current = true;
    setPagedPage(clampPage(effectiveStart));
  }, [clampPage, effectiveStart, images.length, isPaged]);

  const turnPaged = useCallback(
    (dir: 1 | -1) => {
      if (!images.length) return;
      const next = pagedPage + dir;
      if (next < 1 || next > images.length) {
        props.onReachEnd?.(dir);
        return;
      }
      setPagedPage(next);
    },
    [images.length, pagedPage, props.onReachEnd],
  );

  useEffect(() => {
    const ref = props.turnRef;
    if (!ref || !isPaged || !props.active) return undefined;
    ref.current = turnPaged;
    return () => {
      ref.current = null;
    };
  }, [isPaged, props.active, props.turnRef, turnPaged]);

  useEffect(() => {
    const ref = props.seekRef;
    if (!ref || !isPaged) return undefined;
    ref.current = (page: number) => setPagedPage(clampPage(page));
    return () => {
      ref.current = null;
    };
  }, [clampPage, isPaged, props.seekRef]);

  // 分页：页码驱动调度窗口、进度与「当前章节」上报。
  useEffect(() => {
    if (!isPaged || !images.length) return;
    setCurrentPage(pagedPage);
    handleWindowChange(pagedPage - 1, Math.min(images.length, pagedPage + props.preloadCount));
    if (!props.active) return;
    recordProgress(pagedPage);
    handleActivePage(pagedPage, images.length);
  }, [
    handleActivePage,
    handleWindowChange,
    images.length,
    isPaged,
    pagedPage,
    props.active,
    props.preloadCount,
    recordProgress,
  ]);

  // 横向连续：滚动位置决定页码。
  useEffect(() => {
    if (!isHorizontal || !images.length || !props.active) return;
    recordProgress(stripPage);
    handleActivePage(stripPage, images.length);
  }, [handleActivePage, images.length, isHorizontal, props.active, recordProgress, stripPage]);

  const schedulerPage = isPaged ? pagedPage : isHorizontal ? stripPage : currentPage;
  const schedulerWindow = props.preloadOnly
    ? { start: 0, end: Math.min(images.length, props.preloadCount) }
    : visibleWindow;

  return (
    <section
      ref={(node) => props.sectionRef(chapterId, node)}
      data-reading-chapter={chapterId}
      data-reading-active={props.active ? "true" : "false"}
      className={
        props.preloadOnly
          ? "hidden"
          : isVertical
            ? "relative scroll-mt-4"
            : "relative h-full w-full"
      }
    >
      {props.showBoundary && isVertical ? (
        <div className="pointer-events-none sticky top-[calc(var(--safe-area-top,0px)+0.5rem)] z-20 mb-2 flex justify-center">
          <div className="rounded-pill bg-black/60 px-3 py-1 text-[11px] text-white shadow backdrop-blur">
            {chapterTitle}
          </div>
        </div>
      ) : null}

      <ReadingScheduler
        key={revision}
        aid={props.aid}
        chapterId={chapterId}
        adapter={props.adapter}
        startPage={isVertical ? effectiveStart : undefined}
        currentPage={schedulerPage}
        visibleStart={schedulerWindow.start}
        visibleEnd={schedulerWindow.end}
        images={images}
        segmentNums={segmentNums}
        processedRef={processedRef}
        setProcessed={setProcessed}
        objectUrlsByIndex={objectUrlsByIndex}
        readKeyRef={readKeyRef}
        genRef={genRef}
        leavingRef={leavingRef}
        maxConcurrencyRef={segmentConcurrencyRef}
        requestToken={pumpToken}
        onInflightChange={handleInflightChange}
      />

      {!props.preloadOnly && loading ? (
        <div className={`${images.length ? "" : "grid min-h-screen place-items-center"} rounded-lg bg-white p-3 text-sm text-zinc-600`}>
          <Loading />
        </div>
      ) : null}

      {!props.preloadOnly && !loading && images.length === 0 ? (
        <div className="flex min-h-screen flex-col items-center justify-center gap-3 text-sm text-zinc-600">
          {chapter ? "本话暂无图片" : "章节加载失败"}
          <button type="button" onClick={() => void loadChapter()} className="flex items-center gap-2 rounded-full bg-[#a74728] px-5 py-3 text-white">
            <RefreshCw size={16} />重新加载本话
          </button>
        </div>
      ) : null}

      {!props.preloadOnly && props.active && !loading && chapter && images.length ? (
        <ReadingLoadInfo
          imagesLength={images.length}
          imgBase={getImgBase()}
          scrambleId={scrambleId}
          scrambleError={scrambleError}
          segmentReady={Boolean(segmentNums)}
          stats={loadInfoStats}
          inflightPages={inflightPages}
          errorCount={errorCount}
          onRetryAllErrors={handleRetryAllErrors}
        />
      ) : null}

      {isVertical ? (
        <ReadingImageList
          seekRef={props.seekRef}
          aid={props.aid}
          chapterId={chapterId}
          readTitle={props.readTitle}
          coverUrl={props.coverUrl}
          startPage={effectiveStart}
          images={images}
          segmentNums={segmentNums}
          chapterMeta={chapterMeta}
          effectiveScale={props.effectiveScale}
          defaultItemHeight={estimatePageHeight()}
          itemGap={props.pageGap}
          overscan={props.preloadCount}
          processed={processed}
          inflightSet={inflightSet}
          pageIndexRef={pageIndexRef}
          onRetry={onRetry}
          onPageChange={setCurrentPage}
          onWindowChange={handleWindowChange}
          onActivePage={handleActivePage}
        />
      ) : null}

      {!props.preloadOnly && isPaged && !loading && images.length ? (
        <PagedReader
          images={images}
          processed={processed}
          page={pagedPage}
          total={images.length}
          animation={props.pageAnimation}
          rtl={props.rtl}
          fit={props.pagedFit}
          onSwipe={turnPaged}
          onRetry={onRetry}
        />
      ) : null}

      {!props.preloadOnly && isHorizontal && !loading && images.length ? (
        <HorizontalReader
          images={images}
          processed={processed}
          total={images.length}
          startPage={props.startPage}
          fit={props.pagedFit}
          pageGap={props.pageGap}
          preloadCount={props.preloadCount}
          onPageChange={setStripPage}
          onWindowChange={handleWindowChange}
          onRetry={onRetry}
          onReachEnd={props.onReachEnd}
          hasPrevChapter={props.hasPrevChapter}
          hasNextChapter={props.hasNextChapter}
          scrollApiRef={props.scrollApiRef}
          seekRef={props.seekRef}
        />
      ) : null}
    </section>
  );
});

export default function ReadingPage(props: {
  session: Session;
  aid: string;
  chapterId: string;
  chapterTitle: string;
  chapters: ChapterNavItem[];
  startPage?: number;
  backLabel?: string;
  /** Pre-built adapter; when omitted the JM one is created. */
  adapter?: ReadingAdapter;
  onBack: () => void;
  onGoHome: () => void;
  onOpenChapter: (chapterId: string, chapterTitle: string) => void;
}) {
  const prefs = useReaderPrefs();
  const updatePrefs = useUpdateReaderPrefs();
  const mode = prefs.mode;
  const isPaged = isPagedMode(mode);
  const isHorizontal = isHorizontalMode(mode);
  const isVertical = !isPaged && !isHorizontal;
  const rtl = isRtlMode(mode);
  const renderMode: SegmentRenderMode = isPaged ? "paged" : isHorizontal ? "horizontal" : "vertical";
  const {
    wheelMultiplierRef,
    maxConcurrencyRef,
    localScale,
    setLocalScale,
    effectiveScale,
    handleLocalScaleChange,
    handleLocalScaleReset,
    handleLocalScaleFollow,
    continuousReading,
  } = useReadSettingsState(props.aid);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const seekRef = useRef<((page: number) => void) | null>(null);
  const turnRef = useRef<((dir: 1 | -1) => void) | null>(null);
  const horizontalScrollRef = useRef<{ scrollBy: (dx: number) => void } | null>(null);
  const menuApiRef = useRef<ReadingMenuApi | null>(null);
  const lastWheelTurnRef = useRef(0);
  const leavingRef = useRef(false);
  const sectionRefs = useRef(new Map<string, HTMLElement>());
  const reloadRefs = useRef(new Map<string, () => Promise<void>>());
  const readKeysRef = useRef(new Map<string, string>());
  const pendingAnchorRef = useRef<{ chapterId: string; top: number } | null>(null);
  const pendingScrollChapterRef = useRef<string | null>(null);
  const [headerVisible, setHeaderVisible] = useState(false);
  const [autoTurning, setAutoTurning] = useState(false);
  /** 切换阅读模式时记住「当前章节 + 当前页」，新模式就位后回到同一页。 */
  const [resume, setResume] = useState<{ chapterId: string; page: number } | null>(null);
  const [volumeKeys, setVolumeKeys] = useState(() => getReadVolumeKeys());
  const [awake, setAwake] = useState(getReadAwake);
  const [immersive, setImmersiveState] = useState(() => getReadImmersive());
  const [albumMeta, setAlbumMeta] = useState<{ title: string; author: string } | null>(null);
  const { showToast } = useToast();

  // One adapter drives every segment in this reader, so nothing else about the
  // scrolling or preloading machinery depends on it.
  const adapter = useMemo(
    () => props.adapter ?? createReadingAdapter({ cookies: props.session.cookies }),
    [props.adapter, props.session.cookies],
  );

  const sortedChapters = useMemo(() => {
    const seen = new Set<string>();
    const list = (Array.isArray(props.chapters) ? props.chapters : [])
      .filter((chapter) => {
        const id = toNavigationId(chapter.id);
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .sort((a, b) => Number(a.sort ?? 0) - Number(b.sort ?? 0));
    if (!seen.has(props.chapterId)) {
      list.push({ id: props.chapterId, sort: list.length + 1, name: props.chapterTitle });
    }
    return list;
  }, [props.chapterId, props.chapterTitle, props.chapters]);

  const chapterSignature = useMemo(
    () => sortedChapters.map((chapter) => toNavigationId(chapter.id)).join("\u0000"),
    [sortedChapters],
  );
  const routeChapterIndex = useMemo(
    () =>
      Math.max(
        0,
        sortedChapters.findIndex((chapter) => toNavigationId(chapter.id) === props.chapterId),
      ),
    [props.chapterId, sortedChapters],
  );
  const initialSegmentIndices = useMemo(() => {
    const last = sortedChapters.length - 1;
    if (isHorizontal) return [routeChapterIndex];
    if (!continuousReading && !isPaged) return [routeChapterIndex];
    return routeChapterIndex < last ? [routeChapterIndex, routeChapterIndex + 1] : [routeChapterIndex];
  }, [continuousReading, isHorizontal, isPaged, routeChapterIndex, sortedChapters.length]);
  const [segmentIndices, setSegmentIndices] = useState<number[]>(initialSegmentIndices);
  const segmentIndicesRef = useRef(segmentIndices);
  const [activeActivity, setActiveActivity] = useState<ReadingSegmentActivity>({
    chapterId: props.chapterId,
    chapterTitle: props.chapterTitle,
    page: 1,
    total: 0,
  });

  const chapterWindow = useCallback(
    (centerIndex: number) => {
      const start = Math.max(0, centerIndex - 1);
      const end = Math.min(sortedChapters.length - 1, centerIndex + 1);
      const next: number[] = [];
      for (let index = start; index <= end; index += 1) next.push(index);
      return next;
    },
    [sortedChapters.length],
  );

  /** 当前模式下，一章周围需要挂载哪些章节。 */
  const segmentsAround = useCallback(
    (index: number) => {
      const last = sortedChapters.length - 1;
      if (isPaged) return index < last ? [index, index + 1] : [index];
      if (isHorizontal) return [index];
      return continuousReading ? chapterWindow(index) : [index];
    },
    [chapterWindow, continuousReading, isHorizontal, isPaged, sortedChapters.length],
  );

  /** 进入一章时先挂载哪些章节（纵向连续模式保持原来的「本章 + 下一章」）。 */
  const segmentsAtRoute = useCallback(
    (index: number) => {
      const last = sortedChapters.length - 1;
      if (isHorizontal) return [index];
      if (isPaged) return index < last ? [index, index + 1] : [index];
      if (!continuousReading) return [index];
      return index < last ? [index, index + 1] : [index];
    },
    [continuousReading, isHorizontal, isPaged, sortedChapters.length],
  );

  const commitSegmentIndices = useCallback((next: number[], anchorChapterId?: string) => {
    const prev = segmentIndicesRef.current;
    if (prev.length === next.length && prev.every((value, index) => value === next[index])) return;
    if (anchorChapterId) {
      const node = sectionRefs.current.get(anchorChapterId);
      if (node) {
        pendingAnchorRef.current = {
          chapterId: anchorChapterId,
          top: node.getBoundingClientRect().top,
        };
      }
    }
    segmentIndicesRef.current = next;
    setSegmentIndices(next);
  }, []);

  useLayoutEffect(() => {
    const scrollChapter = pendingScrollChapterRef.current;
    if (scrollChapter) {
      const node = sectionRefs.current.get(scrollChapter);
      if (node) {
        pendingScrollChapterRef.current = null;
        pendingAnchorRef.current = null;
        node.scrollIntoView({ behavior: "instant", block: "start" });
      }
      return;
    }

    const anchor = pendingAnchorRef.current;
    if (!anchor) return;
    pendingAnchorRef.current = null;
    const node = sectionRefs.current.get(anchor.chapterId);
    if (!node) return;
    const delta = node.getBoundingClientRect().top - anchor.top;
    if (Math.abs(delta) >= 1) window.scrollBy({ top: delta, left: 0, behavior: "auto" });
  }, [segmentIndices]);

  const routeKey = props.aid + "\u0000" + props.chapterId + "\u0000" + chapterSignature;
  const previousRouteKeyRef = useRef(routeKey);
  useEffect(() => {
    if (previousRouteKeyRef.current === routeKey) return;
    previousRouteKeyRef.current = routeKey;
    leavingRef.current = false;
    const next = segmentsAtRoute(routeChapterIndex);
    pendingAnchorRef.current = null;
    pendingScrollChapterRef.current = null;
    setResume(null);
    segmentIndicesRef.current = next;
    setSegmentIndices(next);
    setActiveActivity({
      chapterId: props.chapterId,
      chapterTitle: props.chapterTitle,
      page: 1,
      total: 0,
    });
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [
    props.chapterId,
    props.chapterTitle,
    routeChapterIndex,
    routeKey,
    segmentsAtRoute,
  ]);

  const previousContinuousReadingRef = useRef(continuousReading);
  useEffect(() => {
    if (previousContinuousReadingRef.current === continuousReading) return;
    previousContinuousReadingRef.current = continuousReading;
    if (!isVertical) return;
    const activeIndex = sortedChapters.findIndex(
      (chapter) => toNavigationId(chapter.id) === activeActivity.chapterId,
    );
    if (activeIndex < 0) return;
    commitSegmentIndices(
      continuousReading ? chapterWindow(activeIndex) : [activeIndex],
      activeActivity.chapterId,
    );
  }, [
    activeActivity.chapterId,
    chapterWindow,
    commitSegmentIndices,
    continuousReading,
    isVertical,
    sortedChapters,
  ]);

  // 切换阅读模式：留在当前章节，页面数据到位后跳到原来那一页。
  const previousModeRef = useRef(mode);
  useEffect(() => {
    if (previousModeRef.current === mode) return;
    previousModeRef.current = mode;
    setAutoTurning(false);
    const activeIndex = sortedChapters.findIndex(
      (chapter) => toNavigationId(chapter.id) === activeActivity.chapterId,
    );
    const index = activeIndex >= 0 ? activeIndex : routeChapterIndex;
    const chapterId = toNavigationId(sortedChapters[index]?.id);
    pendingAnchorRef.current = null;
    pendingScrollChapterRef.current = null;
    setResume({ chapterId, page: activeActivity.page });
    // 子组件的 effect 先于父组件执行：此时新模式的 seek 已经就位。
    seekRef.current?.(activeActivity.page);
    const next = segmentsAround(index);
    segmentIndicesRef.current = next;
    setSegmentIndices(next);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [
    activeActivity.chapterId,
    activeActivity.page,
    mode,
    routeChapterIndex,
    segmentsAround,
    sortedChapters,
  ]);

  useEffect(() => {
    setLocalScale(loadLocalImageScale(props.aid));
  }, [props.aid, setLocalScale]);

  const handleSectionRef = useCallback((chapterId: string, node: HTMLElement | null) => {
    if (node) sectionRefs.current.set(chapterId, node);
    else sectionRefs.current.delete(chapterId);
  }, []);

  const handleRegisterReload = useCallback(
    (chapterId: string, reload: (() => Promise<void>) | null) => {
      if (reload) reloadRefs.current.set(chapterId, reload);
      else reloadRefs.current.delete(chapterId);
    },
    [],
  );

  const handleRegisterReadKey = useCallback((chapterId: string, readKey: string | null) => {
    if (readKey) readKeysRef.current.set(chapterId, readKey);
    else readKeysRef.current.delete(chapterId);
  }, []);

  const cancelRegisteredReads = useCallback(() => {
    const readKeys = [...readKeysRef.current.values()];
    readKeysRef.current.clear();
    for (const readKey of readKeys) {
      void invoke("api_read_cancel", { readKey }).catch(() => {
        // ignore segment cancellation failures
      });
    }
  }, []);

  const handleSegmentActivity = useCallback(
    (activity: ReadingSegmentActivity) => {
      setActiveActivity((prev) =>
        prev.chapterId === activity.chapterId &&
        prev.chapterTitle === activity.chapterTitle &&
        prev.page === activity.page &&
        prev.total === activity.total
          ? prev
          : activity,
      );
      const activeIndex = sortedChapters.findIndex(
        (chapter) => toNavigationId(chapter.id) === activity.chapterId,
      );
      if (activeIndex >= 0) {
        if (isVertical) {
          if (continuousReading) {
            commitSegmentIndices(chapterWindow(activeIndex), activity.chapterId);
          }
        } else {
          // 分页 / 横向：只保留当前章（分页再预加载下一话），不靠滚动位置换章。
          commitSegmentIndices(segmentsAround(activeIndex));
        }
      }
    },
    [
      chapterWindow,
      commitSegmentIndices,
      continuousReading,
      isVertical,
      segmentsAround,
      sortedChapters,
    ],
  );

  const activeChapterIndex = useMemo(
    () =>
      sortedChapters.findIndex(
        (chapter) => toNavigationId(chapter.id) === activeActivity.chapterId,
      ),
    [activeActivity.chapterId, sortedChapters],
  );
  const previousChapter =
    activeChapterIndex > 0 ? sortedChapters[activeChapterIndex - 1] : null;
  const nextChapter =
    activeChapterIndex >= 0 && activeChapterIndex < sortedChapters.length - 1
      ? sortedChapters[activeChapterIndex + 1]
      : null;

  const handleOpenChapter = useCallback(
    (chapterId: string, chapterTitle: string, feedbackText?: string) => {
      setHeaderVisible(false);
      const targetIndex = sortedChapters.findIndex(
        (chapter) => toNavigationId(chapter.id) === chapterId,
      );
      if (!isVertical) {
        // 分页 / 横向：章节之间直接切换，不重载整个阅读器。
        if (targetIndex < 0 || chapterId === activeActivity.chapterId) return;
        showToast({
          ok: true,
          text: feedbackText ?? "正在切换到 " + chapterTitle,
          durationMs: 1200,
        });
        commitSegmentIndices(segmentsAround(targetIndex));
        setActiveActivity({ chapterId, chapterTitle, page: 1, total: 0 });
        return;
      }
      if (chapterId === activeActivity.chapterId) {
        sectionRefs.current.get(chapterId)?.scrollIntoView({ behavior: "instant", block: "start" });
        return;
      }
      if (targetIndex < 0 || !continuousReading) {
        showToast({
          ok: true,
          text: feedbackText ?? "正在切换到 " + chapterTitle,
          durationMs: 1200,
        });
        props.onOpenChapter(chapterId, chapterTitle);
        return;
      }

      showToast({
        ok: true,
        text: feedbackText ?? "正在滚动到 " + chapterTitle,
        durationMs: 1200,
      });
      const node = sectionRefs.current.get(chapterId);
      if (node) {
        node.scrollIntoView({ behavior: "instant", block: "start" });
        return;
      }
      pendingScrollChapterRef.current = chapterId;
      // Mount the preceding chapter only after the target owns the viewport.
      commitSegmentIndices(chapterWindow(targetIndex).filter((index) => index >= targetIndex));
    },
    [
      activeActivity.chapterId,
      chapterWindow,
      commitSegmentIndices,
      continuousReading,
      isVertical,
      props.onOpenChapter,
      segmentsAround,
      showToast,
      sortedChapters,
    ],
  );

  /** 分页 / 横向模式下翻过章节边界：进入相邻章节的第一页。 */
  const handleReachEnd = useCallback(
    (dir: 1 | -1) => {
      const activeIndex = sortedChapters.findIndex(
        (chapter) => toNavigationId(chapter.id) === activeActivity.chapterId,
      );
      const target = dir > 0 ? sortedChapters[activeIndex + 1] : sortedChapters[activeIndex - 1];
      if (!target) return;
      const title = formatChapterTitle(target);
      handleOpenChapter(
        toNavigationId(target.id),
        title,
        (dir > 0 ? "进入下一话 " : "回到上一话 ") + title,
      );
    },
    [activeActivity.chapterId, handleOpenChapter, sortedChapters],
  );

  const rootAid = props.aid;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!rootAid) {
        if (!cancelled) setAlbumMeta(null);
        return;
      }
      try {
        const meta = await adapter.loadAlbumMeta({ aid: rootAid });
        if (cancelled) return;
        setAlbumMeta(meta);
      } catch {
        if (!cancelled) setAlbumMeta(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [adapter, rootAid]);

  const localFavTitle = useMemo(
    () => albumMeta?.title || "AID " + rootAid,
    [albumMeta?.title, rootAid],
  );
  const coverUrl = useMemo(() => adapter.coverUrl(rootAid), [adapter, rootAid]);

  const handleGoHome = useCallback(() => {
    leavingRef.current = true;
    cancelRegisteredReads();
    props.onGoHome();
  }, [cancelRegisteredReads, props.onGoHome]);

  const handleBack = useCallback(() => {
    leavingRef.current = true;
    cancelRegisteredReads();
    props.onBack();
  }, [cancelRegisteredReads, props.onBack]);

  useEffect(() => {
    const element = rootRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (leavingRef.current || event.ctrlKey || event.metaKey || event.shiftKey) return;
      let deltaPx = event.deltaY;
      if (event.deltaMode === 1) deltaPx *= 16;
      else if (event.deltaMode === 2) deltaPx *= window.innerHeight;
      if (isPaged) {
        if (Math.abs(deltaPx) < 4) return;
        event.preventDefault();
        const now = Date.now();
        if (now - lastWheelTurnRef.current < 220) return;
        lastWheelTurnRef.current = now;
        turnRef.current?.(deltaPx > 0 ? 1 : -1);
        return;
      }
      if (isHorizontal) {
        if (Math.abs(deltaPx) < 4) return;
        event.preventDefault();
        horizontalScrollRef.current?.scrollBy(deltaPx * wheelMultiplierRef.current);
        return;
      }
      if (event.deltaMode !== 1 && Math.abs(deltaPx) < 60) return;
      event.preventDefault();
      window.scrollBy({
        top: deltaPx * wheelMultiplierRef.current,
        left: 0,
        behavior: "auto",
      });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [isHorizontal, isPaged, wheelMultiplierRef]);

  const triggerMenu = useCallback(() => setHeaderVisible((visible) => !visible), []);
  const showMenu = useCallback(() => setHeaderVisible(true), []);

  /**
   * Immersive reader: hide the system bars and keep the panel lit while a
   * chapter is open. Hiding them also collapses the insets the edge-to-edge
   * plugin reports, so the safe-area padding above disappears with them. The
   * bars come back on the way out, and an edge swipe reveals them transiently.
   */
  useEffect(() => {
    setKeepScreenOn(awake);
    return () => setKeepScreenOn(false);
  }, [awake]);

  useEffect(() => {
    if (!immersive) return;
    setImmersive(true);
    return () => setImmersive(false);
  }, [immersive]);

  /**
   * 阅读统计的心跳。换章节时先停旧表再开新表（`markOpened` 会把新章节记进当天
   * 的去重表）；离开阅读页时 `stop()` 会把最后一段补记掉。计时器只在前台走，
   * 具体取舍见 src/stats/readingClock.ts。
   */
  useEffect(() => {
    const clock = startReadingClock(props.aid, activeActivity.chapterId);
    return () => clock.stop();
  }, [props.aid, activeActivity.chapterId]);

  /**
   * Android back, asked before the WebView history is touched: an open menu
   * answers the gesture itself, so back closes the menu instead of leaving the
   * chapter (and, on Android 15+, instead of leaving the app).
   */
  useEffect(() => {
    if (!headerVisible) return;
    return registerBackHandler(() => {
      if (menuApiRef.current?.closeTop()) return true;
      setHeaderVisible(false);
      return true;
    });
  }, [headerVisible]);

  /** Volume rocker as a page turn — opt-in, see 设置 · 阅读. */
  useEffect(
    () =>
      subscribeSettings(() => {
        setVolumeKeys(getReadVolumeKeys());
        setAwake(getReadAwake());
        setImmersiveState(getReadImmersive());
      }),
    [],
  );

  useEffect(() => {
    if (!volumeKeys) {
      setVolumeKeyPaging(null);
      return;
    }
    setVolumeKeyPaging((delta) => {
      if (leavingRef.current) return;
      if (isPaged) {
        turnRef.current?.(delta);
        return;
      }
      const step = Math.round(window.innerHeight * getPageStep() / 100);
      window.scrollBy({ top: delta * step, left: 0, behavior: "smooth" });
    });
    return () => setVolumeKeyPaging(null);
  }, [isPaged, volumeKeys]);

  /**
   * Layout effect on purpose: the listener has to be live before the reader is
   * ever painted, otherwise a key pressed in the frame right after the chapter
   * container appears — exactly what a hard-pressed shortcut (or a fast phone
   * client, or a slow first paint) produces — falls on the floor and the menu
   * never opens.
   */
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || isEditingKeyTarget(event.target)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (menuApiRef.current?.closeTop()) return;
        if (headerVisible) {
          setHeaderVisible(false);
          return;
        }
        showMenu();
        return;
      }
      if (
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        !event.repeat &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        window.matchMedia("(min-width: 768px)").matches
      ) {
        event.preventDefault();
        if (isPaged) {
          // 分页模式：方向键翻页；从右到左时左右对调。
          const forward = event.key === "ArrowRight";
          turnRef.current?.((forward && !rtl) || (!forward && rtl) ? 1 : -1);
          return;
        }
        const target = event.key === "ArrowLeft" ? previousChapter : nextChapter;
        if (target) {
          const title = formatChapterTitle(target);
          handleOpenChapter(
            toNavigationId(target.id),
            title,
            "正在切换到" + (event.key === "ArrowLeft" ? "上一话 " : "下一话 ") + title,
          );
        }
        return;
      }
      if (
        event.key === "Backspace" &&
        !event.repeat &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey
      ) {
        event.preventDefault();
        handleBack();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleBack, handleOpenChapter, headerVisible, isPaged, nextChapter, previousChapter, rtl, showMenu]);

  const handleRefresh = useCallback(async () => {
    const reload = reloadRefs.current.get(activeActivity.chapterId);
    if (reload) await reload();
  }, [activeActivity.chapterId]);

  /** 自动翻页：分页按间隔翻页，连续按速度滚动；菜单打开时暂停。 */
  useEffect(() => {
    if (!autoTurning || headerVisible) return undefined;
    if (isPaged) {
      const id = window.setInterval(() => turnRef.current?.(1), prefs.autoTurnInterval * 1000);
      return () => window.clearInterval(id);
    }
    let raf = 0;
    let last = performance.now();
    const pxPerSecond = prefs.autoScrollSpeed * 60;
    const step = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - last));
      last = now;
      const delta = (pxPerSecond * dt) / 1000;
      if (isHorizontal) horizontalScrollRef.current?.scrollBy(delta);
      else window.scrollBy({ top: delta, left: 0, behavior: "auto" });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [
    autoTurning,
    headerVisible,
    isHorizontal,
    isPaged,
    prefs.autoScrollSpeed,
    prefs.autoTurnInterval,
  ]);

  /** 阅读期间锁定屏幕方向；离开时交还给系统。 */
  useEffect(() => {
    applyReaderOrientation(prefs.orientation);
    return () => releaseReaderOrientation();
  }, [prefs.orientation]);

  const handleRootClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("button, a, input, select, textarea")) return;
      const x = event.clientX;
      const y = event.clientY;
      if (!isVertical) {
        if (headerVisible) {
          setHeaderVisible(false);
          return;
        }
        if (isPaged) {
          const width = window.innerWidth || 1;
          const zone: TapZone = x < width / 3 ? "left" : x > (width * 2) / 3 ? "right" : "center";
          const action = tapActionFor(prefs, zone, rtl);
          if (action === "menu") triggerMenu();
          else if (action === "next") turnRef.current?.(1);
          else if (action === "prev") turnRef.current?.(-1);
          return;
        }
      }
      const inCenter =
        x > window.innerWidth * 0.15 &&
        x < window.innerWidth * 0.85 &&
        y > window.innerHeight * 0.2 &&
        y < window.innerHeight * 0.85;
      if (inCenter) triggerMenu();
    },
    [headerVisible, isPaged, isVertical, prefs, rtl, triggerMenu],
  );

  const cycleOrientation = useCallback(() => {
    const order: ReaderOrientation[] = ["portrait", "landscape", "auto"];
    const next = order[(order.indexOf(prefs.orientation) + 1) % order.length];
    updatePrefs({ orientation: next });
  }, [prefs.orientation, updatePrefs]);

  const handleAutoTurnDelta = useCallback(
    (delta: number) => {
      if (isPaged) {
        updatePrefs({
          autoTurnInterval: Math.min(
            MAX_AUTO_TURN_INTERVAL,
            Math.max(MIN_AUTO_TURN_INTERVAL, prefs.autoTurnInterval + delta),
          ),
        });
        return;
      }
      updatePrefs({
        autoScrollSpeed: Math.min(
          MAX_AUTO_SCROLL_SPEED,
          Math.max(MIN_AUTO_SCROLL_SPEED, prefs.autoScrollSpeed + delta),
        ),
      });
    },
    [isPaged, prefs.autoScrollSpeed, prefs.autoTurnInterval, updatePrefs],
  );

  const handlePrevChapter = useCallback(() => {
    if (!previousChapter) return;
    handleOpenChapter(toNavigationId(previousChapter.id), formatChapterTitle(previousChapter));
  }, [handleOpenChapter, previousChapter]);

  const handleNextChapter = useCallback(() => {
    if (!nextChapter) return;
    handleOpenChapter(toNavigationId(nextChapter.id), formatChapterTitle(nextChapter));
  }, [handleOpenChapter, nextChapter]);

  const background =
    READER_BACKGROUNDS.find((item) => item.value === prefs.background)?.color ?? "#f4f4f5";
  const nightStyle = nightModeOverlayStyle(prefs);

  return (
    <ReadingPullContainer
      rootRef={rootRef}
      className={
        isVertical
          ? "safe-area-top safe-area-bottom select-none relative min-h-screen p-4 text-zinc-900 sm:p-6"
          : "safe-area-top safe-area-bottom select-none relative h-[100dvh] overflow-hidden text-zinc-900"
      }
      style={{ background }}
      loading={false}
      onRefresh={handleRefresh}
      canPullUp={isVertical && Boolean(nextChapter)}
      onPullUp={() => {
        if (nextChapter) {
          handleOpenChapter(toNavigationId(nextChapter.id), formatChapterTitle(nextChapter));
        }
      }}
      disabled={!isVertical}
      resetKey={props.chapterId + "-" + (continuousReading ? "continuous" : "single")}
      onRootClick={handleRootClick}
    >
      <div
        className={
          isVertical
            ? "mx-auto flex w-full min-w-0 max-w-[900px] flex-col gap-4"
            : "h-full w-full"
        }
      >
        <ReadingPageMenu
          visible={headerVisible}
          title={localFavTitle}
          chapterTitle={activeActivity.chapterTitle}
          page={activeActivity.page}
          total={activeActivity.total}
          onSeek={(page) => seekRef.current?.(page)}
          chapters={sortedChapters}
          chapterId={activeActivity.chapterId}
          onOpenChapter={handleOpenChapter}
          onPrevChapter={handlePrevChapter}
          onNextChapter={handleNextChapter}
          hasPrevChapter={Boolean(previousChapter)}
          hasNextChapter={Boolean(nextChapter)}
          onBack={handleBack}
          backLabel={props.backLabel}
          onGoHome={handleGoHome}
          onClose={() => setHeaderVisible(false)}
          nightMode={prefs.nightMode}
          onToggleNightMode={() => updatePrefs({ nightMode: !prefs.nightMode })}
          orientation={prefs.orientation}
          onCycleOrientation={cycleOrientation}
          autoTurning={autoTurning}
          onToggleAutoTurn={() => setAutoTurning((value) => !value)}
          autoTurnTitle={isPaged ? "自动翻页间隔" : "自动滚动速度"}
          autoTurnValue={isPaged ? prefs.autoTurnInterval : prefs.autoScrollSpeed}
          autoTurnUnit={isPaged ? " 秒" : ""}
          onAutoTurnDelta={handleAutoTurnDelta}
          onStopAutoTurn={() => setAutoTurning(false)}
          settingsPanel={
            <ReaderSettingsPanel
              bookScale={{
                local: localScale,
                effective: effectiveScale,
                minPercent: Math.round(MIN_READ_IMG_SCALE * 100),
                maxPercent: Math.round(MAX_READ_IMG_SCALE * 100),
                defaultPercent: Math.round(DEFAULT_READ_IMG_SCALE * 100),
                onChange: handleLocalScaleChange,
                onReset: handleLocalScaleReset,
                onFollow: handleLocalScaleFollow,
              }}
            />
          }
          apiRef={menuApiRef}
        />

        {nightStyle ? (
          <div
            data-reader-night="true"
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-20"
            style={nightStyle}
          />
        ) : null}

        {segmentIndices.map((chapterIndex) => {
          const chapterItem = sortedChapters[chapterIndex];
          if (!chapterItem) return null;
          const chapterId = toNavigationId(chapterItem.id);
          const isActive = chapterId === activeActivity.chapterId;
          return (
            <ReadingChapterSegment
              key={chapterId}
              session={props.session}
              aid={props.aid}
              adapter={adapter}
              chapterItem={chapterItem}
              seekRef={isActive ? seekRef : undefined}
              startPage={chapterId === props.chapterId && activeActivity.chapterId === chapterId && !activeActivity.total ? props.startPage : undefined}
              readTitle={localFavTitle}
              coverUrl={coverUrl}
              effectiveScale={effectiveScale}
              active={isActive}
              showBoundary={continuousReading}
              maxConcurrencyRef={maxConcurrencyRef}
              showToast={showToast}
              onActivity={handleSegmentActivity}
              onRegisterReload={handleRegisterReload}
              onRegisterReadKey={handleRegisterReadKey}
              sectionRef={handleSectionRef}
              renderMode={renderMode}
              preloadOnly={!isVertical && !isActive}
              resumePage={resume?.chapterId === chapterId ? resume.page : undefined}
              pageGap={prefs.pageGap}
              preloadCount={prefs.preloadCount}
              pageAnimation={prefs.pageAnimation}
              rtl={rtl}
              pagedFit={prefs.pagedFit}
              turnRef={isActive ? turnRef : undefined}
              scrollApiRef={isActive && isHorizontal ? horizontalScrollRef : undefined}
              onReachEnd={isActive ? handleReachEnd : undefined}
              hasPrevChapter={Boolean(previousChapter)}
              hasNextChapter={Boolean(nextChapter)}
            />
          );
        })}

        {prefs.showPageNumber && activeActivity.total > 0 ? (
          <div
            data-reader-page-hint="true"
            className="glass-scrim pointer-events-none fixed left-[calc(var(--safe-area-left,0px)+0.75rem)] top-[calc(var(--safe-area-top,0px)+0.75rem)] z-30 max-w-[70vw] truncate rounded-full px-3 py-1 text-xs tabular-nums text-white"
          >
            {activeActivity.chapterTitle} · {activeActivity.page}/{activeActivity.total}
          </div>
        ) : null}
      </div>
    </ReadingPullContainer>
  );
}
