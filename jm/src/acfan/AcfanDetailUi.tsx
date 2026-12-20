import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronDown,
  Download,
  LoaderCircle,
  RadioTower,
  UserRound,
  X,
} from "lucide-react";
import { buildAcfanPlaybackUrl, acfanRequest } from "./client";
import { normalizeCdnLines, type AcfanCdnLine } from "./mappers";
import { registerBackHandler, shellBridge } from "../platform/shell";
import {
  isVideoFavorite,
  toggleVideoFavorite,
  recordVideoDownload,
  recordVideoHistory,
  type VideoEntry,
} from "../library";

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function DetailHeader(props: {
  title: string;
  back: () => void;
  login?: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="flex min-h-14 items-center gap-1 px-2">
      <button
        type="button"
        aria-label="返回"
        onClick={props.back}
        className="grid size-11 place-items-center rounded-full active:bg-zinc-100"
      >
        <ArrowLeft size={21} />
      </button>
      <h1 className="min-w-0 flex-1 truncate text-[15px] font-medium">{props.title}</h1>
      {props.children}
      {props.login && (
        <button
          type="button"
          onClick={props.login}
          className="flex h-11 items-center gap-1 px-2 text-xs font-medium text-accent"
        >
          <UserRound size={16} />
          登录
        </button>
      )}
    </header>
  );
}

export function usePlaybackAddress(path: string, authKey: string, domain = "") {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    path: string;
    authKey: string;
    domain: string;
    attempt: number;
    url: string | null;
    error: string | null;
  } | null>(null);
  useEffect(() => {
    if (!path) return;
    let active = true;
    setResult(null);
    // Defer one microtask so StrictMode's discarded effect never starts signing.
    void Promise.resolve().then(async () => {
      if (!active) return;
      const source = { path, authKey, domain, attempt };
      try {
        // client.ts enforces the signing deadline, including guest renewal.
        const url = await buildAcfanPlaybackUrl(path, authKey, domain || undefined, attempt > 0);
        if (!url) throw new Error("未获取到播放地址，请重试。");
        if (active) setResult({ ...source, url, error: null });
      } catch (e) {
        if (active) setResult({ ...source, url: null, error: errorText(e) });
      }
    });
    return () => {
      active = false;
    };
  }, [path, authKey, domain, attempt]);
  const current =
    result?.path === path &&
    result.authKey === authKey &&
    result.domain === domain &&
    result.attempt === attempt
      ? result
      : null;
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return {
    playUrl: current?.url ?? null,
    playError: current?.error ?? null,
    playLoading: Boolean(path && !current),
    retry,
  };
}

export function useLines(initial: AcfanCdnLine[], enabled: boolean) {
  const [lines, setLines] = useState(() => initial.filter((l) => l.domain));
  const [selected, setSelected] = useState("");
  const [failed, setFailed] = useState(false);
  const [request, setRequest] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled || lines.length) return;
    let active = true;
    void acfanRequest("video/cdn/cdnList", { auth: true })
      .then((payload) => {
        if (!active) return;
        const found = normalizeCdnLines(payload.value).filter((l) => l.domain);
        setLines(found);
        setFailed(!found.length);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [enabled, request, lines.length]);
  useEffect(() => {
    if (!open) return;
    return registerBackHandler(() => {
      setOpen(false);
      return true;
    });
  }, [open]);
  const active = lines.find((l) => l.id === selected);
  const picker = enabled && (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="flex h-10 max-w-[48%] items-center gap-1.5 rounded-full bg-accent/10 px-3 text-xs font-medium text-accent"
      >
        <RadioTower size={15} className="shrink-0" />
        <span className="truncate">{active?.name || "默认线路"}</span>
        <ChevronDown size={14} className="shrink-0" />
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[120] flex items-end justify-center bg-black/40"
          onClick={(event) => {
            if (event.currentTarget === event.target) setOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="播放线路"
            className="max-h-[75dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[28px] bg-surface px-4 pb-[calc(20px+var(--safe-area-bottom))] pt-3"
          >
            <div className="mx-auto h-1 w-8 rounded-full bg-zinc-300" />
            <div className="my-2 flex items-center justify-between pl-2">
              <h2 className="font-medium">播放线路</h2>
              <button
                autoFocus
                type="button"
                className="grid size-11 place-items-center"
                aria-label="关闭"
                onClick={() => setOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            {[{ id: "", name: "默认线路" }, ...lines].map((line) => (
              <button
                key={line.id}
                type="button"
                aria-pressed={line.id === selected}
                className="flex min-h-12 w-full items-center justify-between rounded-2xl px-4 text-sm aria-pressed:bg-accent/10 aria-pressed:text-accent"
                onClick={() => {
                  setSelected(line.id);
                  setOpen(false);
                }}
              >
                {line.name}
                {line.id === selected && <Check size={18} />}
              </button>
            ))}
            {!lines.length &&
              (failed ? (
                <button
                  type="button"
                  className="h-12 px-4 text-sm text-accent"
                  onClick={() => {
                    setFailed(false);
                    setRequest((n) => n + 1);
                  }}
                >
                  重试获取备用线路
                </button>
              ) : (
                <p className="p-4 text-sm text-zinc-500">正在查找备用线路…</p>
              ))}
          </section>
        </div>
      )}
    </>
  );
  return { domain: active?.domain ?? "", picker };
}

// One Rust progress channel is shared by all views. Never attribute an old
// episode's progress to the new one or start concurrent writes to its .part.
let downloadActive = false;
export function useMediaActions(item: VideoEntry, url: string | null, downloadable: boolean) {
  const { id, kind, title, cover } = item;
  const [favorite, setFavorite] = useState(() => isVideoFavorite(item));
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const recorded = useRef(false);
  useEffect(() => {
    if (!recorded.current) {
      recordVideoHistory({ id, kind, title, cover });
      recorded.current = true;
    }
  }, [id, kind, title, cover]);
  const download = async () => {
    if (!url || !downloadable) return;
    if (downloadActive) {
      setMessage("已有视频正在下载，请稍后再试。");
      return;
    }
    downloadActive = true;
    setProgress(0);
    setMessage("");
    let stop: (() => void) | undefined;
    try {
      const [{ invoke }, { listen }] = await Promise.all([
        import("@tauri-apps/api/core"),
        import("@tauri-apps/api/event"),
      ]);
      stop = await listen<{ done: number; total: number }>("acfan-download-progress", ({ payload }) => {
        if (payload.total) setProgress(Math.round((payload.done * 100) / payload.total));
      });
      const result = await invoke<{ path: string; file_name: string }>("acfan_download_video", {
        url,
        name: title || `acfan-${id}`,
      });
      const mime = result.file_name.toLowerCase().endsWith(".mp4") ? "video/mp4" : "video/mp2t";
      const saved = shellBridge()?.saveToDownloads?.(result.path, result.file_name, mime);
      if (saved?.startsWith("ERR:")) throw new Error(saved.slice(4));
      if (saved) await invoke("acfan_download_remove", { path: result.path }).catch(() => undefined);
      recordVideoDownload(item, saved || result.path);
      setMessage(`已保存到 ${saved || result.path}`);
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      downloadActive = false;
      setProgress(null);
      stop?.();
    }
  };
  const actions = (
    <>
      <button
        type="button"
        aria-pressed={favorite}
        onClick={() => setFavorite(toggleVideoFavorite(item))}
        className="inline-flex h-11 items-center gap-1.5 rounded-full bg-zinc-100 px-4 text-[13px] aria-pressed:bg-accent/10 aria-pressed:text-accent"
      >
        <Bookmark size={17} className={favorite ? "fill-current" : ""} />
        {favorite ? "本机已收藏" : "本机收藏"}
      </button>
      {downloadable && (
        <button
          type="button"
          onClick={download}
          disabled={!url || progress !== null}
          className="inline-flex h-11 items-center gap-1.5 rounded-full bg-accent/10 px-4 text-[13px] text-accent disabled:opacity-60"
        >
          {progress === null ? <Download size={17} /> : <LoaderCircle className="animate-spin" size={17} />}
          {progress === null ? "下载" : `${progress}%`}
        </button>
      )}
      {message && (
        <p role="status" className="w-full break-all text-xs text-zinc-600">
          {message}
        </p>
      )}
    </>
  );
  return { actions, download, downloading: progress !== null };
}
