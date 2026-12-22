import { Eye, EyeOff, Minus, Plus } from "lucide-react";
import type { HomeLayoutItem } from "../settings/homeLayout";

/**
 * Home layout editor: reorder sections and hide the ones you do not need.
 * The order and visibility are stored per source.
 */
export default function HomeLayoutEditor(props: {
  layout: HomeLayoutItem[];
  titles: Record<string, string>;
  onChange: (next: HomeLayoutItem[]) => void;
  onReset: () => void;
  onDone: () => void;
}) {
  const move = (index: number, delta: number) => {
    const next = [...props.layout];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    props.onChange(next);
  };
  const toggle = (index: number) => {
    const next = [...props.layout];
    next[index] = { ...next[index], visible: !next[index].visible };
    props.onChange(next);
  };
  return (
    <div className="jm-card overflow-hidden">
      <div className="flex items-center gap-2 border-b border-hairline px-4 py-3">
        <span className="flex-1 text-[15px] font-semibold">编辑主页</span>
        <button type="button" onClick={props.onReset} className="rounded-full px-3 py-1.5 text-[13px] text-zinc-600 hover:bg-zinc-50">重置</button>
        <button type="button" onClick={props.onDone} className="rounded-full bg-accent px-4 py-1.5 text-[13px] font-semibold text-accent-fg">完成</button>
      </div>
      <ul>
        {props.layout.map((item, index) => (
          <li key={item.id} className="flex items-center gap-3 px-4 py-2.5">
            <span className="min-w-0 flex-1 truncate text-[15px] text-zinc-900">{props.titles[item.id] ?? item.id}</span>
            <button type="button" aria-label="上移" disabled={index === 0} onClick={() => move(index, -1)}
              className="grid size-9 place-items-center rounded-full text-zinc-600 disabled:opacity-30">
              <Minus className="size-4 rotate-90" aria-hidden />
            </button>
            <button type="button" aria-label="下移" disabled={index === props.layout.length - 1} onClick={() => move(index, 1)}
              className="grid size-9 place-items-center rounded-full text-zinc-600 disabled:opacity-30">
              <Plus className="size-4 rotate-90" aria-hidden />
            </button>
            <button type="button" aria-label={item.visible ? "隐藏该栏目" : "显示该栏目"} onClick={() => toggle(index)}
              className="grid size-9 place-items-center rounded-full text-zinc-600">
              {item.visible ? <Eye className="size-4" aria-hidden /> : <EyeOff className="size-4" aria-hidden />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
