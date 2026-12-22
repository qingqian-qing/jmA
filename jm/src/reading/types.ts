import type { ReadImage } from "../sources/readingAdapter";

/** 每一页图片的处理结果：成功是可直接显示的 URL，失败是错误信息。 */
export type ProcessedMap = Record<number, { url?: string; error?: string; retries?: number }>;

export type Ref<T> = { current: T };

export type ChapterMeta = {
  chapterId: string;
  chapterSort?: string;
  chapterName: string;
};

/** 阅读器里一屏/一页图片的渲染状态，分页与横向连续模式共用。 */
export type PageImageProps = {
  image: ReadImage;
  index: number;
  processedUrl?: string;
  error?: string;
  retries?: number;
  isQueued: boolean;
  onRetry: (index: number) => void;
};
