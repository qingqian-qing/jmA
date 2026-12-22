import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import useSWR from "swr";
import { Check, Clock3, History, RefreshCw, Search, SlidersHorizontal, Sparkles } from "lucide-react";

import type { Session } from "../auth/session";
import { isAuthExpiredError } from "../auth/errors";
import CoverImage from "../components/CoverImage";
import EmptyState from "../components/EmptyState";
import { homeSearchClass, homeTabClass } from "../components/SourceSwitch";
import { HomeSection, HomeShelf, HomeTile } from "../components/HomeSection";
import HomeLayoutEditor from "../components/HomeLayoutEditor";
import { getImgBase } from "../config/endpoints";
import { type ViewMode, usePersistedViewMode } from "../hooks/usePersistedViewMode";
import { readJsonStorage, readStorage, removeStorage, writeJsonStorage, writeStorage } from "../utils/storage";
import { getAllReadProgress, READ_PROGRESS_EVENT } from "../reading/progress";
import { useHomeLayout } from "../settings/homeLayout";

type RawRecord = Record<string, unknown>;

type HomeComicCard = {
  aid: string;
  title: string;
  author: string;
  category: string;
  cover: string;
};

/** Top-level categories offered as a filter row on 发现. */
const HOME_FILTERS = ["全部", "日漫", "同人", "单行本"];

const HOME_LATEST_CACHE_PREFIX = "jm_home_latest_v1";
const HOME_LATEST_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const HOME_VIEW_KEY = "jm_view_home_latest";

type PersistedLatest = {
  savedAt: number;
  data: unknown;
};

function isRecord(value: unknown): value is RawRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    return value
      .map((item) => toText(item))
      .filter(Boolean)
      .join(", ");
  }
  if (isRecord(value)) {
    return pickText(value, ["name", "title"]);
  }
  return "";
}

function pickText(item: RawRecord, keys: string[]): string {
  for (const key of keys) {
    const text = toText(item[key]);
    if (text) return text;
  }
  return "";
}

function extractList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (!isRecord(raw)) return [];

  const keys = ["content", "list", "data", "albums", "items", "results"];
  for (const key of keys) {
    const value = raw[key];
    if (Array.isArray(value)) return value;
  }
  for (const key of keys) {
    const value = raw[key];
    if (isRecord(value)) {
      const nested = extractList(value);
      if (nested.length) return nested;
    }
  }
  return [];
}

function normalizeCover(src: string, aid: string): string {
  const base = getImgBase().replace(/\/$/, "");
  if (src) {
    if (/^https?:\/\//i.test(src)) return src;
    if (src.startsWith("//")) return `https:${src}`;
    if (src.startsWith("/")) return `${base}${src}`;
    if (src.startsWith("media/")) return `${base}/${src}`;
    return src;
  }
  return aid ? `${base}/media/albums/${aid}_3x4.jpg` : "";
}

function normalizeLatestItem(item: RawRecord, idx: number): HomeComicCard {
  const aid = pickText(item, ["id", "aid", "album_id", "albumId", "comic_id", "comicId"]);
  const title =
    pickText(item, ["name", "title", "album_name", "albumName", "album_title", "albumTitle", "comic_name"]) ||
    `最近更新 ${idx + 1}`;
  const author = pickText(item, ["author", "authors", "author_name", "authorName"]);
  const category = pickText(item, ["category", "category_title", "categoryTitle", "category_sub", "tags"]);
  const cover = normalizeCover(
    pickText(item, ["cover", "cover_url", "coverUrl", "image", "image_url", "imageUrl", "thumb", "thumbnail"]),
    aid,
  );
  return { aid, title, author, category, cover };
}

function latestCacheKey(uid: unknown): string {
  return `${HOME_LATEST_CACHE_PREFIX}:${String(uid ?? "unknown")}`;
}

function loadLatestFallback(uid: unknown): unknown | undefined {
  const key = latestCacheKey(uid);
  const parsed = readJsonStorage<PersistedLatest>(key);
  if (
    !parsed ||
    typeof parsed !== "object" ||
    typeof parsed.savedAt !== "number" ||
    !("data" in parsed) ||
    Date.now() - parsed.savedAt > HOME_LATEST_CACHE_MAX_AGE_MS
  ) {
    removeStorage(key);
    return undefined;
  }
  return parsed.data;
}

function saveLatestFallback(uid: unknown, data: unknown): void {
  writeJsonStorage(
    latestCacheKey(uid),
    { savedAt: Date.now(), data } satisfies PersistedLatest,
  );
}

function HomeLatestSkeleton(props: { viewMode: ViewMode }) {
  if (props.viewMode === "list") {
    return (
      <div className="flex flex-col gap-2" role="status" aria-label="最近更新加载中">
        {Array.from({ length: 4 }, (_, idx) => (
          <div
            key={idx}
            className="flex h-[82px] animate-pulse items-center gap-3 rounded-md border border-zinc-200 px-3 py-2"
          >
            <div className="h-16 w-12 flex-none rounded bg-zinc-200" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-4 w-2/3 rounded bg-zinc-200" />
              <div className="h-3 w-1/2 rounded bg-zinc-100" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3" role="status" aria-label="最近更新加载中">
      {Array.from({ length: 6 }, (_, idx) => (
        <div key={idx} className="animate-pulse overflow-hidden rounded-md border border-zinc-200">
          <div className="aspect-[3/4] bg-zinc-200" />
          <div className="space-y-2 p-2">
            <div className="h-4 w-4/5 rounded bg-zinc-200" />
            <div className="h-3 w-3/5 rounded bg-zinc-100" />
            <div className="h-3 w-2/5 rounded bg-zinc-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function HomePage(props: {
  session: Session;
  onAuthExpired: () => void;
  onOpenComic: (aid: string) => void;
}) {
  // Survives opening a comic and coming back — and an Android process kill.
  const [homeFilter, setHomeFilter] = useState<string>(() => readStorage("jm_home_filter") ?? "全部");
  useEffect(() => {
    writeStorage("jm_home_filter", homeFilter);
  }, [homeFilter]);
  const [viewMode] = usePersistedViewMode(HOME_VIEW_KEY, "list");
  const navigate = useNavigate();
  const latestFallback = useMemo(
    () => loadLatestFallback(props.session.user.uid),
    [props.session.user.uid],
  );

  const {
    data: latestRaw,
    error: latestError,
    isValidating: latestValidating,
    mutate: refreshLatest,
  } = useSWR(
    ["home-latest", props.session.cookies],
    async ([, cookies]) => {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<unknown>("api_latest", { page: "0", cookies });
    },
    {
      fallbackData: latestFallback,
      keepPreviousData: true,
      dedupingInterval: 60_000,
      revalidateOnFocus: false,
      onSuccess: (data) => {
        saveLatestFallback(props.session.user.uid, data);
      },
      onError: (err) => {
        if (isAuthExpiredError(err)) {
          props.onAuthExpired();
        }
      },
    },
  );

  const { data: promote = null, error: promoteFailure, mutate: refreshPromote } = useSWR(
    ["home-promote", props.session.cookies],
    async ([, cookies]) => {
      const { invoke } = await import("@tauri-apps/api/core");
      const raw = await invoke<unknown>("api_promote", { page: "0", cookies });
      return raw && typeof raw === "object" ? Object.values(raw) as unknown[] : [];
    },
    {
      dedupingInterval: 60_000,
      revalidateOnFocus: false,
      shouldRetryOnError: false,
      onError: (error) => { if (isAuthExpiredError(error)) props.onAuthExpired(); },
    },
  );
  const promoteError = promoteFailure ? String(promoteFailure) : "";

  const latest = useMemo(
    () => (latestRaw === undefined ? null : extractList(latestRaw).filter(isRecord)),
    [latestRaw],
  );
  const latestCards = useMemo(
    () => (latest ?? []).map((item, idx) => normalizeLatestItem(item, idx)),
    [latest],
  );
  /** Category chips narrow the current feed and preserve a truthful empty state. */
  const visibleCards = useMemo(() => {
    if (homeFilter === "全部") return latestCards;
    return latestCards.filter((card) => card.category.includes(homeFilter));
  }, [latestCards, homeFilter]);
  const latestErrorText =
    latestError && !isAuthExpiredError(latestError)
      ? latestError instanceof Error
        ? latestError.message
        : String(latestError)
      : "";

  const picks = useMemo(() => {
    const cards = new Map<string, HomeComicCard>();
    for (const block of promote ?? []) {
      for (const item of extractList(block).filter(isRecord)) {
        const card = normalizeLatestItem(item, cards.size);
        if (card.aid && !cards.has(card.aid)) {
          cards.set(card.aid, card);
          break;
        }
      }
      // Bound the initial shelf size.
      if (cards.size === 8) break;
    }
    return [...cards.values()];
  }, [promote]);

  const [progressTick, setProgressTick] = useState(0);
  useEffect(() => {
    const refresh = () => setProgressTick((value) => value + 1);
    window.addEventListener(READ_PROGRESS_EVENT, refresh);
    return () => window.removeEventListener(READ_PROGRESS_EVENT, refresh);
  }, []);
  const continueItems = useMemo(
    () => getAllReadProgress().filter((item) => item.source === "jm").slice(0, 12),
    [progressTick],
  );
  const sectionIds = ["continue", "picks", "latest"];
  const { layout, visible, update, reset } = useHomeLayout("jm", sectionIds);
  const [editing, setEditing] = useState(false);
  const sectionTitles: Record<string, string> = {
    continue: "继续阅读",
    picks: "编辑推荐",
    latest: "最近更新",
  };

  const shelves = {
    continue: (
      <HomeSection icon={<History size={20} aria-hidden />} title="继续阅读" count={continueItems.length}
        onOpen={() => navigate("/home/library?tab=history")}>
        <HomeShelf label="继续阅读">
          {continueItems.map((item) => (
            <HomeTile key={item.aid} title={item.title || `AID ${item.aid}`}
              onClick={() => item.aid && props.onOpenComic(item.aid)}
              cover={<CoverImage src={item.coverUrl} alt="" aid={item.aid} className="size-full object-cover" />} />
          ))}
        </HomeShelf>
      </HomeSection>
    ),
    picks: (
      <HomeSection icon={<Sparkles size={20} aria-hidden />} title="编辑推荐" count={picks.length}>
        <HomeShelf label="编辑推荐">
          {picks.map((card) => (
            <HomeTile key={card.aid} title={card.title} onClick={() => props.onOpenComic(card.aid)}
              cover={<CoverImage src={card.cover} aid={card.aid} alt="" className="size-full object-cover" />} />
          ))}
        </HomeShelf>
      </HomeSection>
    ),
    latest: (
      <HomeSection icon={<Clock3 size={20} aria-hidden />} title={homeFilter === "全部" ? "最近更新" : homeFilter}
        count={visibleCards.length}>
        <div className="grid grid-cols-3 gap-3 px-4 pb-4 pt-1">
          {visibleCards.map((item, idx) => (
            <HomeTile fluid key={`${item.aid}-${idx}`} title={item.title} onClick={() => item.aid && props.onOpenComic(item.aid)}
              cover={<CoverImage src={item.cover} aid={item.aid} alt="" className="size-full object-cover" />} />
          ))}
        </div>
      </HomeSection>
    ),
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Link to="/home/search" aria-label="搜索 JM 漫画" className={`${homeSearchClass} pr-3`}>
          <Search className="h-4 w-4 flex-none" aria-hidden="true" />
          <span className="truncate">搜索漫画、作者或车号</span>
        </Link>
        <button type="button" aria-label="编辑主页" title="编辑主页" aria-pressed={editing}
          onClick={() => setEditing((value) => !value)}
          className="jm-circle">
          {editing ? <Check size={18} aria-hidden /> : <SlidersHorizontal size={18} aria-hidden />}
        </button>
        <button type="button" aria-label="刷新最新更新" title="刷新最新更新"
          onClick={() => void Promise.allSettled([refreshLatest(), refreshPromote()])} disabled={latestValidating}
          className="jm-circle">
          <RefreshCw className={`h-[18px] w-[18px] ${latestValidating ? "animate-spin" : ""}`} aria-hidden="true" />
        </button>
      </div>

      {editing ? (
        <HomeLayoutEditor layout={layout} titles={sectionTitles} onChange={update} onReset={reset}
          onDone={() => setEditing(false)} />
      ) : (
        <>
          <div className="flex items-center gap-1 overflow-x-auto !overscroll-y-auto" role="group" aria-label="漫画分类">
            {HOME_FILTERS.map((name) => (
              <button key={name} type="button" onClick={() => setHomeFilter(name)} aria-pressed={homeFilter === name} className={homeTabClass}>
                {name}
              </button>
            ))}
          </div>

          {latestErrorText && latest === null ? (
            <EmptyState title="最近更新加载失败" description={latestErrorText}
              action={<button type="button" onClick={() => void refreshLatest()} className="h-9 rounded-pill bg-zinc-900 px-4 text-xs font-medium text-white">重新加载</button>} />
          ) : latest === null ? (
            <HomeLatestSkeleton viewMode={viewMode} />
          ) : visibleCards.length === 0 ? (
            <EmptyState title={latestCards.length === 0 ? "暂无更新" : `没有“${homeFilter}”分类的作品`}
              description={latestCards.length === 0 ? "稍后刷新，或去搜索页发现更多作品。" : "当前最近更新中没有匹配内容，可以清除筛选查看全部。"}
              action={latestCards.length === 0 ? undefined : <button type="button" onClick={() => setHomeFilter("全部")} className="h-9 rounded-pill border border-zinc-300 px-4 text-xs font-medium text-zinc-800">清除筛选</button>} />
          ) : null}

          {latestErrorText && latest !== null ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              最近更新刷新失败，正在显示上次内容：{latestErrorText}
            </div>
          ) : null}

          {promoteError ? (
            <div className="rounded-lg border border-zinc-200 p-3 text-sm text-red-600">推荐加载失败：{promoteError}</div>
          ) : null}

          {visible.map((id) => {
            const shelf = shelves[id as keyof typeof shelves];
            if (!shelf) return null;
            if (id === "continue" && !continueItems.length) return null;
            if (id === "picks" && !picks.length) return null;
            if (id === "latest" && !visibleCards.length) return null;
            return <div key={id}>{shelf}</div>;
          })}
        </>
      )}
    </div>
  );
}
