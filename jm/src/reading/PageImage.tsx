import { RefreshCw } from "lucide-react";
import type { PagedFit } from "../settings/readerPrefs";

/**
 * 分页 / 横向连续模式里的一页图片：已处理就显示，失败给原位重试，其余是占位。
 * 图片本身 `pointer-events-none`：Android 长按图片会弹系统的「保存图片」面板。
 */
export default function PageImage(props: {
  index: number;
  processedUrl?: string;
  error?: string;
  retries?: number;
  isQueued: boolean;
  fit: PagedFit;
  onRetry: (index: number) => void;
  /** 图片真正解码后回调宽高比（宽 / 高），横向连续模式用它给页面定宽。 */
  onImageLoad?: (index: number, ratio: number) => void;
}) {
  const alt = `p${props.index + 1}`;
  if (props.error) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-sm text-red-600">
        <div>图片加载失败：{props.error}</div>
        <div className="text-xs text-red-500">重试次数：{props.retries ?? 0}</div>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-xs text-red-600 hover:bg-red-50"
          onClick={() => props.onRetry(props.index)}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          重试
        </button>
      </div>
    );
  }
  if (!props.processedUrl) {
    return (
      <div className="flex h-full w-full items-center justify-center p-3 text-sm text-zinc-500">
        {props.isQueued ? "图片队列中…" : "图片处理中…"}
      </div>
    );
  }
  return (
    <img
      src={props.processedUrl}
      alt={alt}
      draggable={false}
      decoding="async"
      onDragStart={(event) => event.preventDefault()}
      onLoad={(event) => {
        const img = event.currentTarget;
        if (img.naturalWidth && img.naturalHeight) {
          props.onImageLoad?.(props.index, img.naturalWidth / img.naturalHeight);
        }
      }}
      className={`pointer-events-none h-full w-full select-none ${
        props.fit === "cover" ? "object-cover" : "object-contain"
      }`}
    />
  );
}
