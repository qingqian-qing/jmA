import { useCallback, useEffect, useRef } from "react";
import { upsertReadProgress } from "./progress";
import type { ReadProgress } from "./progress";
import type { ChapterMeta } from "./types";

const SAVE_DEBOUNCE_MS = 400;

/**
 * 分页 / 横向连续模式的进度写入。
 *
 * 与纵向连续模式同一个约定：页码变化后 400ms 落盘；`pagehide`、切到后台和卸载
 * 时立刻把挂起的那一次写掉 —— Android 冻结后台 WebView 的计时器，进程被杀时
 * 也不会跑任何清理，所以挂起的写入必须留成一个可随时执行的闭包。
 */
export function useProgressWriter(params: {
  aid: string;
  readTitle?: string;
  coverUrl?: string;
  chapterMeta: ChapterMeta;
}): (page: number) => void {
  const pendingRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<number | null>(null);
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const flush = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const write = pendingRef.current;
    pendingRef.current = null;
    write?.();
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      flush();
    };
  }, [flush]);

  return useCallback((page: number) => {
    const current = paramsRef.current;
    const entry: ReadProgress = {
      aid: current.aid,
      source: "jm",
      updatedAt: Date.now(),
      title: current.readTitle,
      coverUrl: current.coverUrl || undefined,
      chapterId: current.chapterMeta.chapterId,
      chapterSort: current.chapterMeta.chapterSort,
      chapterName: current.chapterMeta.chapterName,
      pageIndex: page,
    };
    pendingRef.current = () => {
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
    if (timerRef.current != null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const write = pendingRef.current;
      pendingRef.current = null;
      write?.();
    }, SAVE_DEBOUNCE_MS);
  }, []);
}
