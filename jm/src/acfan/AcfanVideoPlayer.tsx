import { useCallback, useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { LoaderCircle, Minimize, RotateCw, Unlock } from "lucide-react";

import { registerBackHandler, setImmersive, setKeepScreenOn, setLandscape, shellBridge } from "../platform/shell";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getPlayerPrefs, savePlayerPrefs } from "../settings/player";
import GestureIndicator from "./player/GestureIndicator";
import OptionsMenu, { type AspectMode } from "./player/OptionsMenu";
import PlayerControllerBar from "./player/PlayerControllerBar";
import PlayerTopBar from "./player/PlayerTopBar";
import SpeedPopup from "./player/SpeedPopup";
import { clamp, cx } from "./player/format";
import usePlayerDark from "./player/usePlayerDark";
import { usePlayerGestures } from "./player/usePlayerGestures";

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
  /** Called by the top bar's back button while not in fullscreen. */
  onBack?: () => void;
};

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
      if (!retried.current && retry.current && /授权失效|首帧加载超时|分片缓冲超时|HTTP (?:408|50[234])|NETWORK_CONNECTION/.test(message)) {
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
  const mediaKeyRef = useRef(props.mediaKey);
  const positionRef = useRef(0);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const speedRef = useRef(1);

  const dark = usePlayerDark();
  const [prefs] = useState(getPlayerPrefs);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [buffering, setBuffering] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [brightness, setBrightness] = useState(1);
  const [speed, setSpeed] = useState(prefs.speed);
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [quality, setQuality] = useState(-1);
  const [aspect, setAspect] = useState<AspectMode>(prefs.resizeMode);
  const [fullscreen, setFullscreen] = useState(false);
  const [visible, setVisible] = useState(true);
  const [revealTick, setRevealTick] = useState(0);
  const [locked, setLocked] = useState(false);
  const [menu, setMenu] = useState<"options" | "speed" | null>(null);
  const [scrubbing, setScrubbing] = useState(false);

  const error = props.error ?? playerError;

  const reveal = useCallback(() => {
    setVisible(true);
    setRevealTick((tick) => tick + 1);
  }, []);

  const toggleVisible = useCallback(() => {
    setVisible((value) => !value);
    setRevealTick((tick) => tick + 1);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onPlay = () => {
      setPlaying(true);
      setKeepScreenOn(true);
      reveal();
    };
    const onPause = () => {
      setPlaying(false);
      setKeepScreenOn(false);
      setVisible(true);
    };
    const onTime = () => {
      setCurrentTime(video.currentTime);
      currentTimeRef.current = video.currentTime;
      if (video.currentTime > 0) positionRef.current = video.currentTime;
    };
    const onDuration = () => {
      const value = Number.isFinite(video.duration) ? video.duration : 0;
      setDuration(value);
      durationRef.current = value;
    };
    const onProgress = () => {
      try {
        if (video.buffered.length) {
          setBuffered(video.buffered.end(video.buffered.length - 1));
        }
      } catch {
        // ignore
      }
    };
    const onEnded = () => {
      setPlaying(false);
      setKeepScreenOn(false);
      setVisible(true);
    };
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("durationchange", onDuration);
    video.addEventListener("loadedmetadata", onDuration);
    video.addEventListener("progress", onProgress);
    video.addEventListener("ended", onEnded);
    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("durationchange", onDuration);
      video.removeEventListener("loadedmetadata", onDuration);
      video.removeEventListener("progress", onProgress);
      video.removeEventListener("ended", onEnded);
    };
  }, [reveal]);

  useEffect(() => {
    const video = videoRef.current;
    setPlayerError(null);
    setBuffering(false);
    setQualities([]);
    setMenu(null);
    setDuration(0);
    durationRef.current = 0;
    setBuffered(0);
    setPlaying(false);
    setKeepScreenOn(false);
    setQuality(-1);
    if (mediaKeyRef.current !== props.mediaKey) {
      mediaKeyRef.current = props.mediaKey;
      positionRef.current = 0;
      setCurrentTime(0);
      currentTimeRef.current = 0;
    }
    if (!video || !props.src || props.loading || props.error) return;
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
      if (!stopped && prefs.autoPlay) {
        void video.play().catch(() => {
          // Android WebView may require a user gesture on first load.
          if (!stopped && video.paused) setVisible(true);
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
      video.playbackRate = video.defaultPlaybackRate;
      if (positionRef.current > 0 && positionRef.current < video.duration - 1) {
        try {
          video.currentTime = positionRef.current;
        } catch {
          // ignore
        }
      }
    };
    video.addEventListener("canplay", ready);
    video.addEventListener("playing", ready);
    video.addEventListener("waiting", wait);
    video.addEventListener("loadedmetadata", restore);
    video.addEventListener("error", nativeError);
    video.muted = false;
    video.volume = 1;
    video.defaultPlaybackRate = speedRef.current;
    video.playbackRate = speedRef.current;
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
        setQuality(engine.autoLevelEnabled ? -1 : engine.currentLevel);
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
      video.removeEventListener("canplay", ready);
      video.removeEventListener("playing", ready);
      video.removeEventListener("waiting", wait);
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
  }, [props.src, props.mediaKey, props.loading, props.error]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.defaultPlaybackRate = speed;
    video.playbackRate = speed;
    speedRef.current = speed;
  }, [speed]);

  // Hide the controller a few seconds after the last interaction.
  useEffect(() => {
    if (!visible || locked || menu || scrubbing || !playing) return;
    const timer = window.setTimeout(() => setVisible(false), prefs.autoHideSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [visible, locked, menu, scrubbing, playing, revealTick, prefs.autoHideSeconds]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
    reveal();
  }, [reveal]);

  const seekTo = useCallback(
    (value: number) => {
      const video = videoRef.current;
      if (!video) return;
      const total = durationRef.current;
      const next = total > 0 ? clamp(value, 0, total) : value;
      try {
        video.currentTime = next;
      } catch {
        // A stream that is not seekable yet simply keeps its position.
      }
      setCurrentTime(next);
      currentTimeRef.current = next;
      positionRef.current = next;
      reveal();
    },
    [reveal],
  );

  const boost = useCallback(
    (active: boolean) => {
      const video = videoRef.current;
      if (!video) return;
      video.playbackRate = active ? prefs.longPressSpeed : speedRef.current;
    },
    [prefs.longPressSpeed],
  );

  const gestures = usePlayerGestures({
    enabled: prefs.gestures && !locked && !menu && !error && !props.loading,
    duration,
    currentTime,
    volume,
    brightness,
    swipeSeekSeconds: prefs.swipeSeekSeconds,
    longPressSpeed: prefs.longPressSpeed,
    onSeek: seekTo,
    onVolume: (ratio) => {
      const video = videoRef.current;
      setVolume(ratio);
      if (video) {
        video.volume = ratio;
        video.muted = ratio === 0;
      }
    },
    onBrightness: setBrightness,
    onSpeedBoost: boost,
    onDoubleTapSeek: (direction) => {
      const seconds = direction * prefs.doubleTapSeek;
      const target = clamp(currentTimeRef.current + seconds, 0, durationRef.current || Infinity);
      seekTo(target);
      gestures.flash({ kind: "seek", deltaSeconds: seconds, previewTime: target });
    },
    onDoubleTapToggle: () => {
      const video = videoRef.current;
      gestures.flash({ kind: video?.paused ? "playing" : "paused" });
      togglePlay();
    },
    onSingleTap: toggleVisible,
  });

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
    reveal();
  }, [reveal]);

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
    reveal();
  }, [reveal]);

  const toggleFullscreen = useCallback(() => {
    if (fullscreen) void exitFullscreen();
    else void enterFullscreen();
  }, [enterFullscreen, exitFullscreen, fullscreen]);

  useEffect(() => {
    const onChange = () => {
      const active = Boolean(document.fullscreenElement);
      setFullscreen(active);
      if (active) {
        setLandscape(true);
      } else {
        setImmersive(false);
        setLandscape(false);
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
  }, []);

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
      if (menu) {
        setMenu(null);
        return true;
      }
      if (fullscreen) {
        void exitFullscreen();
        return true;
      }
      return false;
    });
  }, [exitFullscreen, fullscreen, menu]);

  const setQualityLevel = (index: number) => {
    const engine = hlsRef.current;
    if (engine) engine.currentLevel = index;
    setQuality(index);
  };

  const episodes = props.episodes ?? [];
  const currentIndex = episodes.findIndex((episode) => episode.id === props.mediaKey);
  const nextEpisode = currentIndex >= 0 && currentIndex + 1 < episodes.length ? episodes[currentIndex + 1] : undefined;
  const onNextEpisode =
    props.onSelectEpisode && nextEpisode ? () => props.onSelectEpisode?.(nextEpisode.id) : undefined;

  const onBack = () => {
    if (fullscreen) {
      void exitFullscreen();
      return;
    }
    if (props.onBack) props.onBack();
    else window.history.back();
  };

  const show = visible && !locked && !error && !props.loading;
  const aspectClass =
    aspect === "fill" ? "object-fill" : aspect === "zoom" ? "object-cover" : "object-contain";

  return (
    <div
      ref={containerRef}
      className={cx(
        "relative overflow-hidden bg-black select-none",
        fullscreen ? "fixed inset-0 z-[100] h-[100dvh] w-full rounded-none" : "aspect-video w-full rounded-xl",
      )}
    >
      <video
        ref={videoRef}
        poster={props.poster}
        className={cx("h-full w-full bg-black", aspectClass)}
        style={brightness < 1 ? { filter: `brightness(${brightness})` } : undefined}
        playsInline
        preload="auto"
      />

      {!locked && !menu && !error && !props.loading && (
        <div
          data-testid="player-gesture-layer"
          className="absolute inset-0 z-10 touch-none"
          {...gestures.handlers}
        />
      )}

      <GestureIndicator state={gestures.indicator} dark={dark} />

      {buffering && !props.loading && !error ? (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
          <div className="flex flex-col items-center gap-1">
            <LoaderCircle className="size-5 animate-spin text-white" />
            <span className="text-[11px] text-white/75">正在缓冲…</span>
          </div>
        </div>
      ) : null}

      {show && (
        <div data-testid="player-controls" className="pointer-events-none absolute inset-0 z-30">
          <div className="pointer-events-auto absolute inset-x-0 top-0">
            <PlayerTopBar
              dark={dark}
              title={props.title}
              currentTime={currentTime}
              fullscreen={fullscreen}
              onBack={onBack}
              onDownload={props.onDownload}
              downloading={props.downloading}
              canDownload={!!props.src}
            />
          </div>
          <div className="pointer-events-auto absolute inset-x-0 bottom-0">
            <PlayerControllerBar
              dark={dark}
              playing={playing}
              currentTime={currentTime}
              duration={duration}
              buffered={buffered}
              onTogglePlay={togglePlay}
              onSeek={seekTo}
              onScrubbingChange={setScrubbing}
              nextEpisodeTitle={nextEpisode?.title}
              onNextEpisode={onNextEpisode}
              optionsOpen={menu === "options"}
              onToggleOptions={() => {
                setMenu((value) => (value === "options" ? null : "options"));
                reveal();
              }}
              speed={speed}
              speedOpen={menu === "speed"}
              onToggleSpeed={() => {
                setMenu((value) => (value === "speed" ? null : "speed"));
                reveal();
              }}
              fullscreen={fullscreen}
              onToggleFullscreen={toggleFullscreen}
              onLock={() => {
                setMenu(null);
                setLocked(true);
              }}
            />
          </div>
        </div>
      )}

      {menu && show && (
        <>
          <div
            data-testid="player-menu-backdrop"
            className="absolute inset-0 z-20"
            onClick={() => setMenu(null)}
          />
          <div className="absolute bottom-16 right-3 z-40">
            {menu === "speed" ? (
              <SpeedPopup
                dark={dark}
                value={speed}
                onPreview={(value) => {
                  const video = videoRef.current;
                  if (video) {
                    video.defaultPlaybackRate = value;
                    video.playbackRate = value;
                  }
                  setSpeed(value);
                }}
                onCommit={(value) => {
                  setSpeed(value);
                  savePlayerPrefs({ speed: value });
                }}
              />
            ) : (
              <OptionsMenu
                dark={dark}
                episodes={props.onSelectEpisode ? episodes : []}
                currentKey={props.mediaKey}
                onSelectEpisode={(id) => {
                  setMenu(null);
                  if (id !== props.mediaKey) props.onSelectEpisode?.(id);
                }}
                aspect={aspect}
                onAspect={(mode) => {
                  setAspect(mode);
                  savePlayerPrefs({ resizeMode: mode });
                }}
                qualities={qualities}
                quality={quality}
                onQuality={setQualityLevel}
              />
            )}
          </div>
        </>
      )}

      {locked && !error && !props.loading && (
        <button
          type="button"
          aria-label="解锁"
          data-testid="player-unlock"
          onClick={() => {
            setLocked(false);
            reveal();
          }}
          className="absolute left-1/2 top-1/2 z-40 grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white backdrop-blur-sm"
        >
          <Unlock className="size-5" />
        </button>
      )}

      {props.loading || error ? (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/75 px-4 text-center text-white">
          {fullscreen && (
            <button aria-label="退出全屏" className="absolute right-0 top-0 z-10 p-3" onClick={toggleFullscreen}>
              <Minimize size={18} />
            </button>
          )}
          {props.loading ? (
            <>
              <LoaderCircle className="size-5 animate-spin text-white" />
              <span className="text-xs">正在获取播放地址…</span>
            </>
          ) : (
            <div className="rounded-3xl border border-white/10 bg-zinc-900/90 px-7 py-6 shadow-2xl backdrop-blur-md">
              <div className="text-sm font-semibold">视频加载失败</div>
              <div className="mt-2 max-w-[260px] break-words text-xs leading-5 text-white/70">{error}</div>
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
