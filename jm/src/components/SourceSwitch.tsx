import { BookOpen, Film } from "lucide-react";
import { useSourceMode } from "../source";

const options = [
  { id: "jm", label: "漫画", hint: "JM 漫画", Icon: BookOpen },
  { id: "acfan", label: "视频", hint: "A站视频", Icon: Film },
] as const;

export default function SourceSwitch() {
  const [source, setSource] = useSourceMode();
  return (
    <div role="group" aria-label="首页来源" className="relative grid w-[184px] grid-cols-2 rounded-full bg-zinc-50 p-1">
      <span aria-hidden="true" className={`absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-surface shadow-sm motion-safe:transition-transform motion-safe:duration-200 ${source === "acfan" ? "translate-x-full" : ""}`} />
      {options.map(({ id, label, hint, Icon }) => (
        <button
          key={id}
          type="button"
          title={hint}
          aria-pressed={source === id}
          onClick={() => { if (source !== id) setSource(id); }}
          className={`relative flex h-10 min-w-14 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-colors ${
            source === id ? "text-accent" : "text-zinc-600 hover:text-zinc-900"
          }`}
        >
          <Icon className="size-[18px]" aria-hidden="true" />{label}
        </button>
      ))}
    </div>
  );
}

export const homeSearchClass = "flex h-11 min-w-0 flex-1 items-center gap-2 rounded-[14px] bg-zinc-50 pl-3.5 text-sm text-zinc-600 focus-within:ring-2 focus-within:ring-accent/40";
export const homeTabClass = "h-10 flex-none rounded-full px-3 text-sm font-medium text-zinc-600 transition-colors hover:text-zinc-900 aria-pressed:bg-accent/10 aria-pressed:font-semibold aria-pressed:text-accent";
