import { useEffect, useRef, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { registerBackHandler } from "../platform/shell";

type Point = { x: number; y: number };
type Props = { src: string; preview: string; alt: string; onClose: () => void };

function measure(points: Map<number, Point>) {
  const [a, b = a] = points.values();
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}

export default function AcfanImageViewer({ src, preview, alt, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const transform = useRef({ x: 0, y: 0, scale: 1 });

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const remove = registerBackHandler(() => {
      node.close();
      return true;
    });
    return () => {
      remove();
      document.body.style.overflow = previous;
      node.close();
    };
  }, []);

  function move(event: PointerEvent<HTMLDivElement>) {
    const points = pointers.current;
    const img = image.current;
    if (!points.has(event.pointerId) || !img || !img.naturalWidth) return;
    const before = measure(points);
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = measure(points);
    const old = transform.current;
    const scale = Math.min(8, Math.max(1, old.scale * after.distance / before.distance));
    const rect = event.currentTarget.getBoundingClientRect();
    const fit = Math.min(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
    // Keep the point under the pinch midpoint fixed as the distance changes.
    function axis(from: number, to: number, offset: number, center: number, overflow: number) {
      const next = to - center - (from - center - offset) * scale / old.scale;
      const limit = Math.max(0, overflow / 2);
      return Math.min(limit, Math.max(-limit, next));
    }
    const x = axis(before.x, after.x, old.x, rect.left + rect.width / 2, img.naturalWidth * fit * scale - rect.width);
    const y = axis(before.y, after.y, old.y, rect.top + rect.height / 2, img.naturalHeight * fit * scale - rect.height);
    transform.current = { x, y, scale };
    img.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
  }

  return createPortal(
    <dialog ref={dialog} aria-label={alt || "图片预览"}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none overflow-hidden border-0 bg-black p-0 text-white"
      onClick={(event) => event.stopPropagation()}
      onClose={(event) => { if (!event.currentTarget.open) onClose(); }}>
      <div className="h-full w-full touch-none select-none overflow-hidden"
        onPointerDown={(event) => {
          if (pointers.current.size >= 2 || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        }}
        onPointerMove={move}
        onLostPointerCapture={(event) => pointers.current.delete(event.pointerId)}>
        <img ref={image} src={src} alt={alt} draggable={false}
          className="pointer-events-none h-full w-full object-contain"
          onError={(event) => {
            if (event.currentTarget.getAttribute("src") !== preview) event.currentTarget.src = preview;
          }} />
      </div>
      <button type="button" aria-label="关闭图片预览" onClick={onClose}
        className="absolute right-4 rounded-full bg-black/70 p-3 text-white"
        style={{ top: "calc(env(safe-area-inset-top, 0px) + 1rem)" }}>
        <X className="h-6 w-6" />
      </button>
    </dialog>, document.body,
  );
}
