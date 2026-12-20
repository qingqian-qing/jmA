import { useCallback, useEffect, useRef, useState } from "react";
import { Heart, MessageCircle, Plus, RefreshCw, Search, Send, X } from "lucide-react";

import EmptyState from "../components/EmptyState";
import Loading from "../components/Loading";
import AcfanImage from "./AcfanImage";
import { acfanRequest } from "./client";
import { COMMUNITY_PAGE_SIZE, matchingPosts, searchAcfanPosts } from "./search";
import { normalizePosts, normalizeTopics, type AcfanPost } from "./mappers";

type Props = {
  account: { account: string; loggedIn: boolean };
  onRequireLogin: () => void;
  onOpenPost: (id: string) => void;
};

const SCOPES = [
  { id: "publicFeed", label: "广场" },
  { id: "following", label: "关注" },
] as const;

const SORTS = [
  { id: 1, label: "最新" },
  { id: 2, label: "最热" },
  { id: 3, label: "热议" },
] as const;

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export default function AcfanCommunityPanel(props: Props) {
  const [scope, setScope] = useState<(typeof SCOPES)[number]["id"]>("publicFeed");
  const [sort, setSort] = useState<(typeof SORTS)[number]["id"]>(1);
  const [posts, setPosts] = useState<AcfanPost[]>([]);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [localOnly, setLocalOnly] = useState(false);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const feed = useRef<AcfanPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [composerOpen, setComposerOpen] = useState(false);
  const [content, setContent] = useState("");
  const [topics, setTopics] = useState<{ id?: string; name: string }[]>([]);
  const [topicName, setTopicName] = useState("");
  const [publishing, setPublishing] = useState(false);
  const requestSeq = useRef(0);

  const loadPage = useCallback(
    async (page: number, append: boolean) => {
      const seq = ++requestSeq.current;
      setError("");
      if (!append) {
        setLoadingMore(false);
        setLocalOnly(false);
        setNextPage(null);
      }
      if (!query && scope === "following" && !props.account.loggedIn) {
        setPosts([]);
        setLoading(false);
        return;
      }
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const result = query
          ? await searchAcfanPosts(query, page)
          : await acfanRequest(
              scope === "following" ? "community/dynamic/dynamicAttentionList" : "community/dynamic/list",
              { query: { page, pageSize: COMMUNITY_PAGE_SIZE, loadType: sort } },
            ).then((payload) => {
              const items = normalizePosts(payload.value, payload);
              return { items, more: items.length >= COMMUNITY_PAGE_SIZE };
            });
        if (seq !== requestSeq.current) return;
        const merge = (previous: AcfanPost[]) => Array.from(new Map(
          (append ? [...previous, ...result.items] : result.items).map((post) => [post.id, post]),
        ).values());
        if (!query) feed.current = merge(feed.current);
        setPosts(merge);
        setNextPage(result.more ? page + 1 : null);
      } catch (e) {
        if (seq !== requestSeq.current) return;
        if (query && !append && feed.current.length) {
          setPosts(matchingPosts(feed.current, query));
          setLocalOnly(true);
          return;
        }
        setError(errorText(e));
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [scope, sort, props.account.loggedIn, query],
  );

  useEffect(() => {
    setPosts([]);
    void loadPage(1, false);
    return () => { requestSeq.current++; };
  }, [loadPage, refreshKey]);

  const refresh = () => {
    setRefreshKey((value) => value + 1);
  };

  const clearSearch = () => {
    setDraft("");
    setQuery("");
  };

  const toggleLike = async (post: AcfanPost) => {
    if (!props.account.loggedIn) {
      props.onRequireLogin();
      return;
    }
    try {
      await acfanRequest(
        post.isLiked ? "community/dynamic/unLike" : "community/dynamic/like",
        { method: "POST", body: { dynamicId: post.id } },
      );
      setPosts((previous) =>
        previous.map((item) =>
          item.id === post.id
            ? {
                ...item,
                isLiked: !item.isLiked,
                likeCount: Math.max(0, item.likeCount + (item.isLiked ? -1 : 1)),
              }
            : item,
        ),
      );
    } catch (e) {
      setError(errorText(e));
    }
  };

  const openComposer = async () => {
    if (!props.account.loggedIn) {
      props.onRequireLogin();
      return;
    }
    setComposerOpen(true);
    setError("");
    if (!topics.length) {
      try {
        const payload = await acfanRequest("coterie/list", { query: { isAll: "true" } });
        const list = normalizeTopics(payload.value);
        setTopics(list);
        if (!topicName && list[0]) setTopicName(list[0].id ?? list[0].name);
      } catch (e) {
        setError(errorText(e));
      }
    }
  };

  const publish = async () => {
    const text = content.trim();
    const topic = topics.find((item) => (item.id ?? item.name) === topicName);
    if (!text || !topic || publishing) return;
    setPublishing(true);
    setError("");
    try {
      await acfanRequest("community/dynamic/release", {
        method: "POST",
        body: {
          content: text,
          coteries: [topic.id ? { id: topic.id, name: topic.name } : { name: topic.name }],
          dynamicImg: [],
          dynamicType: 1,
          secret: false,
          price: 0,
        },
      });
      setContent("");
      setComposerOpen(false);
      refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="space-y-3">
      <form role="search" aria-label="社区搜索" className="flex h-14 items-center gap-1 rounded-full bg-zinc-50 px-2 focus-within:ring-2 focus-within:ring-accent/50"
        onSubmit={(event) => {
          event.preventDefault();
          const word = draft.trim();
          if (word === query) refresh();
          else setQuery(word);
          event.currentTarget.querySelector("input")?.blur();
        }}>
        <button type="submit" aria-label="搜索动态" className="grid size-11 shrink-0 place-items-center rounded-full text-accent active:bg-accent/10"><Search size={21} /></button>
        <input aria-label="社区关键词" enterKeyHint="search" placeholder="搜索社区动态" value={draft}
          onChange={(event) => setDraft(event.target.value)} className="min-w-0 flex-1 bg-transparent text-base text-zinc-900 outline-none" />
        {(draft || query) && <button type="button" onClick={clearSearch} aria-label="清除搜索" className="grid size-11 shrink-0 place-items-center rounded-full text-zinc-600 active:bg-zinc-200"><X size={20} /></button>}
      </form>
      {query ? (
        <div className="flex items-center gap-3 px-2 text-sm text-zinc-700" role="status">
          <span className="min-w-0 flex-1 break-words">{localOnly ? "在线搜索失败，仅在已加载动态中查找" : "社区搜索"} · “{query}”</span>
          <button type="button" onClick={refresh} disabled={loading} className="h-10 shrink-0 rounded-full bg-accent/10 px-4 font-medium text-accent">{localOnly || error ? "重试" : "刷新"}</button>
        </div>
      ) : <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-full bg-surface p-1">
          {SCOPES.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={scope === item.id}
              onClick={() => setScope(item.id)}
              className={[
                "rounded-pill px-3 py-2 text-sm font-medium transition-colors",
                scope === item.id ? "bg-accent text-accent-fg" : "text-zinc-600 hover:text-zinc-900",
              ].join(" ")}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          {SORTS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={sort === item.id}
              onClick={() => setSort(item.id)}
              className={[
                "rounded-pill px-2 py-2 text-xs transition-colors",
                sort === item.id ? "font-semibold text-accent" : "text-zinc-500 hover:text-zinc-800",
              ].join(" ")}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={refresh}
            className="rounded-full p-2 text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900"
            aria-label="刷新社区"
            title="刷新"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>}

      {props.account.loggedIn && !query && (
        <div className="flex items-center justify-between gap-2 border-t border-zinc-200/60 pt-3">
          <span className="truncate text-sm text-zinc-600">{props.account.account || "当前账号"}</span>
          <button type="button" onClick={openComposer}
            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full bg-accent px-4 text-sm font-medium text-accent-fg">
            <Plus className="size-4" />发帖
          </button>
        </div>
      )}

      {composerOpen && !query ? (
        <div className="rounded-[18px] bg-surface p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium">发布动态</div>
            <button
              type="button"
              className="rounded-full p-1 text-zinc-500 hover:bg-zinc-50"
              onClick={() => setComposerOpen(false)}
              aria-label="关闭发帖"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <textarea
            value={content}
            onChange={(event) => setContent(event.target.value)}
            className="mt-3 min-h-24 w-full resize-y rounded-md border border-zinc-300 bg-surface p-3 text-sm outline-none focus:border-accent"
            placeholder="说点什么…"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select
              value={topicName}
              onChange={(event) => setTopicName(event.target.value)}
              className="h-9 min-w-0 flex-1 rounded-md border border-zinc-300 bg-surface px-2 text-xs outline-none focus:border-accent"
            >
              <option value="">选择话题</option>
              {topics.map((topic) => {
                const value = topic.id ?? topic.name;
                return (
                  <option key={value} value={value}>
                    {topic.name}
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              disabled={publishing || !content.trim() || !topicName}
              onClick={() => void publish()}
              className="inline-flex h-9 items-center gap-1.5 rounded-pill bg-accent px-4 text-xs font-medium text-accent-fg disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {publishing ? "发布中…" : "发布"}
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700">
          {error}
        </div>
      ) : null}

      {loading ? (
        <Loading className="min-h-[30vh]" label="正在加载社区" />
      ) : !query && scope === "following" && !props.account.loggedIn ? (
        <EmptyState
          title="登录后查看关注动态"
          description="关注动态需要登录 AcFan 账号。"
          action={
            <button
              type="button"
              onClick={props.onRequireLogin}
              className="rounded-pill bg-accent px-4 py-2 text-xs font-medium text-accent-fg"
            >
              登录 AcFan
            </button>
          }
        />
      ) : posts.length === 0 && error ? null : posts.length === 0 && query ? (
        <EmptyState title={localOnly ? "本地暂无匹配动态" : "没有匹配的动态"} description="换个关键词，或清除搜索返回社区。" />
      ) : posts.length === 0 ? (
        <EmptyState title="暂时没有动态" description="下拉或点击刷新再试试。" />
      ) : (
        <div className="space-y-3">
          {posts.map((post) => (
            <article
              key={post.id}
              className="cursor-pointer rounded-[18px] bg-surface p-4 transition-colors hover:bg-zinc-50"
              onClick={() => props.onOpenPost(post.id)}
            >
              <div className="flex items-center gap-2.5">
                <AcfanImage
                  src={post.avatar}
                  alt={post.author}
                  thumb
                  className="h-9 w-9 flex-none rounded-full object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-zinc-900">{post.author}</div>
                  <div className="text-[11px] text-zinc-500">{post.createdAt.replace("T", " ").slice(0, 16)}</div>
                </div>
              </div>

              {post.content ? (
                <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-zinc-800">
                  {post.content}
                </p>
              ) : null}

              {post.images.length > 0 ? (
                <div className="mt-3 grid grid-cols-3 gap-1.5">
                  {post.images.slice(0, 9).map((image, index) => (
                    <AcfanImage
                      key={`${post.id}-${index}`}
                      src={image}
                      zoomable
                      alt={`动态图片 ${index + 1}`}
                      thumb
                      className="aspect-square w-full rounded-xl object-cover"
                    />
                  ))}
                </div>
              ) : null}

              {post.video ? (
                <button
                  type="button"
                  className="relative mt-3 block w-full overflow-hidden rounded-xl text-left"
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onOpenPost(post.id);
                  }}
                >
                  <AcfanImage
                    src={post.video.cover}
                    alt={post.video.title || "视频"}
                    thumb
                    className="aspect-video w-full object-cover"
                  />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/20 text-white">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/55">
                      ▶
                    </span>
                  </span>
                  {post.video.isLocked ? (
                    <span className="absolute right-2 top-2 rounded bg-black/65 px-1.5 py-0.5 text-[10px] text-white">
                      付费内容
                    </span>
                  ) : null}
                </button>
              ) : null}

              {post.topics.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {post.topics.map((topic, index) => (
                    <span
                      key={`${topic.id ?? topic.name}-${index}`}
                      className="rounded-pill bg-zinc-100 px-2 py-0.5 text-[10px] text-zinc-600"
                    >
                      #{topic.name}
                    </span>
                  ))}
                </div>
              ) : null}

              <div className="mt-3 flex items-center gap-4 border-t border-zinc-100 pt-2.5 text-xs text-zinc-500">
                <button
                  type="button"
                  className={[
                    "inline-flex items-center gap-1.5 rounded-pill px-1.5 py-1 hover:bg-zinc-50",
                    post.isLiked ? "text-red-600" : "",
                  ].join(" ")}
                  onClick={(event) => {
                    event.stopPropagation();
                    void toggleLike(post);
                  }}
                >
                  <Heart className={`h-3.5 w-3.5 ${post.isLiked ? "fill-current" : ""}`} />
                  {post.likeCount}
                </button>
                <span className="inline-flex items-center gap-1.5">
                  <MessageCircle className="h-3.5 w-3.5" />
                  {post.commentCount}
                </span>
                {post.isFollowing ? (
                  <span className="ml-auto text-[10px] text-zinc-400">已关注</span>
                ) : null}
              </div>
            </article>
          ))}
          {nextPage !== null && <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadPage(nextPage, true)}
            className="h-10 w-full rounded-pill border border-zinc-300 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            {loadingMore ? "加载中…" : "加载更多"}
          </button>}
        </div>
      )}
    </div>
  );
}
