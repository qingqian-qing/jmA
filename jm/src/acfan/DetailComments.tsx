import { useEffect, useState } from "react";
import { Send, RotateCw } from "lucide-react";
import { acfanRequest } from "./client";
import { errorText } from "./AcfanDetailUi";
import { findArray, normalizeComments, type AcfanComment } from "./mappers";
import AcfanCommentList from "./AcfanCommentList";

const pageSize = 20;

export default function DetailComments({
  kind,
  id,
  login,
}: {
  kind: "video" | "post";
  id: string;
  login?: () => void;
}) {
  const [comments, setComments] = useState<AcfanComment[]>([]);
  const [request, setRequest] = useState({ page: 1 });
  const [more, setMore] = useState(false);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const prefix = kind === "video" ? "video" : "community/dynamic";
  const idField = kind === "video" ? "videoId" : "dynamicId";

  useEffect(() => {
    let active = true;
    setPending(true);
    setError("");
    void acfanRequest(`${prefix}/commentList`, {
      query: { [idField]: id, page: request.page, pageSize },
    })
      .then((payload) => {
        if (!active) return;
        const next = normalizeComments(payload.value, payload);
        const raw = findArray(payload.value, ["data", "list", "commentList", "comments", "records", "items"]);
        const prev = request.page === 1 ? [] : comments;
        const merged = new Map([...prev, ...next].map((item) => [item.id, item]));
        setComments([...merged.values()]);
        setMore(
          merged.size > prev.length &&
            (typeof payload.value?.hasNext === "boolean" ? payload.value.hasNext : raw.length >= pageSize),
        );
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      })
      .finally(() => {
        if (active) setPending(false);
      });
    return () => {
      active = false;
    };
  }, [request, prefix, idField, id]);

  const submit = async () => {
    if (!text.trim() || sending || login) return;
    setSending(true);
    setSendError("");
    try {
      await acfanRequest(`${prefix}/saveComment`, {
        method: "POST",
        body: { [idField]: id, content: text.trim() },
      });
      setText("");
      setRequest({ page: 1 });
    } catch (e) {
      setSendError(errorText(e));
    } finally {
      setSending(false);
    }
  };
  return (
    <section className="space-y-4 pb-6">
      {login ? (
        <button
          type="button"
          onClick={login}
          className="h-11 w-full rounded-full bg-zinc-100 px-4 text-left text-sm text-zinc-600"
        >
          登录 A站后发表评论…
        </button>
      ) : (
        <div className="flex items-end gap-2">
          <textarea
            aria-label="评论内容"
            placeholder="写评论…"
            rows={1}
            disabled={sending}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="min-h-11 min-w-0 flex-1 resize-y rounded-3xl bg-zinc-100 px-4 py-3 text-sm outline-none focus:ring-1 focus:ring-accent"
          />
          <button
            type="button"
            aria-label="发送评论"
            onClick={submit}
            disabled={sending || !text.trim()}
            className="grid size-11 place-items-center rounded-full bg-accent text-accent-fg disabled:opacity-50"
          >
            <Send size={17} />
          </button>
        </div>
      )}
      {sendError && (
        <p role="alert" className="text-xs text-red-500">
          {sendError}
        </p>
      )}
      {(comments.length > 0 || (!pending && !error)) && <AcfanCommentList comments={comments} />}
      {pending ? (
        <p role="status" className="py-3 text-center text-xs text-zinc-500">
          正在加载评论…
        </p>
      ) : error ? (
        <div role="alert" className="rounded-2xl bg-zinc-100 px-3 pt-3 text-center text-xs text-zinc-600">
          <p>评论加载失败：{error}</p>
          <button
            type="button"
            className="inline-flex h-11 items-center gap-1 text-sm text-accent"
            onClick={() => setRequest({ page: request.page })}
          >
            <RotateCw size={14} />
            重试
          </button>
        </div>
      ) : (
        more && (
          <button
            type="button"
            className="h-11 w-full rounded-full bg-accent/10 text-sm text-accent"
            onClick={() => setRequest({ page: request.page + 1 })}
          >
            加载更多评论
          </button>
        )
      )}
    </section>
  );
}
