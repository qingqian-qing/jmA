import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Heart, MessageCircle } from "lucide-react";
import Loading from "../components/Loading";
import DetailComments from "../acfan/DetailComments";
import AcfanImage from "../acfan/AcfanImage";
import AcfanLoginDialog from "../acfan/AcfanLoginDialog";
import AcfanVideoPlayer from "../acfan/AcfanVideoPlayer";
import {
  DetailHeader,
  errorText,
  usePlaybackAddress,
  useLines,
  useMediaActions,
} from "../acfan/AcfanDetailUi";
import { acfanMe, acfanRequest } from "../acfan/client";
import { normalizePost, type AcfanPost } from "../acfan/mappers";

export default function CommunityPostPage() {
  const params = useParams<{ postId: string }>();
  const navigate = useNavigate();
  const postId = params.postId ?? "";
  const [post, setPost] = useState<AcfanPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [account, setAccount] = useState(() => acfanMe());
  const [loginOpen, setLoginOpen] = useState(false);
  useEffect(() => {
    if (!postId) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setPost(null);
    void (async () => {
      try {
        const payload = await acfanRequest("community/dynamic/dynamicInfo", {
          query: { dynamicId: postId },
        });
        if (cancelled) return;
        const normalized = normalizePost(payload.value, {
          domain: payload.domain,
          authImageCdn: payload.authImageCdn,
        });
        if (!normalized) throw new Error("动态解析失败");
        setPost(normalized);
      } catch (e) {
        if (!cancelled) setError(errorText(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [postId, account.account, reload]);

  const login = account.loggedIn ? undefined : () => setLoginOpen(true);
  const header = { title: "动态详情", back: () => navigate(-1), login };
  return (
    <div className="safe-area-bottom min-h-screen bg-surface pt-[var(--safe-area-top)] text-zinc-900">
      <div className="mx-auto w-full max-w-[800px]">
        {!loading && post ? (
          <Post key={post.id} initial={post} header={header} />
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
              <Loading className="min-h-[45vh]" label="正在加载动态" />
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

function Post({
  initial,
  header,
}: {
  initial: AcfanPost;
  header: { title: string; back: () => void; login?: () => void };
}) {
  const [post, setPost] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = post.video && !post.video.isLocked ? post.video.path : "";
  const { domain, picker } = useLines([], !!path);
  const { playUrl, playLoading, playError, retry } = usePlaybackAddress(
    path,
    post.video?.authKey ?? "",
    domain,
  );
  const { actions, download, downloading } = useMediaActions(
    {
      id: post.id,
      kind: "post",
      title: post.video?.title || post.content.slice(0, 60) || post.author,
      cover: post.video?.cover || post.images[0] || post.avatar,
    },
    playUrl,
    !!path,
  );
  const toggleLike = async () => {
    if (busy) return;
    if (header.login) {
      header.login();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await acfanRequest(post.isLiked ? "community/dynamic/unLike" : "community/dynamic/like", {
        method: "POST",
        body: { dynamicId: post.id },
      });
      setPost({
        ...post,
        isLiked: !post.isLiked,
        likeCount: Math.max(0, post.likeCount + (post.isLiked ? -1 : 1)),
      });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DetailHeader {...header}>{picker}</DetailHeader>
      <article className="p-4">
        <div className="flex items-center gap-3 ">
          <AcfanImage
            src={post.avatar}
            alt={post.author}
            thumb
            className="h-10 w-10 flex-none rounded-full object-cover"
          />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{post.author}</div>
            <div className="text-[11px] text-zinc-500">{post.createdAt.replace("T", " ").slice(0, 16)}</div>
          </div>
        </div>

        {post.content ? (
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-zinc-800">
            {post.content}
          </p>
        ) : null}

        {post.images.length > 0 ? (
          <div
            className={`mt-3 grid gap-2 ${post.images.length === 1 ? "grid-cols-1" : post.images.length === 2 || post.images.length === 4 ? "grid-cols-2" : "grid-cols-3"}`}
          >
            {post.images.map((image, index) => (
              <AcfanImage
                key={`post-img-${index}`}
                src={image}
                zoomable
                alt={`动态图片 ${index + 1}`}
                thumb={post.images.length > 1}
                className={
                  post.images.length === 1
                    ? "max-h-[60vh] w-full rounded-2xl object-contain"
                    : "aspect-square w-full rounded-xl object-cover"
                }
              />
            ))}
          </div>
        ) : null}

        {post.video ? (
          <div className="-mx-4 mt-3 space-y-2">
            {post.video.title ? <div className="px-4 text-[15px] font-medium">{post.video.title}</div> : null}
            <AcfanVideoPlayer
              src={post.video.isLocked ? null : playUrl}
              mediaKey={`post:${post.id}`}
              title={post.video.title || post.author}
              loading={playLoading}
              error={post.video.isLocked ? "付费内容，请在 AcFan 客户端解锁后观看" : playError}
              onRetry={path ? retry : undefined}
              onDownload={path ? download : undefined}
              downloading={downloading}
            />
          </div>
        ) : null}

        {post.topics.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {post.topics.map((topic, index) => (
              <span
                key={`${topic.id ?? topic.name}-${index}`}
                className="rounded-lg bg-accent/10 px-2.5 py-1.5 text-xs text-accent"
              >
                #{topic.name}
              </span>
            ))}
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={toggleLike}
            aria-pressed={post.isLiked}
            aria-label={post.isLiked ? "取消点赞" : "点赞"}
            className="flex h-11 items-center gap-1.5 rounded-full bg-zinc-100 px-4 text-[13px] aria-pressed:text-red-500"
          >
            <Heart size={17} className={post.isLiked ? "fill-current" : ""} />
            {post.likeCount}
          </button>
          {actions}
        </div>
        {error && (
          <p role="alert" className="mt-2 text-xs text-red-500">
            {error}
          </p>
        )}
      </article>
      <section className="border-t border-hairline p-4">
        <h2 className="mb-4 flex items-center gap-2 text-sm font-medium">
          <MessageCircle size={17} />
          评论 <span className="text-xs text-zinc-600">{post.commentCount}</span>
        </h2>
        <DetailComments kind="post" id={post.id} login={header.login} />
      </section>
    </>
  );
}
