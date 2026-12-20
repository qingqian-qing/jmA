import { useCallback, useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import {
  Download,
  LoaderCircle,
  Maximize,
  Minimize,
  Pause,
  Play,
  Repeat,
  RotateCw,
  Volume2,
  VolumeX,
} from "lucide-react";

import { registerBackHandler, setImmersive, setKeepScreenOn, setLandscape, shellBridge } from "../platform/shell";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getPlayerPrefs } from "../settings/player";

type QualityOption = { index: number; label: string };

type AcfanVideoPlayerProps = {
  src: string | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onAutoRetry?: () => void;
  episodes?: ReadonlyArray<{ id: string; title: string }>;
  onSelectEpisode?: (id: string) => void;
  poster?: string;
  title?: string;
  mediaKey?: string;
  onDownload?: () => void;
  downloading?: boolean;
};

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

let nextSession = 0;
let fullscreenEpisode: { key: string; expires: number } | undefined;
type VideoWindow = Window & {
  __jmVideoError?: (id: number, message: string) => void;
  __jmVideoEpisode?: (id: number, key: string, fullscreen: boolean) => void;
  __jmVideoScroll?: (id: number, delta: number) => void;
};

export default function AcfanVideoPlayer(props: AcfanVideoPlayerProps) {
  const shell = shellBridge();
  const [web, setWeb] = useState(false);
  if (web || !shell?.openVideo || !shell.positionVideo || !shell.closeVideo) {
    return <WebPlayer {...props} />;
  }
  return <NativePlayer {...props} useWeb={() => setWeb(true)} />;
}

function NativePlayer(props: AcfanVideoPlayerProps & { useWeb: () => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const [failure, setFailure] = useState("");
  const { src, loading, error, title, mediaKey } = props;
  const retried = useRef(false);
  const retry = useRef(props.onRetry);
  retry.current = props.onAutoRetry ?? props.onRetry;
  const select = useRef(props.onSelectEpisode);
  select.current = props.onSelectEpisode;
  const episodes = JSON.stringify(props.onSelectEpisode ? props.episodes?.map(({ id, title }) => ({ id, title })) ?? [] : []);
  useEffect(() => { retried.current = false; }, [mediaKey]);
  useEffect(() => {
    setFailure("");
    const node = frame.current;
    const shell = shellBridge();
    if (!src || loading || error || !node || !shell) return;
    const id = ++nextSession;
    const win = window as VideoWindow;
    let raf = 0;
    let stopped = false;
    const report = (session: number, message: string) => {
      if (stopped || session !== id) return;
      if (!retried.current && retry.current && /授权失效|首帧加载超时|HTTP 50[234]|NETWORK_CONNECTION/.test(message)) {
        retried.current = true;
        retry.current();
        return;
      }
      setFailure(message);
    };
    win.__jmVideoError = report;
    const choose = (session: number, key: string, fullscreen: boolean) => {
      if (stopped || session !== id || key === mediaKey || !select.current) return;
      fullscreenEpisode = fullscreen ? { key, expires: Date.now() + 30000 } : undefined;
      select.current(key);
    };
    win.__jmVideoEpisode = choose;
    const scroll = (session: number, delta: number) => {
      if (stopped || session !== id || !Number.isFinite(delta)) return;
      let parent = node.parentElement;
      while (parent) {
        if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(window.getComputedStyle(parent).overflowY)) {
          parent.scrollTop += delta;
          return;
        }
        parent = parent.parentElement;
      }
      window.scrollBy(0, delta);
    };
    win.__jmVideoScroll = scroll;
    const position = () => {
      raf = 0;
      if (stopped) return;
      const { left, top, width, height } = node.getBoundingClientRect();
      const px = (v: number) => Math.round(v * window.devicePixelRatio);
      // Hide the native surface behind web dialogs instead of covering them.
      const hidden = document.hidden || document.querySelector('[role="dialog"],dialog[open]');
      shell.positionVideo?.(id, px(left), px(top), hidden ? 0 : px(width), px(height));
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(position); };
    const resize = new ResizeObserver(schedule);
    const overlays = new MutationObserver(schedule);
    resize.observe(node);
    overlays.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    document.addEventListener("visibilitychange", schedule);
    void (async () => {
      try {
        const cfg = isTauri() ? await invoke<{ socksProxy?: string }>("api_config_get") : null;
        if (stopped) return;
        const fullscreen = !!fullscreenEpisode && fullscreenEpisode.key === mediaKey && fullscreenEpisode.expires > Date.now();
        fullscreenEpisode = undefined;
        const options = JSON.stringify({ ...getPlayerPrefs(), mediaKey, fullscreen, episodes: JSON.parse(episodes),
          scope: window.location.href.includes("/video/community/") ? "post" : "video" });
        shell.openVideo?.(id, src, cfg?.socksProxy || "", title || "", options);
        position();
      } catch {
        if (stopped) return;
        shell.closeVideo?.(id);
        setFailure("启动失败，请检查网络代理设置");
      }
    })();
    return () => {
      stopped = true;
      if (win.__jmVideoError === report) delete win.__jmVideoError;
      if (win.__jmVideoEpisode === choose) delete win.__jmVideoEpisode;
      if (win.__jmVideoScroll === scroll) delete win.__jmVideoScroll;
      resize.disconnect();
      overlays.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("visibilitychange", schedule);
      shell.closeVideo?.(id);
    };
  }, [src, loading, error, title, mediaKey, episodes]);

  return (
    <div ref={frame} className="grid aspect-video w-full place-items-center bg-black px-4 text-center text-xs text-white">
      {error || failure ? (
        <div role="alert">
          <p className="break-words">{error || failure}</p>
          <div className="mt-3 flex justify-center gap-3">
            {props.onRetry && <button className="rounded-full bg-white/20 px-4 py-2" onClick={props.onRetry}>重新获取地址</button>}
            {failure && src && <button className="rounded-full bg-white/20 px-4 py-2" onClick={props.useWeb}>网页播放（不走应用代理）</button>}
          </div>
        </div>
      ) : <div role="status" className="flex items-center gap-2 text-white/80"><LoaderCircle className="size-4 animate-spin" />{loading ? "获取播放地址" : "准备播放"}</div>}
    </div>
  );
}

function WebPlayer(props: AcfanVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ distance: number; scale: number } | null>(null);
  const panRef = useRef<{ x: number; y: number } | null>(null);
  const panStartPointer = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef(0);
  const mediaKeyRef = useRef(props.mediaKey);
  const positionRef = useRef(0);

  const [playerError, setPlayerError] = useState<string | null>(null);
  const [buffering, setBuffering] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [quality, setQuality] = useState(-1);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const error = props.error ?? playerError;

  const resetZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    pointers.current.clear();
    pinchRef.current = null;
    panRef.current = null;
  }, []);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setControlsVisible(false);
        setSpeedOpen(false);
        setQualityOpen(false);
      }
    }, 3200);
  }, []);

  useEffect(() => {
    return () => window.clearTimeout(hideTimer.current);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onPlay = () => {
      setPlaying(true);
      setKeepScreenOn(true);
      revealControls();
    };
    const onPause = () => {
      setPlaying(false);
      setKeepScreenOn(false);
      setControlsVisible(true);
      window.clearTimeout(hideTimer.current);
    };
    const onTime = () => {
      setCurrentTime(video.currentTime);
      if (video.currentTime > 0) positionRef.current = video.currentTime;
    };
    const onDuration = () => setDuration(Number.isFinite(video.duration) ? video.duration : 0);
    const onProgress = () => {
      try {
        if (video.buffered.length) {
          setBuffered(video.buffered.end(video.buffered.length - 1));
        }
      } catch {
        // ignore
      }
    };
    const onWaiting = () => setBuffering(true);
    const onReady = () => setBuffering(false);
    const onVolume = () => setMuted(video.muted);
    const onEnded = () => {
      setPlaying(false);
      setKeepScreenOn(false);
      setControlsVisible(true);
    };
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("durationchange", onDuration);
    video.addEventListener("loadedmetadata", onDuration);
    video.addEventListener("progress", onProgress);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("canplay", onReady);
    video.addEventListener("playing", onReady);
    video.addEventListener("volumechange", onVolume);
    video.addEventListener("ended", onEnded);
    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("durationchange", onDuration);
      video.removeEventListener("loadedmetadata", onDuration);
      video.removeEventListener("progress", onProgress);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("canplay", onReady);
      video.removeEventListener("playing", onReady);
      video.removeEventListener("volumechange", onVolume);
      video.removeEventListener("ended", onEnded);
    };
  }, [revealControls]);

  useEffect(() => {
    const video = videoRef.current;
    setPlayerError(null);
    setBuffering(false);
    setQualities([]);
    setQuality(-1);
    resetZoom();
    if (mediaKeyRef.current !== props.mediaKey) {
      mediaKeyRef.current = props.mediaKey;
      positionRef.current = 0;
      setCurrentTime(0);
    }
    if (!video || !props.src) return;
    const src = props.src;
    let hls: Hls | null = null;
    let timer: number | undefined;
    let native = false;
    let recovered = false;
    let retriedNetwork = false;
    let stopped = false;
    const canNative = !!video.canPlayType("application/vnd.apple.mpegurl");
    const ready = () => {
      window.clearTimeout(timer);
      setBuffering(false);
    };
    const fail = (message: string) => {
      stopped = true;
      ready();
      hls?.destroy();
      hls = null;
      hlsRef.current = null;
      video.pause();
      setPlayerError(message);
    };
    const play = () => {
      if (!stopped) {
        void video.play().catch(() => {
          // Android WebView may require a user gesture on first load.
          if (!stopped && video.paused) setControlsVisible(true);
        });
      }
    };
    const wait = () => {
      if (stopped) return;
      setBuffering(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (video.readyState >= 3) ready();
        else fallback();
      }, 22000);
    };
    const nativeError = () => {
      if (!stopped && native && video.error) fail("原生播放失败，请切换线路或重试");
    };
    const fallback = () => {
      if (stopped) return;
      if (native || !canNative) return fail("播放失败，请切换线路或重试");
      hls?.destroy();
      hls = null;
      hlsRef.current = null;
      native = true;
      setQualities([]);
      wait();
      video.src = src;
      play();
    };
    const restore = () => {
      if (positionRef.current > 0 && positionRef.current < video.duration - 1) {
        try {
          video.currentTime = positionRef.current;
        } catch {
          // ignore
        }
      }
    };
    video.addEventListener("loadedmetadata", restore);
    video.addEventListener("error", nativeError);
    video.muted = muted;
    video.playbackRate = speed;
    wait();

    if (Hls.isSupported()) {
      const engine = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        startPosition: positionRef.current || -1,
        maxBufferLength: 60,
        maxMaxBufferLength: 120,
        backBufferLength: 30,
        capLevelToPlayerSize: true,
        abrEwmaDefaultEstimate: 1_000_000,
        fragLoadingMaxRetry: 4,
        manifestLoadingMaxRetry: 3,
        levelLoadingMaxRetry: 3,
        fragLoadingRetryDelay: 500,
        maxFragLookUpTolerance: 0.25,
        debug: false,
      });
      hls = engine;
      hlsRef.current = engine;
      engine.on(Hls.Events.MEDIA_ATTACHED, () => {
        engine.loadSource(src);
      });
      engine.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        const levels: QualityOption[] = data.levels
          .map((level, index) => ({
            index,
            label: level.height ? `${level.height}p` : `${Math.round(level.bitrate / 1000)}k`,
          }))
          .filter((item, index, list) => list.findIndex((other) => other.label === item.label) === index);
        setQualities(levels);
        play();
      });
      engine.on(Hls.Events.LEVEL_SWITCHED, (_event, _data) => {
        setQuality(engine.currentLevel);
      });
      engine.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal || stopped || native) return;
        const status = data.response?.code;
        if (status === 401 || status === 403) {
          fail("播放授权无效或已过期，请切换线路或重试");
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
          recovered = true;
          wait();
          engine.recoverMediaError();
          return;
        }
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !retriedNetwork) {
          retriedNetwork = true;
          wait();
          engine.startLoad();
          return;
        }
        fallback();
      });
      engine.attachMedia(video);
    } else if (canNative) {
      fallback();
    } else {
      fail("当前设备不支持 HLS 播放");
    }

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      video.removeEventListener("loadedmetadata", restore);
      video.removeEventListener("error", nativeError);
      hls?.destroy();
      if (hlsRef.current === hls) hlsRef.current = null;
      video.removeAttribute("src");
      video.load();
    };
    // Reattach only when the signed source changes. Playback options are
    // applied separately so changing speed/volume never reloads the stream.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.src, props.mediaKey]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = muted;
  }, [muted]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.loop = loop;
  }, [loop]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
    revealControls();
  }, [revealControls]);

  const seekTo = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = value;
    setCurrentTime(value);
    positionRef.current = value;
    revealControls();
  };

  const enterFullscreen = useCallback(async () => {
    const container = containerRef.current;
    const video = videoRef.current;
    if (!container || !video) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
      return;
    }
    const nativeVideo = video as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
    try {
      if (container.requestFullscreen) {
        await container.requestFullscreen();
        setFullscreen(true);
      } else if (nativeVideo.webkitEnterFullscreen) {
        nativeVideo.webkitEnterFullscreen();
        setFullscreen(true);
      } else {
        setFullscreen(true);
      }
    } catch {
      // CSS fullscreen still fills the WebView when the API is unavailable.
      setFullscreen(true);
    }
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      await orientation.lock?.("landscape");
    } catch {
      // Orientation lock is optional.
    }
    setImmersive(true);
    setLandscape(true);
    revealControls();
  }, [revealControls]);

  const exitFullscreen = useCallback(async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    }
    setFullscreen(false);
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        unlock?: () => void;
      };
      orientation.unlock?.();
    } catch {
      // ignore
    }
    setImmersive(false);
    setLandscape(false);
    resetZoom();
    revealControls();
  }, [resetZoom, revealControls]);

  useEffect(() => {
    const onChange = () => {
      const active = Boolean(document.fullscreenElement);
      setFullscreen(active);
      if (active) {
        setLandscape(true);
      } else {
        setImmersive(false);
        setLandscape(false);
        resetZoom();
        try {
          const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
          orientation.unlock?.();
        } catch {
          // ignore
        }
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [resetZoom]);

  useEffect(() => {
    return () => {
      setKeepScreenOn(false);
      setImmersive(false);
      setLandscape(false);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    return registerBackHandler(() => {
      if (fullscreen) {
        void exitFullscreen();
        return true;
      }
      if (zoom > 1) {
        resetZoom();
        return true;
      }
      return false;
    });
  }, [exitFullscreen, fullscreen, resetZoom, zoom]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button,input")) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchRef.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), scale: zoom };
      panRef.current = null;
    } else if (pointers.current.size === 1) {
      panRef.current = { x: pan.x, y: pan.y };
      panStartPointer.current = { x: event.clientX, y: event.clientY };
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2 && pinchRef.current) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const next = Math.min(2.5, Math.max(1, pinchRef.current.scale * (distance / Math.max(1, pinchRef.current.distance))));
      setZoom(next);
      if (next === 1) setPan({ x: 0, y: 0 });
      return;
    }
    if (pointers.current.size === 1 && panRef.current && panStartPointer.current && zoom > 1) {
      const start = panRef.current;
      const pointerStart = panStartPointer.current;
      const container = containerRef.current;
      const maxX = container ? (container.clientWidth * (zoom - 1)) / 2 : 0;
      const maxY = container ? (container.clientHeight * (zoom - 1)) / 2 : 0;
      setPan({
        x: Math.min(maxX, Math.max(-maxX, start.x + (event.clientX - pointerStart.x))),
        y: Math.min(maxY, Math.max(-maxY, start.y + (event.clientY - pointerStart.y))),
      });
    }
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const wasPinch = pinchRef.current !== null;
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinchRef.current = null;
    if (pointers.current.size === 0) {
      panStartPointer.current = null;
      panRef.current = null;
    }
    if (wasPinch) {
      lastTapRef.current = 0;
      return;
    }
    const now = Date.now();
    if (event.pointerType !== "mouse" && now - lastTapRef.current < 280 && zoom === 1) {
      setZoom(2);
      lastTapRef.current = 0;
    } else if (event.pointerType !== "mouse" && now - lastTapRef.current < 280 && zoom > 1) {
      resetZoom();
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  const toggleFullscreen = () => {
    if (fullscreen) void exitFullscreen();
    else void enterFullscreen();
  };

  const setQualityLevel = (index: number) => {
    const engine = hlsRef.current;
    if (engine) engine.currentLevel = index;
    setQuality(index);
    setQualityOpen(false);
    revealControls();
  };

  const currentQualityLabel =
    quality >= 0 ? qualities.find((item) => item.index === quality)?.label ?? "自动" : "自动";

  return (
    <div
      ref={containerRef}
      className={[
        "group relative touch-none overflow-hidden bg-black select-none",
        fullscreen
          ? "fixed inset-0 z-[100] h-[100dvh] w-full rounded-none"
          : "aspect-video w-full rounded-xl",
      ].join(" ")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={(event) => {
        if (pointers.current.has(event.pointerId)) onPointerUp(event);
      }}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("button,input")) return;
        revealControls();
      }}
    >
      <video
        ref={videoRef}
        poster={props.poster}
        className="h-full w-full bg-black object-contain"
        style={zoom > 1 ? { transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` } : undefined}
        playsInline
        preload="auto"
        onClick={(event) => {
          event.stopPropagation();
          revealControls();
        }}
      />

      {/* Compact translucent top bar. */}
      <div
        className={`absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3 transition-all duration-200 ${
          controlsVisible || !playing || error
            ? "translate-y-0 opacity-100"
            : "pointer-events-none -translate-y-2 opacity-0"
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-white/10 bg-black/30 px-3 py-2 text-white backdrop-blur-md">
          <div className="min-w-0 flex-1 truncate text-[12px] font-medium text-white/95">
            {props.title ?? ""}
          </div>
          <div className="relative flex-none">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setSpeedOpen((open) => !open);
                setQualityOpen(false);
              }}
              className="rounded-[10px] border border-white/10 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/90 hover:bg-white/20"
            >
              {speed}x
            </button>
            {speedOpen ? (
              <div className="absolute right-0 top-9 z-20 w-20 overflow-hidden rounded-xl border border-white/10 bg-zinc-900/95 py-1 text-[11px] shadow-xl backdrop-blur-md">
                {SPEEDS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setSpeed(item);
                      setSpeedOpen(false);
                      revealControls();
                    }}
                    className={`block w-full px-3 py-1.5 text-left hover:bg-white/10 ${
                      speed === item ? "font-semibold text-accent" : "text-white"
                    }`}
                  >
                    {item}x
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            aria-label={muted ? "取消静音" : "静音"}
            onClick={(event) => {
              event.stopPropagation();
              setMuted((value) => !value);
            }}
            className="inline-flex h-7 w-7 flex-none items-center justify-center rounded-[10px] text-white/80 hover:bg-white/10"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          {props.onDownload ? (
            <button
              type="button"
              aria-label="下载视频"
              title="下载视频"
              disabled={props.downloading || !props.src}
              onClick={(event) => {
                event.stopPropagation();
                props.onDownload?.();
              }}
              className="inline-flex h-7 w-7 flex-none items-center justify-center rounded-[10px] text-white/85 hover:bg-white/10 disabled:opacity-50"
            >
              {props.downloading ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
            </button>
          ) : null}
          {zoom > 1 ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                resetZoom();
              }}
              className="rounded-[10px] border border-white/10 bg-white/10 px-2 py-1 text-[10px] text-white/85"
            >
              还原
            </button>
          ) : null}
        </div>
      </div>

      {/* Center play state. */}
      {buffering && !props.loading && !error ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="flex flex-col items-center gap-1">
            <LoaderCircle className="size-5 animate-spin text-white" />
            <span className="text-[11px] text-white/75">正在缓冲…</span>
          </div>
        </div>
      ) : null}

      {!props.loading && !buffering && !error && props.src ? (
        <button
          type="button"
          aria-label={playing ? "暂停" : "播放"}
          onClick={(event) => {
            event.stopPropagation();
            togglePlay();
          }}
          className={[
            "absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-white transition-all duration-200",
            playing && !controlsVisible ? "hidden" : "inline-flex",
            playing
              ? "h-12 w-12 bg-black/35 backdrop-blur-sm hover:bg-black/55"
              : "h-[84px] w-[84px] bg-accent/90 shadow-xl hover:bg-accent",
          ].join(" ")}
        >
          {playing ? (
            <Pause className="h-6 w-6" />
          ) : (
            <Play className="h-10 w-10 translate-x-0.5 fill-current" />
          )}
        </button>
      ) : null}

      {/* Frosted bottom bar: progress, time, loop, quality, fullscreen. */}
      <div
        className={`absolute inset-x-0 bottom-0 p-3 transition-all duration-200 ${
          controlsVisible || !playing || error
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-2 opacity-0"
        }`}
      >
        <div className="rounded-[18px] border border-white/10 bg-black/30 px-4 py-3 text-white backdrop-blur-md">
          <div className="relative">
            <div className="absolute left-0 top-1/2 h-1 w-full -translate-y-1/2 rounded-full bg-white/20">
              <div
                className="h-full rounded-full bg-white/45"
                style={{ width: `${duration ? Math.min(100, (buffered / duration) * 100) : 0}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-accent"
                style={{ width: `${duration ? Math.min(100, (currentTime / duration) * 100) : 0}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={Math.min(currentTime, duration || 0)}
              onChange={(event) => seekTo(Number(event.target.value))}
              aria-label="播放进度"
              className="relative z-10 h-6 w-full cursor-pointer appearance-none bg-transparent accent-white"
            />
          </div>
          <div className="mt-1 flex items-center gap-2">
            <span className="flex-none text-[11px] tabular-nums text-white/85">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
            <span className="min-w-0 flex-1" />
            <button
              type="button"
              aria-label={loop ? "关闭循环播放" : "循环播放"}
              onClick={(event) => {
                event.stopPropagation();
                setLoop((value) => !value);
                revealControls();
              }}
              className={`inline-flex h-8 w-8 flex-none items-center justify-center rounded-[10px] hover:bg-white/10 ${
                loop ? "text-accent" : "text-white/85"
              }`}
            >
              <Repeat className="h-4 w-4" />
            </button>
            {qualities.length > 1 ? (
              <div className="relative flex-none">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setQualityOpen((open) => !open);
                    setSpeedOpen(false);
                  }}
                  className="rounded-[10px] px-2 py-1 text-[11px] font-medium text-white/80 hover:bg-white/10"
                >
                  {currentQualityLabel}
                </button>
                {qualityOpen ? (
                  <div className="absolute bottom-9 right-0 z-20 w-24 overflow-hidden rounded-xl border border-white/10 bg-zinc-900/95 py-1 text-[11px] shadow-xl backdrop-blur-md">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setQualityLevel(-1);
                      }}
                      className={`block w-full px-3 py-1.5 text-left hover:bg-white/10 ${
                        quality < 0 ? "font-semibold text-accent" : "text-white"
                      }`}
                    >
                      自动
                    </button>
                    {qualities.map((item) => (
                      <button
                        key={item.index}
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setQualityLevel(item.index);
                        }}
                        className={`block w-full px-3 py-1.5 text-left hover:bg-white/10 ${
                          quality === item.index ? "font-semibold text-accent" : "text-white"
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            <button
              type="button"
              aria-label={fullscreen ? "退出全屏" : "全屏"}
              onClick={(event) => {
                event.stopPropagation();
                toggleFullscreen();
              }}
              className="inline-flex h-8 w-8 flex-none items-center justify-center rounded-[10px] text-white/85 hover:bg-white/10"
            >
              {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      {props.loading || error ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/75 px-4 text-center text-white">
          {props.loading ? (
            <>
              <LoaderCircle className="size-5 animate-spin text-white" />
              <span className="text-xs">正在获取播放地址…</span>
            </>
          ) : (
            <div className="rounded-3xl border border-white/10 bg-zinc-900/90 px-7 py-6 shadow-2xl backdrop-blur-md">
              <div className="text-sm font-semibold">视频加载失败</div>
              <div className="mt-2 max-w-[260px] break-words text-xs leading-5 text-white/70">
                {error}
              </div>
              {props.onRetry ? (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onRetry?.();
                  }}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-pill bg-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/25"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  点击重试
                </button>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
