import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

/**
 * A home shelf: outlined card, 56px header (icon, title, count badge, chevron)
 * and a horizontally scrolling body of tiles.
 */

export function HomeSection(props: {
  icon: ReactNode;
  title: string;
  count?: number;
  onOpen?: () => void;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const header = (
    <>
      <span className="grid size-5 shrink-0 place-items-center text-zinc-500">{props.icon}</span>
      <span className="min-w-0 flex-1 truncate text-[16px] font-semibold text-zinc-900">{props.title}</span>
      {props.count != null && (
        <span className="jm-badge">{props.count}</span>
      )}
      {props.action}
      {props.onOpen && <ChevronRight className="size-5 shrink-0 text-zinc-500" aria-hidden />}
    </>
  );
  return (
    <section className="jm-card">
      {props.onOpen ? (
        <button type="button" onClick={props.onOpen} className="flex h-14 w-full items-center gap-3 px-4 text-left">
          {header}
        </button>
      ) : (
        <div className="flex h-14 w-full items-center gap-3 px-4">{header}</div>
      )}
      {props.children}
    </section>
  );
}

/** Cover tile with a one-line title underneath. */
export function HomeTile(props: {
  cover: ReactNode;
  title: string;
  onClick?: () => void;
  width?: number;
  /** Fill the grid column instead of using a fixed shelf width. */
  fluid?: boolean;
}) {
  const width = props.fluid ? "100%" : props.width ?? 98;
  return (
    <button type="button" onClick={props.onClick} className={`jm-tile text-left ${props.fluid ? "min-w-0" : "shrink-0"}`} style={{ width }}>
      <span className="block aspect-[98/136] w-full overflow-hidden rounded-[8px] bg-zinc-100">{props.cover}</span>
      <span className="mt-1 block w-full truncate text-center text-[12px] text-zinc-700">{props.title}</span>
    </button>
  );
}

/** Wide tile for 16:9 covers (videos). */
export function HomeWideTile(props: { cover: ReactNode; title: string; meta?: string; onClick?: () => void }) {
  return (
    <button type="button" onClick={props.onClick} className="jm-tile w-[208px] shrink-0 text-left">
      <span className="relative block aspect-video w-full overflow-hidden rounded-[8px] bg-zinc-100">{props.cover}</span>
      <span className="mt-1 block w-full truncate text-[13px] font-medium text-zinc-900">{props.title}</span>
      {props.meta && <span className="block w-full truncate text-[11px] text-zinc-500">{props.meta}</span>}
    </button>
  );
}

export function HomeShelf(props: { children: ReactNode; label: string }) {
  return (
    <div className="flex gap-2 overflow-x-auto overscroll-x-contain px-4 pb-4 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label={props.label}>
      {props.children}
    </div>
  );
}
