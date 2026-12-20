import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";

import type { Session } from "../auth/session";
import { getPlayerPrefs, savePlayerPrefs, type PlayerPrefs } from "../settings/player";
import { refreshCachedAlbums } from "../cache/cachedAlbums";
import {
  DEFAULT_WHEEL_MULTIPLIER,
  DEFAULT_READ_IMG_SCALE,
  DEFAULT_READ_MAX_CONCURRENCY,
  getContinuousReading,
  getReadImmersive,
  getReadMaxConcurrency,
  getReadVolumeKeys,
  getReadWheelMultiplier,
  getReadImageScale,
  getReadAwake,
  getPageStep,
  setReadAwake,
  setPageStep,
  MAX_READ_MAX_CONCURRENCY,
  MAX_WHEEL_MULTIPLIER,
  MAX_READ_IMG_SCALE,
  MIN_READ_MAX_CONCURRENCY,
  MIN_WHEEL_MULTIPLIER,
  MIN_READ_IMG_SCALE,
  setReadImmersive,
  setReadMaxConcurrency,
  setReadVolumeKeys,
  setReadWheelMultiplier,
  setReadImageScale,
  setContinuousReading,
  subscribeSettings,
} from "../settings/userSettings";
import { hasAndroidShell, registerBackHandler } from "../platform/shell";
import ConfirmDialog from "../components/ConfirmDialog";
import SettingsIndex, { categories, type SettingsCategory } from "../settings/SettingsIndex";
import ProxySettings from "../settings/ProxySettings";
import {
  ACCENTS,
  getAccent,
  setAccent,
  subscribeAccent,
  type AccentKey,
} from "../settings/accent";
import {
  getAppliedTheme,
  getThemeMode,
  setThemeMode,
  subscribeTheme,
  type ResolvedTheme,
  type ThemeMode,
} from "../settings/theme";
import { useToast } from "../components/Toast";
import {
  ArrowLeft,
  Check,
  HelpCircle,
  Loader2,
  Moon,
  RefreshCw,
  Smartphone,
  Sun,
  Trash2,
} from "lucide-react";

const THEME_OPTIONS: { mode: ThemeMode; label: string; Icon: typeof Sun }[] = [
  { mode: "light", label: "浅色", Icon: Sun },
  { mode: "dark", label: "深色", Icon: Moon },
  { mode: "system", label: "跟随系统", Icon: Smartphone },
];

type UpdateAssetInfo = {
  name: string;
  url: string;
  size: number;
};

type UpdateCheckInfo = {
  currentVersion: string;
  currentTag?: string | null;
  latestTag?: string | null;
  releaseUrl?: string | null;
  notes?: string | null;
  hasUpdate: boolean;
  asset?: UpdateAssetInfo | null;
  isDev: boolean;
  compareMode?: string | null;
};

type UpdateDownloadInfo = {
  path: string;
  name: string;
};

type UpdateDownloadProgressEvent = {
  url: string;
  downloadedBytes: number;
  totalBytes?: number | null;
  percent?: number | null;
};

type ApiLatencyCell = {
  text: string;
  ok: boolean;
};

type ReadCacheStats = {
  totalBytes: number;
  totalFiles: number;
  totalComics: number;
  updatedAt: number;
  elapsedMs?: number;
};

type ReadCacheComicStats = {
  aid: string;
  files: number;
  bytes: number;
  updatedAt: number;
  newestMs?: number;
};

const UPDATE_DOWNLOAD_PROGRESS_EVENT = "app-update-download-progress";

function buildChannelFromVersion(version: string) {
  const trimmed = version.trim();
  const plusIdx = trimmed.indexOf("+");
  if (plusIdx < 0) return "dev";
  const tag = trimmed.slice(plusIdx + 1).trim();
  if (!tag) return "dev";
  return tag.startsWith("jm-") ? "release" : "dev";
}

const fitLabels = { fit: "完整显示", zoom: "等比裁切", fill: "拉伸铺满" };
const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

function Toggle(props: { title: string; checked: boolean; onChange: (next: boolean) => void }) {
  return <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 text-sm font-medium">
    {props.title}
    <input type="checkbox" role="switch" checked={props.checked} onChange={(e) => props.onChange(e.currentTarget.checked)}
      className="h-6 w-11 flex-none cursor-pointer appearance-none rounded-full bg-zinc-300 p-0.5 transition-colors before:block before:size-5 before:rounded-full before:bg-surface before:shadow before:transition-transform checked:bg-accent checked:before:translate-x-5 checked:before:bg-accent-fg" />
  </label>;
}

export default function SettingsPage(props: { session: Session; onLogout: () => void }) {
  const { showToast } = useToast();
  const [player, setPlayer] = useState(getPlayerPrefs);
  const [awake, setAwake] = useState(getReadAwake);
  const [step, setStep] = useState(getPageStep);
  const persist = (write: () => void) => {
    try { write(); } catch { showToast({ ok: false, text: "设置保存失败，请检查本地存储。" }); }
  };
  const changePlayer = (options: Partial<PlayerPrefs>) => persist(() => setPlayer(savePlayerPrefs(options)));
  const [wheelMultiplier, setWheelMultiplier] = useState(() => getReadWheelMultiplier());
  const [imageScale, setImageScale] = useState(() => getReadImageScale());
  const [readConcurrency, setReadConcurrency] = useState(() => getReadMaxConcurrency());
  const [continuousReading, setContinuousReadingState] = useState(() => getContinuousReading());
  const [readImmersive, setReadImmersiveState] = useState(() => getReadImmersive());
  const [readVolumeKeys, setReadVolumeKeysState] = useState(() => getReadVolumeKeys());
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => getThemeMode());
  const [activeTheme, setActiveTheme] = useState<ResolvedTheme>(() => getAppliedTheme());
  const [accent, setAccentState] = useState<AccentKey>(() => getAccent());
  const [category, setCategory] = useState<SettingsCategory | null>(null);
  const [savedProxy, setSavedProxy] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<"logout" | "cleanup" | null>(null);
  const previousScroll = useRef(0);
  const [apiBase, setApiBase] = useState("");
  const [apiBaseList, setApiBaseList] = useState<string[]>([]);
  const [apiLatency, setApiLatency] = useState<Record<string, ApiLatencyCell>>({});
  const [apiLatencyLoading, setApiLatencyLoading] = useState(false);
  const [apiDomainRefreshing, setApiDomainRefreshing] = useState(false);
  const [apiBaseSwitching, setApiBaseSwitching] = useState<string | null>(null);
  const [cacheStats, setCacheStats] = useState<{
    totalBytes: number;
    totalFiles: number;
    totalComics: number;
    updatedAt: number;
    elapsedMs?: number;
  } | null>(null);
  const [appVersion, setAppVersion] = useState<string>("");
  const buildChannel = useMemo(() => buildChannelFromVersion(appVersion), [appVersion]);
  const isDevBuild = buildChannel !== "release";
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckInfo | null>(null);
  const [updateError, setUpdateError] = useState("");
  const [updateLoading, setUpdateLoading] = useState(false);
  const [updateDownloading, setUpdateDownloading] = useState(false);
  const [updateDownloadProgress, setUpdateDownloadProgress] = useState<number | null>(null);
  const [cacheError, setCacheError] = useState("");
  const [cacheRefreshing, setCacheRefreshing] = useState(false);
  const [cacheCleaning, setCacheCleaning] = useState(false);
  const [cacheDetailOpen, setCacheDetailOpen] = useState(false);
  const [cacheItems, setCacheItems] = useState<ReadCacheComicStats[]>([]);
  const [cacheItemDeleting, setCacheItemDeleting] = useState<Record<string, boolean>>({});
  const [cacheTipOpen, setCacheTipOpen] = useState(false);
  const cacheTipRef = useRef<HTMLDivElement | null>(null);
  const updateDownloadUrlRef = useRef("");

  const formatBytes = (bytes: number) => {
    if (!Number.isFinite(bytes)) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let v = Math.max(0, bytes);
    let idx = 0;
    while (v >= 1024 && idx < units.length - 1) {
      v /= 1024;
      idx += 1;
    }
    return `${v.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
  };

  useEffect(() => {
    return subscribeSettings(() => {
      setWheelMultiplier(getReadWheelMultiplier());
      setImageScale(getReadImageScale());
      setReadConcurrency(getReadMaxConcurrency());
      setContinuousReadingState(getContinuousReading());
      setReadImmersiveState(getReadImmersive());
      setReadVolumeKeysState(getReadVolumeKeys());
    });
  }, []);

  useEffect(() => {
    return subscribeTheme(() => {
      setThemeModeState(getThemeMode());
      setActiveTheme(getAppliedTheme());
    });
  }, []);

  const changeThemeMode = useCallback((mode: ThemeMode) => {
    const resolved = setThemeMode(mode);
    setThemeModeState(mode);
    setActiveTheme(resolved);
  }, []);

  useEffect(() => {
    return subscribeAccent(() => setAccentState(getAccent()));
  }, []);

  const changeAccent = useCallback((key: AccentKey) => {
    setAccent(key);
    setAccentState(key);
  }, []);

  const refreshApiDomainList = useCallback(async () => {
    setApiDomainRefreshing(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const list = await invoke<string[]>("api_api_domain_fetch");
      const current = await invoke<string>("api_api_base_current");
      setApiBase(current);
      setApiBaseList(Array.isArray(list) ? list : []);
      setApiLatency((prev) => {
        const next: Record<string, ApiLatencyCell> = {};
        for (const base of Array.isArray(list) ? list : []) {
          const v = prev[base];
          if (v) next[base] = v;
        }
        return next;
      });
      showToast({ ok: true, text: `已更新域名列表（${Array.isArray(list) ? list.length : 0}）` });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      showToast({ ok: false, text: `更新失败：${msg}` });
    } finally {
      setApiDomainRefreshing(false);
    }
  }, [showToast]);

  const speedTestApiDomainList = useCallback(async () => {
    if (!apiBaseList.length) return;
    setApiLatencyLoading(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const result = await invoke<Array<{ base: string; ms: number; ok: boolean; status?: number | null }>>(
        "api_api_base_latency",
      );
      const next: Record<string, ApiLatencyCell> = {};
      for (const item of result ?? []) {
        if (!item?.base) continue;
        if (item.ok) {
          next[item.base] = { text: `${item.ms}ms`, ok: true };
        } else if (item.status) {
          next[item.base] = { text: `HTTP ${item.status}`, ok: false };
        } else {
          next[item.base] = { text: "失败", ok: false };
        }
      }
      setApiLatency(next);
    } catch {
      setApiLatency({});
    } finally {
      setApiLatencyLoading(false);
    }
  }, [apiBaseList.length]);

  const selectApiBase = useCallback(
    async (base: string) => {
      if (!base || base === apiBase) return;
      setApiBaseSwitching(base);
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const selected = await invoke<string>("api_api_base_select", { base });
        setApiBase(selected);
        showToast({ ok: true, text: `已切换 API 域名：${selected}` });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        showToast({ ok: false, text: `切换失败：${msg}` });
      } finally {
        setApiBaseSwitching(null);
      }
    },
    [apiBase, showToast],
  );

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const current = await invoke<string>("api_api_base_current");
        const list = await invoke<string[]>("api_api_base_list");
        if (cancelled) return;
        setApiBase(current);
        setApiBaseList(Array.isArray(list) ? list : []);
      } catch {
        if (!cancelled) {
          setApiBase("");
          setApiBaseList([]);
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const { getVersion } = await import("@tauri-apps/api/app");
        const v = await getVersion();
        if (!cancelled) setAppVersion(v);
      } catch {
        if (!cancelled) setAppVersion("");
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!cacheTipOpen) return;
    const onDown = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      if (cacheTipRef.current?.contains(target)) return;
      setCacheTipOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [cacheTipOpen]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    const setup = async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        const off = await listen<UpdateDownloadProgressEvent>(
          UPDATE_DOWNLOAD_PROGRESS_EVENT,
          (event) => {
            const payload = event.payload;
            if (!payload) return;
            if (updateDownloadUrlRef.current && payload.url !== updateDownloadUrlRef.current) return;
            if (typeof payload.percent === "number") {
              const pct = Math.max(0, Math.min(100, Math.round(payload.percent)));
              setUpdateDownloadProgress(pct);
              return;
            }
            if (
              typeof payload.totalBytes === "number" &&
              payload.totalBytes > 0 &&
              typeof payload.downloadedBytes === "number"
            ) {
              const pct = Math.max(
                0,
                Math.min(100, Math.round((payload.downloadedBytes / payload.totalBytes) * 100)),
              );
              setUpdateDownloadProgress(pct);
            }
          },
        );
        if (cancelled) {
          off();
          return;
        }
        unlisten = off;
      } catch {
        // ignore event registration failure
      }
    };
    void setup();
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const stats = await invoke<{
          totalBytes: number;
          totalFiles: number;
          totalComics: number;
          updatedAt: number;
        }>("api_read_cache_stats");
        const items = await invoke<ReadCacheComicStats[]>("api_read_cache_list");
        if (cancelled) return;
        setCacheStats(stats);
        setCacheItems(Array.isArray(items) ? items : []);
        setCacheError("");
      } catch (e) {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : String(e);
        setCacheError(msg);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshCacheStats = async () => {
    setCacheRefreshing(true);
    setCacheError("");
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("api_read_cache_refresh");
      const stats = await invoke<{
        totalBytes: number;
        totalFiles: number;
        totalComics: number;
        updatedAt: number;
        elapsedMs?: number;
      }>("api_read_cache_stats");
      const items = await invoke<ReadCacheComicStats[]>("api_read_cache_list");
      setCacheStats(stats);
      setCacheItems(Array.isArray(items) ? items : []);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setCacheError(msg);
    } finally {
      setCacheRefreshing(false);
    }
  };

  const cleanupCache = async () => {
    setCacheCleaning(true);
    setCacheError("");
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const stats = await invoke<ReadCacheStats>("api_read_cache_cleanup");
      const items = await invoke<ReadCacheComicStats[]>("api_read_cache_list");
      setCacheStats(stats);
      setCacheItems(Array.isArray(items) ? items : []);
      showToast({ ok: true, text: "已清除全部阅读缓存" });
      void refreshCachedAlbums();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setCacheError(msg);
      showToast({ ok: false, text: `清理失败：${msg}` });
    } finally {
      setCacheCleaning(false);
    }
  };

  const removeCacheItem = async (aid: string) => {
    if (!aid) return;
    setCacheItemDeleting((prev) => ({ ...prev, [aid]: true }));
    setCacheError("");
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const stats = await invoke<{
        totalBytes: number;
        totalFiles: number;
        totalComics: number;
        updatedAt: number;
        elapsedMs?: number;
      }>("api_read_cache_remove", { aid });
      const items = await invoke<ReadCacheComicStats[]>("api_read_cache_list");
      setCacheStats(stats);
      setCacheItems(Array.isArray(items) ? items : []);
      showToast({ ok: true, text: `已删除 AID ${aid} 的阅读缓存` });
      void refreshCachedAlbums();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setCacheError(msg);
      showToast({ ok: false, text: `删除失败：${msg}` });
    } finally {
      setCacheItemDeleting((prev) => ({ ...prev, [aid]: false }));
    }
  };

  const checkUpdate = useCallback(async () => {
    setUpdateLoading(true);
    setUpdateError("");
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const info = await invoke<UpdateCheckInfo>("app_update_check");
      setUpdateInfo(info);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setUpdateError(msg);
    } finally {
      setUpdateLoading(false);
    }
  }, []);

  const downloadUpdate = useCallback(async () => {
    if (!updateInfo?.asset?.url) {
      showToast({ ok: false, text: "暂无可用更新包" });
      return;
    }
    if (!updateInfo.asset.url.startsWith("https://github.com/qingqian-qing/jmA/releases/download/")) {
      await openUrl("https://github.com/qingqian-qing/jmA/releases").catch(() =>
        showToast({ ok: false, text: "无法打开发布页" }));
      return;
    }
    updateDownloadUrlRef.current = updateInfo.asset.url;
    setUpdateDownloadProgress(0);
    setUpdateDownloading(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const res = await invoke<UpdateDownloadInfo>("app_update_download", {
        url: updateInfo.asset.url,
        name: updateInfo.asset.name,
      });
      setUpdateDownloadProgress(100);
      showToast({ ok: true, text: `已下载：${res.path}` });
      await openPath(res.path);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      showToast({ ok: false, text: `更新失败：${msg}` });
      setUpdateDownloadProgress(null);
    } finally {
      setUpdateDownloading(false);
      updateDownloadUrlRef.current = "";
    }
  }, [showToast, updateInfo?.asset?.name, updateInfo?.asset?.url]);

  useEffect(() => {
    if (!appVersion) return;
    if (isDevBuild) return;
    void checkUpdate();
  }, [appVersion, checkUpdate, isDevBuild]);

  const back = useCallback(() => {
    if (confirmation) {
      setConfirmation(null);
    } else if (category) {
      setCategory(null);
      setCacheTipOpen(false);
      requestAnimationFrame(() => window.scrollTo(0, previousScroll.current));
    } else {
      return false;
    }
    return true;
  }, [category, confirmation]);

  useEffect(() => {
    if (!category && !confirmation) return;
    return registerBackHandler(back);
  }, [category, confirmation, back]);

  return (
    <div className="flex min-w-0 flex-col gap-4 text-zinc-900">
      <div className="flex min-h-11 items-center gap-2">
        {category && (
          <button type="button" aria-label="返回设置" onClick={back}
            className="grid h-11 w-11 place-items-center rounded-full bg-surface text-accent hover:bg-accent/10">
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <h1 className="text-[28px] font-bold tracking-tight">{category ? categories[category].title : "设置"}</h1>
        {!category && (
          <button type="button" aria-label="关于 jmA" className="ml-auto inline-flex h-10 items-center gap-2 rounded-full bg-surface px-3 text-sm font-semibold hover:bg-zinc-50"
            onClick={() => { previousScroll.current = window.scrollY; setCategory("about"); window.scrollTo(0, 0); }}>
            <img src="/favicon.png" alt="" className="size-6 rounded-lg" />jmA
          </button>
        )}
      </div>
      {!category && (
        <SettingsIndex session={props.session} onLogin={props.onLogout} onLogout={() => setConfirmation("logout")}
          onSelect={(section) => {
            previousScroll.current = window.scrollY;
            setCategory(section);
            window.scrollTo(0, 0);
          }}
          summaries={{
            appearance: `${THEME_OPTIONS.find((item) => item.mode === themeMode)?.label} · ${ACCENTS.find((item) => item.key === accent)?.label}`,
            reader: `${continuousReading ? "连续阅读" : "单章阅读"} · 图片 ${Math.round(imageScale * 100)}%`,
            player: `${player.speed}× · ${fitLabels[player.resizeMode]} · ${player.autoPlay ? "自动播放" : "手动播放"}`,
            network: `${savedProxy === null ? "应用代理" : savedProxy ? "代理已启用" : "代理未启用"} · JM 域名测速`,
            storage: cacheStats ? `${formatBytes(cacheStats.totalBytes)} · ${cacheStats.totalComics} 部漫画` : "阅读缓存 · 阅读进度导入与导出",
            about: updateInfo?.hasUpdate ? `发现新版本 ${updateInfo.latestTag ?? ""}` : appVersion || "版本信息",
          }} />
      )}
      {category === "appearance" && (
        <div className="rounded-[18px] bg-surface p-4">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <div className="text-sm font-medium text-zinc-900">外观</div>
            <div className="text-xs text-zinc-500">
              当前：{activeTheme === "dark" ? "深色" : "浅色"}
            </div>
          </div>

          <div className="flex gap-1 rounded-2xl bg-zinc-100 p-1">
            {THEME_OPTIONS.map(({ mode, label, Icon }) => {
              const active = themeMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  className={[
                    "flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-medium transition-colors",
                    active ? "bg-accent text-accent-fg" : "text-zinc-600 hover:text-zinc-900",
                  ].join(" ")}
                  onClick={() => changeThemeMode(mode)}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              );
            })}
          </div>

          <div className="mt-2 text-xs text-zinc-500">
            {themeMode === "system"
              ? "跟随系统：系统切换深色/浅色时应用会同步变化。"
              : "已固定主题，不再跟随系统设置。"}
          </div>

          <div className="mt-4 border-t border-zinc-100 pt-3">
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <div className="text-xs text-zinc-500">主题色</div>
              <div className="text-xs text-zinc-400">
                {ACCENTS.find((a) => a.key === accent)?.label ?? ""}
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              {ACCENTS.map((option) => {
                const selected = option.key === accent;
                return (
                  <button
                    key={option.key}
                    type="button"
                    aria-label={`主题色 ${option.label}`}
                    aria-pressed={selected}
                    title={option.label}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 transition-transform active:scale-95"
                    style={{
                      background: option.swatch,
                      boxShadow: selected
                        ? `0 0 0 2px rgb(var(--jm-surface)), 0 0 0 4px ${option.swatch}`
                        : undefined,
                    }}
                    onClick={() => changeAccent(option.key)}
                  >
                    {selected ? <Check className="h-4 w-4 text-white" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {category === "player" && (
        <>
          <section className="space-y-2 rounded-[24px] bg-surface p-4">
            <h2 className="text-sm font-semibold text-accent">播放偏好</h2>
            <Toggle title="打开视频时自动播放" checked={player.autoPlay} onChange={(autoPlay) => changePlayer({ autoPlay })} />
            <Toggle title="记住播放进度" checked={player.rememberProgress} onChange={(rememberProgress) => changePlayer({ rememberProgress })} />
            <label className="flex min-h-12 items-center justify-between text-sm font-medium">默认倍速
              <select className="rounded-full bg-accent/10 px-4 py-3 text-accent" value={player.speed} onChange={(e) => changePlayer({ speed: Number(e.target.value) })}>
                {speeds.map((n) => <option value={n} key={n}>{n}×</option>)}
              </select>
            </label>
            <fieldset className="pt-2">
              <legend className="text-sm font-medium">画面比例</legend>
              <div className="flex gap-1 rounded-full bg-accent/10 p-1">
                {(Object.keys(fitLabels) as PlayerPrefs["resizeMode"][]).map((resizeMode) => (
                  <button type="button" key={resizeMode} aria-pressed={player.resizeMode === resizeMode}
                    className="min-h-10 flex-1 rounded-full text-xs font-medium aria-pressed:bg-accent aria-pressed:text-accent-fg"
                    onClick={() => changePlayer({ resizeMode })}>{fitLabels[resizeMode]}</button>
                ))}
              </div>
            </fieldset>
          </section>
          <section className="space-y-3 rounded-[24px] bg-surface p-4">
            <Toggle title="播放器手势" checked={player.gestures} onChange={(gestures) => changePlayer({ gestures })} />
            {player.gestures && <>
              <label className="flex min-h-12 items-center justify-between text-sm font-medium">长按倍速
                <select className="rounded-full bg-accent/10 px-4 py-3 text-accent" value={player.longPressSpeed} onChange={(e) => changePlayer({ longPressSpeed: Number(e.currentTarget.value) })}>
                  {speeds.map((n) => <option value={n} key={n}>{n}×</option>)}
                </select>
              </label>
              <label className="block text-sm font-medium">双击快进 / 快退 · {player.doubleTapSeek} 秒
                <input type="range" aria-label="双击秒数" min={5} max={60} step={5} value={player.doubleTapSeek} className="mt-2 h-8 w-full accent-accent"
                  onChange={(event) => changePlayer({ doubleTapSeek: Number(event.currentTarget.value) })} />
              </label>
            </>}
          </section>
        </>
      )}
      {category === "reader" && (
        <>
          {/* Android only — both switches drive the native shell, so they are not
              shown where that shell does not exist. */}
          {hasAndroidShell() ? (
            <div className="rounded-[18px] bg-surface p-4">
              <div className="mb-3 text-sm font-medium text-zinc-900">阅读体验（Android）</div>
              <Toggle title="阅读时屏幕常亮" checked={awake} onChange={(enabled) => persist(() => {
                setReadAwake(enabled);
                setAwake(enabled);
              })} />

              <div className="space-y-3">
                <label className="flex cursor-pointer items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-zinc-900">沉浸式阅读</span>
                    <span className="block text-xs text-zinc-500">
                      阅读时隐藏状态栏与导航栏；从屏幕边缘上滑可临时唤出
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={readImmersive}
                    onChange={(event) => {
                      const enabled = event.currentTarget.checked;
                      setReadImmersiveState(enabled);
                      setReadImmersive(enabled);
                    }}
                    className="h-6 w-11 flex-none cursor-pointer appearance-none rounded-full bg-zinc-300 p-0.5 transition-colors before:block before:h-5 before:w-5 before:rounded-full before:bg-surface before:shadow before:transition-transform checked:bg-accent checked:before:translate-x-5 checked:before:bg-accent-fg"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-zinc-900">音量键翻页</span>
                    <span className="block text-xs text-zinc-500">
                      阅读时用音量键上一页 / 下一页（默认关闭）
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={readVolumeKeys}
                    onChange={(event) => {
                      const enabled = event.currentTarget.checked;
                      setReadVolumeKeysState(enabled);
                      setReadVolumeKeys(enabled);
                    }}
                    className="h-6 w-11 flex-none cursor-pointer appearance-none rounded-full bg-zinc-300 p-0.5 transition-colors before:block before:h-5 before:w-5 before:rounded-full before:bg-surface before:shadow before:transition-transform checked:bg-accent checked:before:translate-x-5 checked:before:bg-accent-fg"
                  />
                </label>
                {readVolumeKeys && <label className="block text-sm">单次翻页距离 · 屏幕高度的 {step}%
                  <input type="range" aria-label="翻页距离" min={50} max={100} step={1} value={step} className="mt-2 h-8 w-full accent-accent"
                    onChange={(event) => persist(() => {
                      const next = Number(event.currentTarget.value);
                      setPageStep(next);
                      setStep(next);
                    })} />
                </label>}
              </div>
            </div>
          ) : null}

          <div className="rounded-[18px] bg-surface p-4">
            <div className="mb-3 text-sm font-medium text-zinc-900">阅读滚动</div>

            <div className="space-y-3">
              <label className="flex cursor-pointer items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-zinc-900">连续阅读</span>
                  <span className="block text-xs text-zinc-500">预加载相邻章节，可跨章节来回滚动</span>
                </span>
                <input
                  type="checkbox"
                  checked={continuousReading}
                  onChange={(event) => {
                    const enabled = event.currentTarget.checked;
                    setContinuousReadingState(enabled);
                    setContinuousReading(enabled);
                  }}
                  className="h-6 w-11 flex-none cursor-pointer appearance-none rounded-full bg-zinc-300 p-0.5 transition-colors before:block before:h-5 before:w-5 before:rounded-full before:bg-surface before:shadow before:transition-transform checked:bg-accent checked:before:translate-x-5 checked:before:bg-accent-fg"
                />
              </label>

              <div className="hidden space-y-3 md:block">
                <div className="text-sm text-zinc-700">
                  鼠标滚轮滚动倍率：<span className="font-medium text-zinc-900">{wheelMultiplier.toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  aria-label="鼠标滚轮滚动倍率"
                  min={MIN_WHEEL_MULTIPLIER}
                  max={MAX_WHEEL_MULTIPLIER}
                  step={0.1}
                  value={wheelMultiplier}
                  onChange={(e) => {
                    const v = Number(e.currentTarget.value);
                    setWheelMultiplier(v);
                    setReadWheelMultiplier(v);
                  }}
                  className="h-6 w-full accent-accent"
                />
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <div>{MIN_WHEEL_MULTIPLIER.toFixed(1)}x</div>
                  <div>{MAX_WHEEL_MULTIPLIER.toFixed(1)}x</div>
                </div>
                <div className="text-xs text-zinc-500">
                  仅对“鼠标滚轮”增幅，触控板/平滑滚动不受影响。
                </div>
                <button
                  type="button"
                  className="h-10 rounded-pill bg-accent/10 text-accent px-3.5 text-[13px] hover:bg-zinc-50"
                  onClick={() => {
                    setWheelMultiplier(DEFAULT_WHEEL_MULTIPLIER);
                    setReadWheelMultiplier(DEFAULT_WHEEL_MULTIPLIER);
                  }}
                >
                  恢复默认（{DEFAULT_WHEEL_MULTIPLIER.toFixed(1)}x）
                </button>
              </div>
              <div className="pt-3 text-sm text-zinc-700">
                阅读图片大小：<span className="font-medium text-zinc-900">{Math.round(imageScale * 100)}%</span>
              </div>
              <input
                type="range"
                aria-label="阅读图片大小"
                min={Math.round(MIN_READ_IMG_SCALE * 100)}
                max={Math.round(MAX_READ_IMG_SCALE * 100)}
                step={5}
                value={Math.round(imageScale * 100)}
                onChange={(e) => {
                  const v = Number(e.currentTarget.value) / 100;
                  setImageScale(v);
                  setReadImageScale(v);
                }}
                className="h-6 w-full accent-accent"
              />
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <div>{Math.round(MIN_READ_IMG_SCALE * 100)}%</div>
                <div>{Math.round(MAX_READ_IMG_SCALE * 100)}%</div>
              </div>
              <button
                type="button"
                className="h-10 rounded-pill bg-accent/10 text-accent px-3.5 text-[13px] hover:bg-zinc-50"
                onClick={() => {
                  setImageScale(DEFAULT_READ_IMG_SCALE);
                  setReadImageScale(DEFAULT_READ_IMG_SCALE);
                }}
              >
                恢复默认（{Math.round(DEFAULT_READ_IMG_SCALE * 100)}%）
              </button>

            </div>
          </div>

          <div className="rounded-[18px] bg-surface p-4">
            <div className="mb-3 text-sm font-medium text-zinc-900">阅读性能</div>
            <div className="space-y-3">
              <div className="text-sm text-zinc-700">
                图片处理并发数：<span className="font-medium text-zinc-900">{readConcurrency}</span>
              </div>
              <input
                type="range"
                aria-label="图片处理并发数"
                min={MIN_READ_MAX_CONCURRENCY}
                max={MAX_READ_MAX_CONCURRENCY}
                step={1}
                value={readConcurrency}
                onChange={(e) => {
                  const v = Number(e.currentTarget.value);
                  setReadConcurrency(v);
                  setReadMaxConcurrency(v);
                }}
                className="h-6 w-full accent-accent"
              />
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <div>{MIN_READ_MAX_CONCURRENCY}</div>
                <div>{MAX_READ_MAX_CONCURRENCY}</div>
              </div>
              <div className="text-xs text-zinc-500">
                先加载屏幕内的图片，再逐步增加到这个上限。若阅读时卡顿，可调低并发数。
              </div>
              <button
                type="button"
                className="h-10 rounded-pill bg-accent/10 text-accent px-3.5 text-[13px] hover:bg-zinc-50"
                onClick={() => {
                  setReadConcurrency(DEFAULT_READ_MAX_CONCURRENCY);
                  setReadMaxConcurrency(DEFAULT_READ_MAX_CONCURRENCY);
                }}
              >
                恢复默认（{DEFAULT_READ_MAX_CONCURRENCY}）
              </button>
            </div>
          </div>

        </>
      )}
      {/* Keep the draft and pending test alive when navigating between categories. */}
      <div hidden={category !== "network"} className="space-y-4 pb-[var(--jm-keyboard-height)]">
        <ProxySettings onSaved={setSavedProxy} />
        <div className="rounded-[18px] bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-medium text-zinc-900">JM API 域名</div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="h-10 rounded-xl bg-zinc-100 px-3 text-xs text-zinc-700 hover:bg-zinc-50 disabled:opacity-60"
                disabled={apiDomainRefreshing}
                onClick={() => void refreshApiDomainList()}
              >
                {apiDomainRefreshing ? (
                  <span className="flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    更新中...
                  </span>
                ) : (
                  <span className="flex items-center gap-1">
                    <RefreshCw className="h-3 w-3" />
                    更新列表
                  </span>
                )}
              </button>
              <button
                type="button"
                className="h-10 rounded-xl bg-zinc-100 px-3 text-xs text-zinc-700 hover:bg-zinc-50 disabled:opacity-60"
                disabled={apiLatencyLoading || apiDomainRefreshing || apiBaseList.length === 0}
                onClick={() => void speedTestApiDomainList()}
              >
                {apiLatencyLoading ? (
                  <span className="flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    测速中...
                  </span>
                ) : (
                  "测速"
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_70px] items-center gap-x-4 gap-y-2 text-xs">
            <div className="text-zinc-600">域名</div>
            <div className="text-center text-zinc-600">上次测速</div>
            {apiBaseList.length ? (
              apiBaseList.map((base) => {
                const active = apiBase && base === apiBase;
                const latency = apiLatency[base];
                const switching = apiBaseSwitching === base;
                return (
                  <div key={base} className="contents">
                    <button
                      type="button"
                      disabled={active || apiDomainRefreshing || apiBaseSwitching != null}
                      onClick={() => void selectApiBase(base)}
                      className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-zinc-50 disabled:opacity-60 ${
                        active ? "text-emerald-600" : "text-zinc-700"
                      }`}
                      title={base}
                    >
                      {active ? (
                        <Check className="h-3 w-3 shrink-0" />
                      ) : (
                        <span className="h-3 w-3 shrink-0 rounded-full border border-zinc-300" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{base}</span>
                      {switching ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" /> : null}
                      {active ? <span className="shrink-0 text-[10px]">当前</span> : null}
                    </button>
                    <div
                      className={`text-center ${
                        latency ? (latency.ok ? "text-zinc-600" : "text-red-600") : "text-zinc-400"
                      }`}
                      title={latency?.text ?? ""}
                    >
                      {latency?.text ?? "—"}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="col-span-2 text-center text-xs text-zinc-500">暂无可用域名</div>
            )}
          </div>

          <div className="mt-2 text-xs text-zinc-500">选择 JM 优先域名，失败时自动切换。此设置不改变 A站的视频线路。</div>
        </div>
      </div>
      {category === "storage" && (
        <>
          <div className="rounded-[18px] bg-surface p-4">
            <div className="mb-3 text-sm font-medium text-zinc-900">缓存状态</div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="h-10 rounded-xl bg-zinc-100 px-3 text-sm hover:bg-zinc-50 disabled:opacity-60"
                onClick={() => void refreshCacheStats()}
                disabled={cacheRefreshing || cacheCleaning}
              >
                手动刷新
              </button>
              <button
                type="button"
                className="h-10 rounded-xl bg-zinc-100 px-3 text-sm hover:bg-zinc-50 disabled:opacity-60"
                onClick={() => setCacheDetailOpen((v) => !v)}
                disabled={cacheRefreshing || cacheCleaning}
              >
                {cacheDetailOpen ? "收起详情" : "缓存详情"}
              </button>
              <div className="relative flex items-center gap-1" ref={cacheTipRef}>
                <button
                  type="button"
                  className="h-10 rounded-xl bg-zinc-100 px-3 text-sm text-red-600 hover:bg-zinc-50 disabled:opacity-60"
                  onClick={() => setConfirmation("cleanup")}
                  disabled={cacheRefreshing || cacheCleaning}
                >
                  清除缓存
                </button>
                <button
                  type="button"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-50"
                  onClick={() => setCacheTipOpen((v) => !v)}
                  aria-label="查看缓存清理策略"
                >
                  <HelpCircle className="h-4 w-4" />
                </button>
                {cacheTipOpen ? (
                  <div className="glass absolute right-0 top-9 z-10 w-[min(320px,90vw)] break-words rounded-xl p-2 text-xs text-zinc-700 md:w-64">
                     点击「清除缓存」将删除全部阅读缓存。每次清理仅删除阅读缓存目录下的内容。
                  </div>
                ) : null}
              </div>
              {cacheRefreshing ? <div className="text-xs text-zinc-500">正在计算...</div> : null}
              {cacheCleaning ? <div className="text-xs text-zinc-500">正在清理...</div> : null}
            </div>
            {cacheError ? (
              <div className="text-sm text-red-600">读取失败：{cacheError}</div>
            ) : cacheStats ? (
              <div className="space-y-1 text-sm text-zinc-700">
                <div>阅读缓存：{formatBytes(cacheStats.totalBytes)}</div>
                <div>
                  文件数：{cacheStats.totalFiles} · 漫画数：{cacheStats.totalComics}
                </div>
                <div>计算耗时：{cacheStats.elapsedMs ? `${cacheStats.elapsedMs} ms` : "—"}</div>
                <div className="text-xs text-zinc-500">
                  更新于：{cacheStats.updatedAt ? new Date(cacheStats.updatedAt).toLocaleString() : "—"}
                </div>
              </div>
            ) : (
              <div className="text-sm text-zinc-500">加载中…</div>
            )}
            {cacheDetailOpen ? (
              <div className="mt-3 overflow-hidden rounded-md border border-zinc-200">
                {cacheItems.length === 0 ? (
                  <div className="p-3 text-sm text-zinc-500">暂无阅读缓存条目</div>
                ) : (
                  <div className="max-h-80 overflow-auto divide-y divide-zinc-100">
                    {cacheItems.map((item) => (
                      <div key={item.aid} className="flex items-center gap-3 px-3 py-2 text-sm">
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-zinc-900">#{item.aid}</div>
                          <div className="truncate text-xs text-zinc-500">
                            {formatBytes(item.bytes)} · {item.files} 个文件
                            {item.newestMs ? ` · 最近 ${new Date(item.newestMs).toLocaleString()}` : ""}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 text-xs text-red-600 hover:bg-zinc-50 disabled:opacity-60"
                          onClick={() => void removeCacheItem(item.aid)}
                          disabled={Boolean(cacheItemDeleting[item.aid]) || cacheRefreshing || cacheCleaning}
                        >
                          {cacheItemDeleting[item.aid] ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                          删除
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>

          <div className="rounded-[18px] bg-surface p-4">
            <div className="mb-3 text-sm font-medium text-zinc-900">阅读进度备份</div>
            <div className="space-y-2 text-xs text-zinc-600">
              <div>导出/导入的是 read-progress.sled 目录的压缩包。</div>
              <div>导入后建议重启应用生效。</div>
            </div>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                className="h-10 rounded-pill bg-accent/10 text-accent px-3.5 text-[13px] hover:bg-zinc-50"
                onClick={() => {
                  void (async () => {
                    try {
                      const { invoke } = await import("@tauri-apps/api/core");
                      const res = await invoke<{ path: string }>("api_read_progress_export", {
                        path: null,
                      });
                      showToast({ ok: true, text: `已导出：${res.path}` });
                    } catch (e) {
                      const msg = e instanceof Error ? e.message : String(e);
                      showToast({ ok: false, text: `导出失败：${msg}` });
                    }
                  })();
                }}
              >
                导出
              </button>
              <button
                type="button"
                className="h-10 rounded-pill bg-accent/10 text-accent px-3.5 text-[13px] hover:bg-zinc-50"
                onClick={() => {
                  void (async () => {
                    try {
                      const { invoke } = await import("@tauri-apps/api/core");
                      const path = window.prompt("导入路径（zip 包）");
                      if (!path || !path.trim()) {
                        showToast({ ok: false, text: "导入路径不能为空" });
                        return;
                      }
                      await invoke("api_read_progress_import", {
                        path: path.trim(),
                      });
                      showToast({ ok: true, text: "已导入，请重启应用生效" });
                    } catch (e) {
                      const msg = e instanceof Error ? e.message : String(e);
                      showToast({ ok: false, text: `导入失败：${msg}` });
                    }
                  })();
                }}
              >
                导入
              </button>
            </div>
          </div>

        </>
      )}
      {(!category || category === "about") && (
        <button type="button" className="flex items-center justify-between rounded-[18px] bg-surface px-4 py-3 text-sm font-medium hover:bg-zinc-50"
          onClick={() => void openUrl("https://github.com/qingqian-qing/jmA").catch(() =>
            showToast({ ok: false, text: "无法打开开源仓库" }))}>
          开源代码 · GPL-3.0<span className="text-xs text-zinc-500" aria-hidden>GitHub ↗</span>
        </button>
      )}
      {category === "about" && (appVersion ? (
        <div className="rounded-[18px] bg-surface p-4">
          <div className="mb-3 text-sm font-medium text-zinc-900">关于</div>
          <div className="text-sm text-zinc-700">
            版本：{appVersion}（{isDevBuild ? "dev" : "release"}）
          </div>
          {updateInfo?.currentTag ? (
            <div className="mt-1 text-xs text-zinc-500">构建：{updateInfo.currentTag}</div>
          ) : null}

          {isDevBuild ? (
            <div className="mt-2 text-xs text-zinc-500">开发模式不检查更新</div>
          ) : (
            <div className="mt-3 rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600">
              <div>最新版本：{updateInfo?.latestTag ?? "—"}</div>
              <div>
                状态：
                {updateInfo
                  ? updateInfo.hasUpdate
                    ? "发现新版本"
                    : "已是最新"
                  : "—"}
              </div>
              <div>
                更新包：
                {updateInfo
                  ? updateInfo.asset
                    ? `${updateInfo.asset.name}（${formatBytes(updateInfo.asset.size)}）`
                    : "当前平台暂无自动更新包"
                  : "—"}
              </div>
              {updateLoading ? <div className="mt-1 text-xs text-zinc-500">正在检查...</div> : null}
              {updateDownloading ? (
                <div className="mt-1 text-xs text-zinc-500">
                  正在下载...
                  {typeof updateDownloadProgress === "number" ? ` ${updateDownloadProgress}%` : ""}
                </div>
              ) : null}
              {updateDownloading && typeof updateDownloadProgress === "number" ? (
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-zinc-200">
                  <div
                    className="h-full rounded bg-emerald-500 transition-all"
                    style={{ width: `${Math.max(0, Math.min(100, updateDownloadProgress))}%` }}
                  />
                </div>
              ) : null}
              {updateError ? (
                <div className="mt-1 text-xs text-red-600">检查失败：{updateError}</div>
              ) : null}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="h-10 rounded-xl bg-zinc-100 px-3 text-xs text-zinc-900 hover:bg-zinc-50 disabled:opacity-60"
                  onClick={() => void checkUpdate()}
                  disabled={updateLoading}
                >
                  检查更新
                </button>
                {updateInfo?.hasUpdate && updateInfo.asset ? (
                  <button
                    type="button"
                    className="h-10 rounded-xl bg-zinc-100 px-3 text-xs text-zinc-900 hover:bg-zinc-50 disabled:opacity-60"
                    onClick={() => void downloadUpdate()}
                    disabled={updateDownloading}
                  >
                    自动更新
                  </button>
                ) : null}
                <button
                  type="button"
                  className="h-10 rounded-xl bg-zinc-100 px-3 text-xs text-zinc-900 hover:bg-zinc-50"
                  onClick={() =>
                    openUrl("https://github.com/qingqian-qing/jmA/releases")
                  }
                >
                  打开发布页
                </button>
              </div>
            </div>
          )}
        </div>
      ) : <div className="rounded-[18px] bg-surface p-4 text-sm text-zinc-600">无法读取应用版本。</div>)}
      <ConfirmDialog open={confirmation !== null} danger
        title={confirmation === "logout" ? "退出 JM 登录？" : "清除全部阅读缓存？"}
        description={confirmation === "logout" ? "退出后需要重新登录 JM。" : "已缓存的漫画图片将被删除，下次阅读时需要重新下载。"}
        confirmLabel={confirmation === "logout" ? "退出登录" : "清除缓存"}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => {
          setConfirmation(null);
          if (confirmation === "logout") props.onLogout();
          else if (confirmation === "cleanup") void cleanupCache();
        }} />
    </div>
  );
}
