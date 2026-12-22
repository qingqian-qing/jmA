import { useCallback, useEffect, useState } from "react";
import { useDetailTheme } from "../settings/dynamicColor";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Heart, ListVideo, Play } from "lucide-react";
import Loading from "../components/Loading";
import AcfanImage from "../acfan/AcfanImage";
import AcfanLoginDialog from "../acfan/AcfanLoginDialog";
import AcfanVideoPlayer from "../acfan/AcfanVideoPlayer";
import {
  DetailHeader,
  errorText,
  useLines,
  useMediaActions,
  usePlaybackAddress,
} from "../acfan/AcfanDetailUi";
import DetailComments from "../acfan/DetailComments";
import { acfanMe, acfanRequest } from "../acfan/client";
import { normalizeDetail, type AcfanDetail, type AcfanEpisode } from "../acfan/mappers";

export default function VideoDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [reload, setReload] = useState(0);
  const [loaded, setDetail] = useState<{ id: string; video: AcfanDetail } | null>(null);
  const detail = loaded?.id === id ? loaded.video : null;
  const detailTheme = useDetailTheme(detail?.cover || detail?.banner);
  const [episodes, setEpisodes] = useState<AcfanEpisode[]>([]);
  const [error, setError] = useState("");
  const [account, setAccount] = useState(acfanMe);
  const [loginOpen, setLoginOpen] = useState(false);
  const login = account.loggedIn ? undefined : () => setLoginOpen(true);
  const choose = useCallback(
    (episode: string) => {
      if (episode !== id)
        navigate(`/video/${encodeURIComponent(episode)}`, { replace: true, state: location.state });
    },
    [id, navigate, location.state],
  );

  useEffect(() => {
    let active = true;
    setError("");
    setDetail(null);
    void acfanRequest("video/getVideoById", { query: { videoId: id } })
      .then((payload) => {
        if (!active) return;
        const video = normalizeDetail(payload.value, payload);
        if (!video) throw new Error("视频详情解析失败");
        setEpisodes((previous) => {
          const next = [...new Map(video.episodes.map((item) => [item.id, item])).values()];
          return previous.some((ep) => ep.id === id) && previous.length > next.length ? previous : next;
        });
        setDetail({ id, video });
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [id, account.account, reload]);

  const header = { title: "视频详情", back: () => navigate(-1), login };
  return (
    <div style={detailTheme.style} className={`safe-area-bottom min-h-screen pt-[var(--safe-area-top)] text-zinc-900 ${detailTheme.gradient ? "jm-detail-gradient" : "bg-surface"}`}>
      <div className="mx-auto w-full max-w-[1100px]">
        {detail ? (
          <Watch key={id} detail={detail} episodes={episodes} choose={choose} header={header} />
        ) : (
          <>
            <DetailHeader {...header} />
            {error ? (
              <div role="alert" className="p-6 text-center text-sm text-zinc-600">
                {error}
                <button
                  type="button"
                  className="ml-3 h-11 text-accent"
                  onClick={() => setReload((n) => n + 1)}
                >
                  重试
                </button>
              </div>
            ) : (
              <Loading className="min-h-[45vh]" label="正在加载视频详情" />
            )}
          </>
        )}
      </div>
      <AcfanLoginDialog
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onLoggedIn={() => setAccount(acfanMe())}
      />
    </div>
  );
}

function Watch({
  detail,
  episodes,
  choose,
  header,
}: {
  detail: AcfanDetail;
  episodes: AcfanEpisode[];
  choose: (id: string) => void;
  header: { title: string; back: () => void; login?: () => void };
}) {
  const [tab, setTab] = useState<"intro" | "comments">("intro");
  const [visited, setVisited] = useState(false);
  const path = detail.canWatch ? detail.videoUrl || detail.hevcVideoUrl : "";
  const { domain, picker } = useLines(detail.cdnList, !!path);
  const { playUrl, playLoading, playError, retry } = usePlaybackAddress(path, detail.authKey, domain);
  const { actions, download, downloading } = useMediaActions(
    { id: detail.id, title: detail.title, cover: detail.cover || detail.banner, kind: "video" },
    playUrl,
    !!path,
  );
  const error = !detail.canWatch
    ? "当前账号没有此视频的播放权限"
    : !path
      ? "当前视频没有可用播放源"
      : playError;
  return (
    <>
      <DetailHeader {...header}>{picker}</DetailHeader>
      <div className="grid items-start min-[850px]:grid-cols-[minmax(0,1.7fr)_minmax(320px,1fr)]">
        <div className="min-w-0 min-[850px]:sticky min-[850px]:top-[var(--safe-area-top)]">
          <AcfanVideoPlayer
            src={playUrl}
            mediaKey={detail.id}
            title={detail.title}
            loading={playLoading}
            error={error}
            onRetry={path ? retry : undefined}
            onDownload={path ? download : undefined}
            downloading={downloading}
            episodes={episodes}
            onSelectEpisode={choose}
          />
        </div>
        <div className="min-w-0 px-4 pb-6">
          <div
            className="flex items-center gap-6 border-b border-hairline"
            role="group"
            aria-label="视频信息"
          >
            {(["intro", "comments"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={tab === value}
                onClick={() => {
                  setTab(value);
                  if (value === "comments") setVisited(true);
                }}
                className="relative h-12 px-1 text-sm font-medium text-zinc-600 aria-pressed:text-accent"
              >
                {value === "intro" ? (
                  "简介"
                ) : (
                  <>
                    评论 <span className="text-xs tabular-nums">{detail.commentCount}</span>
                  </>
                )}
                {tab === value && (
                  <span className="absolute inset-x-1 bottom-0 h-[3px] rounded-t-full bg-accent" />
                )}
              </button>
            ))}
          </div>
          <section hidden={tab !== "intro"} className="space-y-4 pt-4">
            <div>
              <h2 className="break-words text-base font-semibold leading-6">{detail.title}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs tabular-nums text-zinc-600">
                <span className="flex items-center gap-1">
                  <Play size={14} />
                  {detail.watchCount.toLocaleString()}
                </span>
                <span className="flex items-center gap-1">
                  <Heart size={14} />
                  {detail.likeCount.toLocaleString()}
                </span>
                <time>{detail.createdAt.slice(0, 10)}</time>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="mr-auto flex min-w-0 flex-1 items-center gap-2">
                <AcfanImage
                  zoomable
                  src={detail.cover || detail.banner}
                  alt={detail.title}
                  thumb={false}
                  className="size-10 shrink-0 rounded-full object-cover"
                />
                <span className="truncate text-[13px] font-medium">{detail.uploader || "AcFan"}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">{actions}</div>
            {episodes.length > 1 && (
              <section className="rounded-3xl bg-zinc-100 p-3">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-medium">
                  <ListVideo size={18} />
                  选集<span className="ml-auto text-xs text-zinc-500">共 {episodes.length} 集</span>
                </h3>
                <div className="flex max-h-44 flex-wrap gap-2 overflow-y-auto">
                  {episodes.map((ep) => (
                    <button
                      key={ep.id}
                      type="button"
                      aria-pressed={ep.id === detail.id}
                      disabled={ep.id === detail.id}
                      onClick={() => choose(ep.id)}
                      className="min-h-11 max-w-full truncate rounded-2xl bg-surface px-4 text-[13px] aria-pressed:bg-accent aria-pressed:text-accent-fg"
                    >
                      {ep.title}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {detail.synopsis && (
              <p className="whitespace-pre-wrap break-words text-[14px] leading-6 text-zinc-700">
                {detail.synopsis}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {detail.tags.map((tag) => (
                <span key={tag} className="rounded-xl bg-zinc-100 px-3 py-1.5 text-xs text-zinc-600">
                  {tag}
                </span>
              ))}
            </div>
          </section>
          <div hidden={tab !== "comments"} className="pt-4">
            {visited && <DetailComments kind="video" id={detail.id} login={header.login} />}
          </div>
        </div>
      </div>
    </>
  );
}
