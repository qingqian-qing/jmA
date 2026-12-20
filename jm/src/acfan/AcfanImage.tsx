import { memo, useEffect, useRef, useState } from "react";
import { ImageOff } from "lucide-react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import AcfanImageViewer from "./AcfanImageViewer";

const resolvedCache = new Map<string, string>();
type Listener = (file: string | null) => void;
const pending = new Map<string, Set<Listener>>();
const active = new Map<string, Set<Listener>>();

async function fetchFile(url: string, listeners: Set<Listener>) {
  let file: string | null = null;
  try {
    const path = await invoke<string>("acfan_image_cache", { url });
    if (path) {
      file = convertFileSrc(path, "jmcache");
      resolvedCache.set(url, file);
      if (resolvedCache.size > 512) resolvedCache.delete(resolvedCache.keys().next().value!);
    }
  } catch {
    // A missing thumbnail can still fall back to the original.
  } finally {
    active.delete(url);
    for (const listener of listeners) listener(file);
    pump();
  }
}

function pump() {
  while (active.size < 4 && pending.size) {
    const [url, listeners] = pending.entries().next().value!;
    pending.delete(url);
    active.set(url, listeners);
    void fetchFile(url, listeners);
  }
}

// Native invocations cannot be aborted. Drop queued work on last unsubscribe,
// and allow a newly mounted view to join an already running invocation.
function subscribe(url: string, listener: Listener, urgent = false) {
  const listeners = active.get(url) ?? pending.get(url) ?? new Set<Listener>();
  listeners.add(listener);
  if (!active.has(url)) {
    pending.set(url, listeners);
    if (urgent && active.size < 5) {
      pending.delete(url);
      active.set(url, listeners);
      void fetchFile(url, listeners);
    } else pump();
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && pending.get(url) === listeners) pending.delete(url);
  };
}

const visibility = new WeakMap<Element, (visible: boolean) => void>();
const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(
  (entries) => {
    for (const entry of entries) visibility.get(entry.target)?.(entry.isIntersecting);
  },
  { rootMargin: "180px 0px" },
);

function thumbnail(src: string) {
  if (!src || /auth_key=|\.gif(\?|$)/i.test(src)) return src;
  try {
    const parsed = new URL(src);
    if (!parsed.pathname.endsWith("_320")) parsed.pathname += "_320";
    return parsed.toString();
  } catch {
    return src;
  }
}

type AcfanImageProps = {
  src: string;
  alt?: string;
  className?: string;
  thumb?: boolean;
  zoomable?: boolean;
};

export default memo(function AcfanImage(props: AcfanImageProps) {
  const src = props.src?.trim() ?? "";
  return <ImageContent key={`${src}:${props.thumb !== false}`} {...props} src={src} />;
});

function ImageContent({ src, alt = "", thumb = true, className = "", zoomable }: AcfanImageProps) {
  const placeholder = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState(() => thumb ? thumbnail(src) : src);
  const [file, setFile] = useState<string | null | undefined>(undefined);
  const [visible, setVisible] = useState(!observer);
  const [open, setOpen] = useState(false);
  const [original, setOriginal] = useState<string | null>(null);

  useEffect(() => {
    const node = placeholder.current;
    if (!node || !observer || file !== undefined) return;
    visibility.set(node, setVisible);
    observer.observe(node);
    return () => {
      visibility.delete(node);
      observer.unobserve(node);
    };
  }, [file]);

  useEffect(() => {
    if (!visible || !url || file !== undefined) return;
    const cached = resolvedCache.get(url) ?? resolvedCache.get(src);
    if (cached) {
      setFile(cached);
      return;
    }
    return subscribe(url, (result) => {
      if (!result && url !== src) setUrl(src);
      else setFile(result);
    });
  }, [visible, url, src, file]);

  useEffect(() => {
    if (!open || url === src) return;
    const cached = resolvedCache.get(src);
    if (cached) setOriginal(cached);
    else return subscribe(src, setOriginal, true);
  }, [open, src, url]);

  if (!src || file === null) {
    return (
      <div className={`${className} flex items-center justify-center bg-zinc-100 text-zinc-400`}
        role="img" aria-label={`${alt} 暂无图片`}>
        <ImageOff className="h-5 w-5" aria-hidden="true" />
      </div>
    );
  }
  if (!file) return <div ref={placeholder} className={`${className} bg-zinc-200`} aria-hidden="true" />;

  return (
    <>
      <img src={file} alt={alt} decoding="async" loading="lazy" draggable={false}
        className={`${className} bg-zinc-100 ${zoomable ? "cursor-zoom-in" : ""}`}
        role={zoomable ? "button" : undefined} tabIndex={zoomable ? 0 : undefined}
        onClick={zoomable ? (event) => {
          event.stopPropagation();
          setOpen(true);
        } : undefined}
        onKeyDown={zoomable ? (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          setOpen(true);
        } : undefined}
        onError={() => {
          if (resolvedCache.get(url) === file) resolvedCache.delete(url);
          if (resolvedCache.get(src) === file) resolvedCache.delete(src);
          if (url === src) setFile(null);
          else {
            setFile(undefined);
            setUrl(src);
          }
        }}
      />
      {open && <AcfanImageViewer src={original || file} preview={file} alt={alt} onClose={() => setOpen(false)} />}
    </>
  );
}
