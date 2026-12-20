import { lazy, useEffect, useState } from "react";
import type { ComponentProps } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Bookmark, Clock3, Download, Film, FolderOpen, X } from "lucide-react";
import type { Session } from "../auth/session";
import { getSourceMode } from "../source";
import { shellBridge } from "../platform/shell";
import ConfirmDialog from "../components/ConfirmDialog";
import { libraryEvent, removeRecord, savedVideos, videoKey } from "../library";
import type { LibraryTab, SavedVideo, VideoEntry } from "../library";
import AcfanImage from "../acfan/AcfanImage";
import { acfanMe, acfanRequest } from "../acfan/client";
import { findArray, normalizeVideo } from "../acfan/mappers";

const FavoritesPage = lazy(() => import("./FavoritesPage"));
const HistoryPage = lazy(() => import("./HistoryPage"));
const CachedPage = lazy(() => import("./CachedPage"));
const tabs = [
  { id: "favorites", title: "收藏", icon: Bookmark },
  { id: "history", title: "历史", icon: Clock3 },
  { id: "downloads", title: "下载", icon: Download },
] as const;

export default function LibraryPage(props: { session: Session; onAuthExpired: () => void }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = location.pathname + location.search;
  const tab = tabs.find(item => item.id === params.get("tab"))?.id ?? "favorites";
  const video = (params.get("source") || getSourceMode()) === "acfan";
  const source = video ? "acfan" : "jm";
  const cloud = video && tab !== "downloads" && params.get("scope") === "cloud";
  const comicProps: ComponentProps<typeof FavoritesPage> = {
    ...props,
    onOpenComic: aid => navigate(`/detail/${encodeURIComponent(aid)}`, { state: { fromPath } }),
    onOpenReader: (aid, chapterId, chapterTitle, chapters, startPage) => {
      navigate(`/reading/${encodeURIComponent(aid)}/${encodeURIComponent(chapterId)}`, {
        state: { chapterTitle, chapters, startPage, fromPath, homeSub: "library", returnTo: { path: fromPath, historyBack: true } },
      });
    },
  };
  return (
    <main className="min-w-0 space-y-4 pb-5">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-[28px] font-bold tracking-tight">书架</h1>
        <div className="flex rounded-full bg-surface p-1 text-sm" role="group" aria-label="资料来源">
          {(["jm", "acfan"] as const).map(key => (
            <button key={key} type="button" aria-pressed={source === key}
              className="h-9 rounded-full px-3 text-zinc-600 aria-pressed:bg-accent/10 aria-pressed:font-semibold aria-pressed:text-accent"
              onClick={() => { if (source !== key) setParams({ source: key, tab }, { replace: true }); }}>
              {key === "jm" ? "漫画" : "视频"}
            </button>
          ))}
        </div>
      </header>
      <nav aria-label="资料分类" className="flex border-b border-hairline">
        {tabs.map(({ id, title, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={tab === id}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 border-b-2 border-transparent text-sm text-zinc-600 aria-pressed:border-accent aria-pressed:font-semibold aria-pressed:text-accent"
            onClick={() => { if (tab !== id) setParams({ source, tab: id, scope: params.get("scope") ?? "local" }, { replace: true }); }}>
            <Icon size={16} />{id === "downloads" && !video ? "缓存" : title}
          </button>
        ))}
      </nav>
      {video ? <>
        {tab !== "downloads" && <div className="flex gap-2" role="group" aria-label="存储位置">
          {[false, true].map(remote => (
            <button key={String(remote)} type="button" aria-pressed={cloud === remote}
              className="min-h-10 rounded-full bg-surface px-4 text-sm aria-pressed:bg-zinc-900 aria-pressed:text-zinc-100"
              onClick={() => setParams({ source, tab, scope: remote ? "cloud" : "local" }, { replace: true })}>
              {remote ? "A站账号" : "本机"}
            </button>
          ))}
        </div>}
        {cloud ? <AccountVideos key={tab} tab={tab} /> : <LocalVideos key={tab} tab={tab} />}
      </> : tab === "favorites" ? <FavoritesPage {...comicProps} />
        : tab === "history" ? <HistoryPage {...comicProps} /> : <CachedPage {...comicProps} />}
    </main>
  );
}

function VideoRow({ item, subtitle, onRemove, onOpen }: {
  item: VideoEntry; subtitle: string; onRemove?: () => void; onOpen?: () => void;
}) {
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  const route = item.kind === "post" ? "/video/community/" : "/video/";
  return <li className="flex items-center gap-1 px-3 py-2.5">
    <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left"
      onClick={() => navigate(route + encodeURIComponent(item.id), { state: { background: { pathname, search, hash } } })}>
      <span className="grid aspect-video w-[30%] max-w-36 flex-none place-items-center overflow-hidden rounded-xl bg-zinc-100 text-zinc-500">
        {item.cover ? <AcfanImage src={item.cover} alt="" className="h-full w-full object-cover" /> : <Film size={18} />}
      </span>
      <span className="min-w-0">
        <span className="line-clamp-2 break-words text-sm font-medium">{item.title}</span>
        <span className="mt-1 block truncate text-xs text-zinc-500">{subtitle}</span>
      </span>
    </button>
    {onOpen && <button className="grid size-10 place-items-center text-accent" aria-label={`打开文件 ${item.title}`} onClick={onOpen}><FolderOpen size={19} /></button>}
    {onRemove && <button className="grid size-10 place-items-center text-zinc-500" aria-label={`移除记录 ${item.title}`} onClick={onRemove}><X size={16} /></button>}
  </li>;
}

function LocalVideos({ tab }: { tab: LibraryTab }) {
  const [rows, setRows] = useState(() => savedVideos(tab));
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<SavedVideo | null>(null);
  useEffect(() => {
    const refresh = () => setRows(savedVideos(tab));
    window.addEventListener(libraryEvent, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(libraryEvent, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [tab]);
  const open = (path: string) => {
    setMessage("");
    try { if (shellBridge()?.openDownload?.(path)) return; } catch { /* use the saved location below */ }
    setMessage(`无法打开，请在文件管理器中查看：${path}`);
  };
  return <section className="space-y-3">
    <ConfirmDialog open={!!pending} title={tab === "favorites" ? "取消这项本机收藏？" : "移除这条记录？"}
      description={tab === "downloads" ? "移除记录不会删除已下载文件。" : pending?.title}
      confirmLabel="移除" onCancel={() => setPending(null)} onConfirm={() => {
        if (pending) setMessage(removeRecord(tab, pending) ? "" : "未能移除记录");
        setPending(null);
      }} />
    <p className="text-xs text-zinc-500">{tab === "downloads" ? "本机下载记录 · 点文件夹打开，移除记录不会删除文件" : tab === "favorites" ? "收藏仅保存在本机，不会同步到 A站" : "本机最近浏览 · 最多 300 条"}</p>
    {message && <p role="status" className="break-all text-sm text-accent">{message}</p>}
    {rows.length ? <ul className="divide-y divide-hairline rounded-2xl bg-surface">
      {rows.map(item => <VideoRow key={item.path ?? videoKey(item)} item={item}
        subtitle={item.path ?? `${item.kind === "post" ? "动态" : "视频"} · ${new Date(item.at).toLocaleString()}`}
        onOpen={item.path ? () => open(item.path!) : undefined} onRemove={() => setPending(item)} />)}
    </ul> : <p className="py-12 text-center text-sm text-zinc-500">暂无本机记录</p>}
  </section>;
}

function AccountVideos({ tab }: { tab: LibraryTab }) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [rows, setRows] = useState<VideoEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const account = acfanMe().account;
  useEffect(() => {
    if (!account) return;
    let active = true;
    setLoading(true);
    setError("");
    setRows([]);
    const history = tab === "history";
    void acfanRequest(history ? "userBrowse/list" : "video/likeList", {
      auth: true, query: { page, pageSize: 20, ...(history ? { type: 1 } : {}) },
    }).then(payload => {
      if (!active) return;
      const raw = findArray(payload.value, ["videoList", "list", "records", "rows", "items", "videos", "data"]);
      const videos = new Map<string, VideoEntry>();
      for (const row of raw) {
        const object = row as { video?: unknown; videoInfo?: unknown } | null;
        const video = normalizeVideo(object?.video ?? object?.videoInfo ?? row, payload);
        if (video) videos.set(video.id, { id: video.id, title: video.title, cover: video.banner || video.cover });
      }
      if (raw.length && !videos.size) throw new Error("无法解析 A站记录");
      setRows([...videos.values()]);
      setMore(raw.length >= 20);
    }).catch(() => { if (active) setError("读取 A站账号记录失败，请重试或切换到本机。"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [account, page, retry, tab]);
  if (!account) return <p className="py-12 text-center text-sm text-zinc-500">请在 A站首页登录后查看账号记录</p>;
  return <section className="space-y-3 text-sm">
    <p className="text-xs text-zinc-500">{account} · 只读{tab === "history" ? "浏览记录" : "喜欢列表"}</p>
    {loading ? <p role="status">加载中…</p> : error ? <button onClick={() => setRetry(n => n + 1)} className="p-3 text-accent">{error}</button>
      : rows.length ? <ul className="divide-y divide-hairline rounded-2xl bg-surface">{rows.map(item => <VideoRow key={item.id} item={item} subtitle="A站视频" />)}</ul>
      : <p className="py-12 text-center text-zinc-500">暂无账号记录</p>}
    {(page > 1 || more) && <div className="flex items-center justify-center gap-4">
      <button disabled={loading || page < 2} className="p-3 disabled:opacity-40" onClick={() => setPage(page - 1)}>上一页</button>
      {page}
      <button disabled={loading || !!error || !more} className="p-3 disabled:opacity-40" onClick={() => setPage(page + 1)}>下一页</button>
    </div>}
  </section>;
}
