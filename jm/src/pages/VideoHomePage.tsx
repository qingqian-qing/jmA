import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, ChevronRight, Flame, Heart, History, MessageCircle, Play, RefreshCw, Search, SlidersHorizontal, X } from "lucide-react";

import EmptyState from "../components/EmptyState";
import { HomeSection, HomeShelf, HomeWideTile } from "../components/HomeSection";
import HomeLayoutEditor from "../components/HomeLayoutEditor";
import { useHomeLayout } from "../settings/homeLayout";
import { libraryEvent, savedVideos } from "../library";
import Loading from "../components/Loading";
import { homeSearchClass, homeTabClass } from "../components/SourceSwitch";
import AcfanImage from "../acfan/AcfanImage";
import { acfanMe, acfanRequest } from "../acfan/client";
import { fetchAcfanHotWords, searchAcfanVideos } from "../acfan/search";
import {
  normalizeCategories,
  normalizeSections,
  normalizeVideoList,
  type AcfanCategory,
  type AcfanSection,
  type AcfanVideo,
} from "../acfan/mappers";

type ChannelID = "featured" | "anime" | "video" | "restricted";

const CHANNELS: Array<{ id: ChannelID; label: string }> = [
  { id: "featured", label: "精选" },
  { id: "anime", label: "动漫" },
  { id: "video", label: "视频" },
  { id: "restricted", label: "里番" },
];

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function compactNumber(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "";
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}亿`;
  if (value >= 10_000) return `${(value / 10_000).toFixed(1)}万`;
  return String(value);
}

const VideoCard = memo(function VideoCard(props: { video: AcfanVideo; onOpen: (video: AcfanVideo) => void }) {
  const { video } = props;
  const views = compactNumber(video.watchCount);
  return (
    <button
      type="button"
      onClick={() => props.onOpen(video)}
      className="jm-video group flex h-full min-w-0 w-full flex-col overflow-hidden rounded-2xl bg-surface text-left transition-colors active:bg-zinc-200"
    >
      <div className="relative aspect-video w-full flex-none overflow-hidden bg-zinc-200">
        <AcfanImage
          src={video.banner || video.cover}
          alt=""
          className="h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/70 to-transparent" />
        {views ? (
          <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-white/90">
            <Play className="h-2.5 w-2.5 fill-current" />
            {views}
          </span>
        ) : null}
        {video.episodeLabel ? (
          <span className="absolute bottom-1.5 right-1.5 max-w-[55%] truncate rounded-[6px] bg-black/65 px-1.5 py-0.5 text-[10px] text-white">
            {video.episodeLabel}
          </span>
        ) : null}
        {video.isPremium ? (
          <span className="absolute left-1.5 top-1.5 rounded-md bg-amber-400/90 px-1.5 py-0.5 text-[9px] font-semibold text-amber-950">
            付费
          </span>
        ) : null}
      </div>
      <div className="mt-2 line-clamp-2 w-full break-words px-2 text-[13px] font-semibold leading-[18px] text-zinc-900">
        {video.title}
      </div>
      {video.tags.length > 0 && <div className="mt-1 w-full truncate px-2 text-[11px] text-zinc-600">
        {video.tags.slice(0, 2).join(" · ")}
      </div>}
      <div className="mt-auto flex w-full gap-3 px-2 py-2 text-[11px] tabular-nums text-zinc-600">
        <span className="inline-flex items-center gap-1">
          <Heart size={11} />
          {compactNumber(video.likeCount) || 0}
        </span>
        <span className="inline-flex items-center gap-1">
          <MessageCircle size={11} />
          {compactNumber(video.commentCount) || 0}
        </span>
      </div>
    </button>
  );
});

const VideoShelf = memo(function VideoShelf({ section, onOpen }: { section: AcfanSection; onOpen: (item: AcfanVideo) => void }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <HomeSection icon={<Play size={20} aria-hidden />} title={section.title} count={section.items.length}
      action={section.items.length > 4 ? (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          className="inline-flex h-9 items-center gap-0.5 pl-2 text-[13px] font-medium text-zinc-600">
          {expanded ? "收起" : "更多"}
          <ChevronRight size={15} className={expanded ? "-rotate-90" : ""} aria-hidden="true" />
        </button>
      ) : undefined}>
      {expanded ? (
        <div className="grid grid-cols-2 gap-3 px-4 pb-4 pt-1 sm:grid-cols-3">
          {section.items.map((video) => <VideoCard key={video.id} video={video} onOpen={onOpen} />)}
        </div>
      ) : (
        <HomeShelf label={section.title}>
          {section.items.map((video) => (
            <HomeWideTile key={video.id} title={video.title}
              meta={[video.tags.slice(0, 2).join(" · "), compactNumber(video.watchCount)].filter(Boolean).join(" · ")}
              onClick={() => onOpen(video)}
              cover={<AcfanImage src={video.banner || video.cover} alt="" className="size-full object-cover" />} />
          ))}
        </HomeShelf>
      )}
    </HomeSection>
  );
});

// Only first pages are shared; never carry an in-flight response to another account.
type PageData = Awaited<ReturnType<typeof acfanRequest>>;
const channelPages = new Map<string, { until: number; task: Promise<PageData> }>();
function firstPage(account: string, path: string, query: Record<string, string | number>) {
  const key = JSON.stringify([account, path, query]);
  const entry = channelPages.get(key);
  if (entry && Date.now() < entry.until) return entry.task;
  const task = acfanRequest(path, { query });
  channelPages.set(key, { task, until: Date.now() + 60_000 });
  if (channelPages.size > 12) channelPages.delete(channelPages.keys().next().value!);
  void task.catch(() => {
    if (channelPages.get(key)?.task === task) channelPages.delete(key);
  });
  return task;
}

export default function VideoHomePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [account, setAccount] = useState(() => acfanMe());

  const [refreshKey, setRefreshKey] = useState(0);

  const [channel, setChannel] = useState<ChannelID>("featured");
  const [sections, setSections] = useState<AcfanSection[]>([]);
  const [categories, setCategories] = useState<AcfanCategory[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [catalog, setCatalog] = useState<AcfanVideo[]>([]);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogHasMore, setCatalogHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [loadingCategory, setLoadingCategory] = useState(false);

  const [queryInput, setQueryInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchRetry, setSearchRetry] = useState(0);
  const [searchItems, setSearchItems] = useState<AcfanVideo[]>([]);
  const [searchPage, setSearchPage] = useState(1);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState("");
  const searchSeq = useRef(0);
  const channelSeq = useRef(0);
  const { data: hotWords = [] } = useSWR(["acfan-hot", account.account], () => fetchAcfanHotWords(), {
    dedupingInterval: 300_000, revalidateOnFocus: false, shouldRetryOnError: false,
  });

  useEffect(() => {
    const sync = () => setAccount(acfanMe());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  useEffect(() => {
    setLoadingMore(false);
    setLoadingCategory(false);
    const seq = ++channelSeq.current;
    setLoading(true);
    setError("");
    setSections([]);
    setCategories([]);
    setCatalog([]);
    setCategoryId("");
    setCatalogPage(1);
    setCatalogHasMore(false);

    const run = async () => {
      try {
        if (channel === "featured" || channel === "restricted") {
          const payload = await firstPage(account.account, "station/stations", {
              classifyId: 4,
              page: 1,
              pageSize: 30,
              restricted: channel === "restricted" ? 1 : 0,
          });
          if (seq !== channelSeq.current) return;
          setSections(
            normalizeSections(
              payload.value,
              { domain: payload.domain, authImageCdn: payload.authImageCdn },
              channel === "restricted" ? "anime" : undefined,
            ),
          );
          return;
        }
        const type = channel === "anime" ? 2 : 4;
        const categoryPayload = await firstPage(account.account, "video/classTypeList", { type, restricted: 0 });
        if (seq !== channelSeq.current) return;
        const cats = normalizeCategories(categoryPayload.value);
        setCategories(cats);
        const first = cats[0];
        if (!first) return;
        setCategoryId(first.id);
        const catalogPayload = await firstPage(account.account, "video/getByClassify", {
            classifyId: first.id,
            page: 1,
            pageSize: 20,
            sortType: 1,
            restricted: 0,
        });
        if (seq !== channelSeq.current) return;
        const items = normalizeVideoList(
          catalogPayload.value,
          { domain: catalogPayload.domain, authImageCdn: catalogPayload.authImageCdn },
          channel === "anime" ? "anime" : "video",
        );
        setCatalog(items);
        setCatalogPage(1);
        setCatalogHasMore(items.length >= 20);
      } catch (e) {
        if (seq === channelSeq.current) setError(errorText(e));
      } finally {
        if (seq === channelSeq.current) setLoading(false);
      }
    };

    void run();
    return () => { channelSeq.current++; };
  }, [account.account, channel, refreshKey]);

  useEffect(() => {
    const q = searchQuery.trim();
    const seq = ++searchSeq.current;
    setSearchLoadingMore(false);
    if (!q) {
      setSearchItems([]);
      setSearchError("");
      setSearchLoading(false);
      setSearchHasMore(false);
      return;
    }
    setSearchLoading(true);
    setSearchError("");
    setSearchItems([]);
    void (async () => {
      try {
        const { items, more } = await searchAcfanVideos(q, 1);
        if (seq !== searchSeq.current) return;
        setSearchItems(items);
        setSearchPage(1);
        setSearchHasMore(more);
      } catch (e) {
        if (seq === searchSeq.current) setSearchError(errorText(e));
      } finally {
        if (seq === searchSeq.current) setSearchLoading(false);
      }
    })();
  }, [account.account, searchQuery, searchRetry]);

  const openVideo = useCallback((video: AcfanVideo) => {
    navigate(`/video/${encodeURIComponent(video.id)}`, {
      state: {
        background: { pathname: location.pathname, search: location.search, hash: location.hash },
      },
    });
  }, [navigate, location]);

  const selectCategory = async (id: string) => {
    if (id === categoryId && !error) return;
    const seq = ++channelSeq.current;
    setLoadingMore(false);
    setCategoryId(id);
    setLoadingCategory(true);
    setError("");
    setCatalog([]);
    setCatalogPage(1);
    setCatalogHasMore(false);
    try {
      const payload = await acfanRequest("video/getByClassify", {
        query: { classifyId: id, page: 1, pageSize: 20, sortType: 1, restricted: 0 },
      });
      if (seq !== channelSeq.current) return;
      const items = normalizeVideoList(
        payload.value,
        { domain: payload.domain, authImageCdn: payload.authImageCdn },
        channel === "anime" ? "anime" : "video",
      );
      setCatalog(items);
      setCatalogHasMore(items.length >= 20);
    } catch (e) {
      if (seq === channelSeq.current) setError(errorText(e));
    } finally {
      if (seq === channelSeq.current) setLoadingCategory(false);
    }
  };

  const loadMoreCatalog = async () => {
    if (loadingMore || !categoryId) return;
    const seq = channelSeq.current;
    const nextPage = catalogPage + 1;
    setError("");
    setLoadingMore(true);
    try {
      const payload = await acfanRequest("video/getByClassify", {
        query: { classifyId: categoryId, page: nextPage, pageSize: 20, sortType: 1, restricted: 0 },
      });
      if (seq !== channelSeq.current) return;
      const items = normalizeVideoList(
        payload.value,
        { domain: payload.domain, authImageCdn: payload.authImageCdn },
        channel === "anime" ? "anime" : "video",
      );
      setCatalog((previous) => [...new Map([...previous, ...items].map((item) => [item.id, item])).values()]);
      setCatalogPage(nextPage);
      setCatalogHasMore(items.length >= 20);
    } catch (e) {
      if (seq === channelSeq.current) setError(errorText(e));
    } finally {
      if (seq === channelSeq.current) setLoadingMore(false);
    }
  };

  const loadMoreSearch = async () => {
    const q = searchQuery.trim();
    if (!q || searchLoadingMore) return;
    const seq = searchSeq.current;
    const nextPage = searchPage + 1;
    setSearchLoadingMore(true);
    try {
      setSearchError("");
      const { items, more } = await searchAcfanVideos(q, nextPage);
      if (seq !== searchSeq.current) return;
      setSearchItems((previous) => {
        const merged = new Map(previous.map((item) => [item.id, item]));
        for (const item of items) merged.set(item.id, item);
        return [...merged.values()];
      });
      setSearchPage(nextPage);
      setSearchHasMore(more);
    } catch (e) {
      if (seq === searchSeq.current) setSearchError(errorText(e));
    } finally {
      if (seq === searchSeq.current) setSearchLoadingMore(false);
    }
  };

  const submitSearch = () => {
    const q = queryInput.trim();
    if (q && q === searchQuery) setSearchRetry((key) => key + 1);
    setSearchQuery(q);
    if (!q) setQueryInput("");
  };

  const clearSearch = () => {
    setQueryInput("");
    setSearchQuery("");
  };

  const refreshChannel = () => {
    channelPages.clear();
    setRefreshKey((key) => key + 1);
  };

  const searching = Boolean(searchQuery.trim());
  const featured = useMemo(() => [...new Map(sections.flatMap((section) => section.items.slice(0, 1)).map((video) => [video.id, video])).values()].slice(0, 5), [sections]);

  const [historyTick, setHistoryTick] = useState(0);
  useEffect(() => {
    const handler = () => setHistoryTick((value) => value + 1);
    window.addEventListener(libraryEvent, handler);
    return () => window.removeEventListener(libraryEvent, handler);
  }, []);
  const history = useMemo(() => savedVideos("history").slice(0, 12), [historyTick]);
  const sectionIds = useMemo(
    () => ["continue", "featured", ...sections.map((section) => `section:${section.id}`)],
    [sections],
  );
  const { layout, visible, update, reset } = useHomeLayout("acfan", sectionIds);
  const [editing, setEditing] = useState(false);
  const titles = useMemo(
    () => ({
      continue: "继续观看",
      featured: "频道推荐",
      ...Object.fromEntries(sections.map((section) => [`section:${section.id}`, section.title])),
    }),
    [sections],
  );

  const openSaved = (id: string) =>
    navigate(`/video/${encodeURIComponent(id)}`, {
      state: { background: { pathname: location.pathname, search: location.search, hash: location.hash } },
    });

  const shelf = (id: string) => {
    if (id === "continue") {
      if (!history.length) return null;
      return (
        <HomeSection key={id} icon={<History size={20} aria-hidden />} title="继续观看" count={history.length}
          onOpen={() => navigate("/home/library?tab=history&source=acfan")}>
          <HomeShelf label="继续观看">
            {history.map((item) => (
              <HomeWideTile key={`${item.kind ?? "video"}:${item.id}`} title={item.title} onClick={() => openSaved(item.id)}
                cover={<AcfanImage src={item.cover ?? ""} alt="" className="size-full object-cover" />} />
            ))}
          </HomeShelf>
        </HomeSection>
      );
    }
    if (id === "featured") {
      if (!featured.length) return null;
      return (
        <HomeSection key={id} icon={<Flame size={20} aria-hidden />} title="频道推荐" count={featured.length}>
          <div className="flex gap-3 overflow-x-auto px-4 pb-4 pt-1 [scrollbar-width:none]" aria-label="频道推荐">
            {featured.map((video, index) => (
              <button type="button" key={`${index}-${video.id}`} onClick={() => openVideo(video)}
                className="relative aspect-video w-[86%] max-w-[420px] flex-none overflow-hidden rounded-[10px] bg-zinc-200 text-left sm:w-[70%]">
                <AcfanImage src={video.banner || video.cover} alt="" thumb={false} className="size-full object-cover" />
                <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black/90 to-transparent px-4 pb-4 pt-12 text-white">
                  <span className="grid h-9 w-9 flex-none place-items-center rounded-full border border-white/40 bg-black/30"><Play size={17} fill="currentColor" /></span>
                  <span className="line-clamp-2 min-w-0 flex-1 break-words text-[15px] font-semibold leading-5">{video.title}</span>
                  <span className="text-xs tabular-nums text-white/90">{index + 1} / {featured.length}</span>
                </div>
              </button>
            ))}
          </div>
        </HomeSection>
      );
    }
    const section = sections.find((item) => `section:${item.id}` === id);
    return section ? <VideoShelf key={id} section={section} onOpen={openVideo} /> : null;
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className={`${homeSearchClass} !gap-0`} role="search">
          <input
            value={queryInput}
            onChange={(event) => setQueryInput(event.target.value)}
            enterKeyHint="search"
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) submitSearch();
            }}
            aria-label="A站站内搜索"
            placeholder="搜索 A站视频"
            className="h-10 min-w-0 flex-1 bg-transparent text-sm text-zinc-900 outline-none placeholder:text-zinc-500"
          />
          {queryInput ? (
            <button type="button" onClick={clearSearch} aria-label="清空"
              className="grid h-10 w-8 flex-none place-items-center rounded-pill text-zinc-500 hover:bg-zinc-50">
              <X size={16} />
            </button>
          ) : null}
          <button type="button" onClick={submitSearch} aria-label="搜索 A站"
            className="order-first -ml-3 grid size-11 flex-none place-items-center rounded-full text-zinc-600 hover:text-zinc-900">
            <Search size={18} />
          </button>
        </div>
        <button type="button" aria-label="编辑主页" title="编辑主页" aria-pressed={editing}
          onClick={() => setEditing((value) => !value)} className="jm-circle">
          {editing ? <Check size={18} aria-hidden /> : <SlidersHorizontal size={18} aria-hidden />}
        </button>
      </div>

      {hotWords.length > 0 && !searching ? (
        <div className="flex items-center gap-2 overflow-x-auto !overscroll-y-auto">
          <span className="inline-flex flex-none items-center gap-1 text-xs font-semibold text-accent"><Flame size={14} />热搜</span>
          {hotWords.map((word) => (
            <button key={word} type="button"
              onClick={() => { setQueryInput(word); setSearchQuery(word); }}
              className="h-8 flex-none rounded-full bg-surface px-3 text-xs text-zinc-700 hover:bg-zinc-200">
              {word}
            </button>
          ))}
        </div>
      ) : null}

      {searching ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="min-w-0 truncate text-sm font-medium text-zinc-800">“{searchQuery}” 的搜索结果</div>
            <button type="button" onClick={clearSearch} className="h-9 flex-none pl-3 text-xs text-accent">返回频道</button>
          </div>
          {searchError ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700">
              {searchError}{" "}
              <button type="button" className="underline" onClick={() => searchItems.length ? void loadMoreSearch() : setSearchRetry((key) => key + 1)}>重试</button>
            </div>
          ) : null}
          {searchLoading ? (
            <Loading className="min-h-[30vh]" label="正在搜索" />
          ) : searchItems.length === 0 ? (
            searchError ? null : <EmptyState title="没有找到结果" description="换个关键词试试。" />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
                {searchItems.map((video) => <VideoCard key={`${video.id}-${video.title}`} video={video} onOpen={openVideo} />)}
              </div>
              {searchHasMore ? (
                <button type="button" disabled={searchLoadingMore} onClick={() => void loadMoreSearch()}
                  className="h-10 w-full rounded-pill border border-zinc-300 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50">
                  {searchLoadingMore ? "加载中…" : "加载更多"}
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : (
        <>
          <div className="flex items-center gap-1 overflow-x-auto !overscroll-y-auto" role="group" aria-label="视频频道">
            {CHANNELS.map((item) => (
              <button key={item.id} type="button" onClick={() => setChannel(item.id)} aria-pressed={channel === item.id} className={homeTabClass}>
                {item.label}
              </button>
            ))}
            <button type="button" onClick={refreshChannel} className="ml-auto grid size-10 flex-none place-items-center rounded-full text-xs text-zinc-600 hover:text-zinc-900"
              disabled={loading} title="刷新">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>

          {editing ? (
            <HomeLayoutEditor layout={layout} titles={titles} onChange={update} onReset={reset} onDone={() => setEditing(false)} />
          ) : (
            <>
              {error ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700">
                  <span className="min-w-0 break-words">{error}</span>
                  <button type="button" className="flex-none underline"
                    onClick={() => { if (catalog.length) void loadMoreCatalog(); else if (categoryId) void selectCategory(categoryId); else refreshChannel(); }}>
                    重试
                  </button>
                </div>
              ) : null}

              {loading ? (
                <Loading className="min-h-[30vh]" label="正在加载视频" />
              ) : error && !sections.length && !categories.length ? null : channel === "featured" || channel === "restricted" ? (
                sections.length === 0 ? (
                  <EmptyState title="暂无内容" description="稍后刷新再试试。" />
                ) : (
                  <div className="space-y-3">{visible.map(shelf)}</div>
                )
              ) : (
                <div className="space-y-3">
                  {categories.length > 0 ? (
                    <div className="flex gap-1.5 overflow-x-auto !overscroll-y-auto pb-0.5">
                      {categories.map((category) => (
                        <button key={category.id} type="button" aria-pressed={categoryId === category.id}
                          onClick={() => void selectCategory(category.id)}
                          className={["h-9 flex-none rounded-pill px-3 text-xs transition-colors",
                            categoryId === category.id ? "bg-accent/10 font-medium text-accent" : "text-zinc-600 hover:text-zinc-900"].join(" ")}>
                          {category.title}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {loadingCategory ? (
                    <Loading className="min-h-[30vh]" label="正在切换分类" />
                  ) : !catalog.length && error ? null : catalog.length === 0 ? (
                    <EmptyState title="暂无内容" description="这个分类下暂时没有视频。" />
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
                        {catalog.map((video) => <VideoCard key={`${video.id}-${video.title}`} video={video} onOpen={openVideo} />)}
                      </div>
                      {catalogHasMore ? (
                        <button type="button" disabled={loadingMore} onClick={() => void loadMoreCatalog()}
                          className="h-10 w-full rounded-pill border border-zinc-300 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50">
                          {loadingMore ? "加载中…" : "加载更多"}
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
