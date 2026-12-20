import AcfanImage from "./AcfanImage";
import type { AcfanComment } from "./mappers";

function CommentRow(props: { comment: AcfanComment; nested?: boolean }) {
  const { comment } = props;
  return (
    <div className={props.nested ? "mt-2 border-l-2 border-zinc-200 pl-3" : ""}>
      <div className="flex gap-2.5">
        <AcfanImage
          src={comment.avatar}
          alt={comment.author}
          thumb
          className="h-8 w-8 flex-none rounded-full object-cover"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xs font-medium text-zinc-900">{comment.author}</span>
            <span className="text-[10px] text-zinc-400">{comment.createdAt}</span>
          </div>
          <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-zinc-700">
            {comment.content}
          </p>
          {comment.images.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {comment.images.map((image, index) => (
                <AcfanImage
                  key={`${comment.id}-img-${index}`}
                  src={image}
                  alt="评论图片"
                  zoomable
                  thumb
                  className="h-16 w-16 rounded-md object-cover"
                />
              ))}
            </div>
          ) : null}
          <div className="mt-1 flex items-center gap-3 text-[10px] text-zinc-400">
            <span>赞 {comment.likeCount}</span>
            {comment.replyCount > 0 ? <span>回复 {comment.replyCount}</span> : null}
          </div>
          {comment.replies.map((reply) => (
            <CommentRow key={reply.id} comment={reply} nested />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function AcfanCommentList(props: { comments: AcfanComment[] }) {
  if (!props.comments.length) {
    return <div className="py-4 text-center text-xs text-zinc-500">还没有评论</div>;
  }
  return (
    <div className="space-y-4">
      {props.comments.map((comment) => (
        <CommentRow key={comment.id} comment={comment} />
      ))}
    </div>
  );
}
