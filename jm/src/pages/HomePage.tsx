import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import useSWR from "swr";
import { ChevronRight, RefreshCw, Search } from "lucide-react";

import type { Session } from "../auth/session";
import { isAuthExpiredError } from "../auth/errors";
import CoverImage from "../components/CoverImage";
import EmptyState from "../components/EmptyState";
import ListViewToggle from "../components/ListViewToggle";
import Loading from "../components/Loading";
import { homeSearchClass, homeTabClass } from "../components/SourceSwitch";
import { getImgBase } from "../config/endpoints";
import { type ViewMode, usePersistedViewMode } from "../hooks/usePersistedViewMode";
import { readJsonStorage, readStorage, removeStorage, writeJsonStorage, writeStorage } from "../utils/storage";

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
  const [expanded, setExpanded] = useState(false);
  // Survives opening a comic and coming back — and an Android process kill.
  const [homeFilter, setHomeFilter] = useState<string>(() => readStorage("jm_home_filter") ?? "全部");
  useEffect(() => {
    writeStorage("jm_home_filter", homeFilter);
  }, [homeFilter]);
  const [viewMode, setViewMode] = usePersistedViewMode(HOME_VIEW_KEY, "card");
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
      // CoverImage requests its native cache eagerly, even outside a scroll lane.
      if (cards.size === 8) break;
    }
    return [...cards.values()];
  }, [promote]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Link to="/home/search" aria-label="搜索 JM 漫画" className={`${homeSearchClass} pr-3`}>
          <Search className="h-4 w-4 flex-none" aria-hidden="true" />
          <span className="truncate">搜索漫画、作者或车号</span>
        </Link>
        <button type="button" aria-label="刷新最新更新" title="刷新最新更新"
          onClick={() => void Promise.allSettled([refreshLatest(), refreshPromote()])} disabled={latestValidating}
          className="grid size-11 flex-none place-items-center rounded-full bg-surface text-zinc-700 hover:bg-zinc-200 disabled:opacity-60">
          <RefreshCw className={`h-[18px] w-[18px] ${latestValidating ? "animate-spin" : ""}`} aria-hidden="true" />
        </button>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto !overscroll-y-auto" role="group" aria-label="漫画分类">
        {HOME_FILTERS.map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => setHomeFilter(name)}
            aria-pressed={homeFilter === name}
            className={homeTabClass}
          >
            {name}
          </button>
        ))}
      </div>

      {picks.length > 0 && homeFilter === "全部" && (
        <section aria-label="编辑推荐" className="space-y-2 rounded-3xl bg-accent/5 p-3">
          <h2 className="text-lg font-semibold">
            <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
              className="flex min-h-10 w-full items-center justify-between gap-1">
              编辑推荐 <ChevronRight className={`size-4 text-zinc-500 transition-transform ${expanded ? "rotate-90" : ""}`} aria-hidden="true" />
            </button>
          </h2>
          <div className={expanded ? "grid grid-cols-3 gap-3 sm:grid-cols-5" : "flex gap-3 overflow-x-auto !overscroll-y-auto"}>
            {picks.map((card) => (
              <button key={card.aid} type="button" onClick={() => props.onOpenComic(card.aid)}
                className={`min-w-0 space-y-2 text-left ${expanded ? "" : "w-[30%] max-w-36 flex-none"}`}>
                <div className="aspect-[3/4] overflow-hidden rounded-[14px] bg-zinc-200">
                  <CoverImage src={card.cover} aid={card.aid} alt="" className="h-full w-full object-cover" />
                </div>
                <span className="block truncate text-[13px] font-medium">{card.title}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <h2 className="text-lg font-semibold" title={`${visibleCards.length}/${latestCards.length}`}>{homeFilter === "全部" ? "最近更新" : homeFilter}<span className="ml-2 text-xs font-medium tabular-nums text-accent">{latest && visibleCards.length}</span></h2>
        <ListViewToggle value={viewMode} onChange={setViewMode} />
      </div>

      {latestErrorText && latest === null ? (
        <EmptyState
          title="最近更新加载失败"
          description={latestErrorText}
          action={
            <button
              type="button"
              onClick={() => void refreshLatest()}
              className="h-9 rounded-pill bg-zinc-900 px-4 text-xs font-medium text-white hover:bg-zinc-800"
            >
              重新加载
            </button>
          }
        />
      ) : latest === null ? (
        <HomeLatestSkeleton viewMode={viewMode} />
      ) : latestCards.length === 0 ? (
        <EmptyState title="暂无更新" description="稍后刷新，或去搜索页发现更多作品。" />
      ) : visibleCards.length === 0 ? (
        <EmptyState
          title={`没有“${homeFilter}”分类的作品`}
          description="当前最近更新中没有匹配内容，可以清除筛选查看全部。"
          action={
            <button
              type="button"
              onClick={() => setHomeFilter("全部")}
              className="h-9 rounded-pill border border-zinc-300 px-4 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              清除筛选
            </button>
          }
        />
      ) : (
        <>
        {viewMode === "card" ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {visibleCards.map((item, idx) => (
              <div key={`${item.aid}-${idx}`} className="flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-2xl bg-surface pb-3">
                <button
                  type="button"
                  className="relative aspect-[3/4] w-full overflow-hidden bg-zinc-200"
                  onClick={() => item.aid && props.onOpenComic(item.aid)}
                  disabled={!item.aid}
                >
                  <CoverImage
                    src={item.cover}
                    alt={item.title}
                    aid={item.aid}
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute bottom-2 right-2 rounded-pill bg-black/55 px-2 py-[3px] font-mono text-[10px] tracking-wider text-white">
                    #{item.aid || "—"}
                  </span>
                </button>
                <button
                  type="button"
                  className="line-clamp-2 px-2.5 text-left text-[13px] font-semibold leading-snug text-zinc-900 hover:underline"
                  onClick={() => item.aid && props.onOpenComic(item.aid)}
                  disabled={!item.aid}
                >
                  {item.title}
                </button>
                <div className="mt-auto truncate px-2.5 text-xs text-zinc-600">
                  {item.author || "未知作者"}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="divide-y divide-hairline rounded-2xl bg-surface px-3">
            {visibleCards.map((item, idx) => (
              <div
                key={`${item.aid}-${idx}`}
                className="flex items-center gap-3 py-3"
              >
                <div className="relative h-[76px] w-[57px] flex-none overflow-hidden rounded-md bg-zinc-100">
                  <CoverImage
                    src={item.cover}
                    alt={item.title}
                    aid={item.aid}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    className="line-clamp-2 w-full text-left text-[13px] font-medium text-zinc-900 hover:underline"
                    onClick={() => item.aid && props.onOpenComic(item.aid)}
                    disabled={!item.aid}
                  >
                    {item.title}
                  </button>
                  <div className="mt-1 truncate text-[11px] text-zinc-500">
                    作者：{item.author || "未知"}
                  </div>
                  <div className="truncate font-mono text-[10px] tracking-wide text-zinc-400">
                    AID：{item.aid || "—"}
                  </div>
                </div>
                <button
                  type="button"
                  className="flex h-9 w-9 flex-none items-center justify-center rounded-pill border border-zinc-300 text-zinc-500 hover:bg-zinc-50 disabled:opacity-60"
                  onClick={() => item.aid && props.onOpenComic(item.aid)}
                  disabled={!item.aid}
                  aria-label="详情"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
        </>
      )}

      {latestErrorText && latest !== null ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          最近更新刷新失败，正在显示上次内容：{latestErrorText}
        </div>
      ) : null}

      {!picks.length && <div className="flex flex-col gap-3">
        <div className="text-[15px] font-semibold text-zinc-900">编辑推荐</div>
        {promoteError ? (
          <div className="rounded-lg border border-zinc-200 p-3 text-sm text-red-600">
            推荐加载失败：{promoteError}
          </div>
        ) : promote === null ? (
          <Loading />
        ) : promote.length === 0 ? (
          <EmptyState title="今日暂无推荐" compact />
        ) : (
          <div className="text-sm text-zinc-600">今日精选 · {promote.length} 个专题</div>
        )}
      </div>}
    </div>
  );
}
