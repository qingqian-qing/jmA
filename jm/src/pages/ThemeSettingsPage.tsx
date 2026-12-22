import { useEffect, useState } from "react";
import { ArrowLeft, Check } from "lucide-react";

import { ACCENTS, getAccent, setAccent, subscribeAccent, type AccentKey } from "../settings/accent";
import { getThemePrefs, setThemePrefs, subscribeThemePrefs, type ThemeMode, type ThemePrefs } from "../settings/themePrefs";
import { getAppliedTheme, setThemeMode, subscribeTheme } from "../settings/theme";

const MODES: { mode: ThemeMode; label: string }[] = [
  { mode: "light", label: "浅色" },
  { mode: "dark", label: "深色" },
  { mode: "system", label: "自动" },
];

function SwitchItem(props: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button type="button" role="switch" aria-checked={props.checked} onClick={() => props.onChange(!props.checked)}
      className="flex w-full items-center gap-4 py-3.5 text-left">
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] text-zinc-900">{props.title}</span>
        <span className="mt-0.5 block text-[13px] leading-5 text-zinc-600">{props.description}</span>
      </span>
      <span aria-hidden className={`relative h-8 w-[52px] shrink-0 rounded-full transition-colors ${props.checked ? "bg-accent" : "bg-zinc-300 dark:bg-zinc-700"}`}>
        <span className={`absolute left-1 top-1 size-6 rounded-full bg-white shadow transition-transform ${props.checked ? "translate-x-5" : ""}`} />
      </span>
    </button>
  );
}

/** A miniature of the app in the given scheme, used as the mode preview. */
function Preview(props: { scheme: "light" | "dark" | "auto" }) {
  const card = (dark: boolean, clip?: string) => (
    <div className={`absolute inset-0 flex flex-col gap-1.5 p-2.5 ${dark ? "bg-[#1b1b1f] text-white" : "bg-[#f7f1fb] text-zinc-900"}`}
      style={clip ? { clipPath: clip } : undefined}>
      <div className={`h-6 rounded-md ${dark ? "bg-[#5b4b8a]" : "bg-[#6b5bb5]"}`} />
      <div className={`h-1.5 w-4/5 rounded-full ${dark ? "bg-[#5b4b8a]" : "bg-[#cfc3ec]"}`} />
      <div className={`h-1.5 w-3/5 rounded-full ${dark ? "bg-[#4a4a55]" : "bg-[#ddd6ee]"}`} />
      <div className={`h-1.5 w-4/5 rounded-full ${dark ? "bg-[#8a3b57]" : "bg-[#f3c6d5]"}`} />
      <div className="mt-auto flex items-center gap-1.5">
        <span className={`size-3.5 rounded-full ${dark ? "bg-[#b9a6f0]" : "bg-[#6b5bb5]"}`} />
        <span className={`h-3 flex-1 rounded-full ${dark ? "bg-[#5b4b8a]" : "bg-[#d9cff0]"}`} />
      </div>
    </div>
  );
  return (
    <div className="relative h-[150px] w-[98px] overflow-hidden rounded-[14px] border-[3px] border-zinc-300 dark:border-zinc-700">
      {props.scheme === "auto" ? (
        <>
          {card(false, "polygon(0 0, 100% 0, 0 100%)")}
          {card(true, "polygon(100% 0, 100% 100%, 0 100%)")}
        </>
      ) : card(props.scheme === "dark")}
    </div>
  );
}

export default function ThemeSettingsPage(props: { onBack: () => void; showHeader?: boolean }) {
  const [prefs, setPrefs] = useState<ThemePrefs>(getThemePrefs);
  const [accent, setAccentState] = useState<AccentKey>(getAccent);
  const [resolved, setResolved] = useState(getAppliedTheme);

  useEffect(() => subscribeThemePrefs(() => setPrefs(getThemePrefs())), []);
  useEffect(() => subscribeTheme(() => setResolved(getAppliedTheme())), []);
  useEffect(() => subscribeAccent(() => setAccentState(getAccent())), []);

  const change = (partial: Partial<ThemePrefs>) => setPrefs(setThemePrefs(partial));
  const changeMode = (mode: ThemeMode) => {
    setThemeMode(mode);
    setPrefs(getThemePrefs());
  };

  return (
    <div className="space-y-4">
      {props.showHeader !== false && (
        <div className="flex items-center gap-2">
          <button type="button" aria-label="返回设置" onClick={props.onBack} className="grid size-11 place-items-center rounded-full hover:bg-zinc-50">
            <ArrowLeft size={22} />
          </button>
          <h1 className="text-[26px] font-semibold tracking-tight">主题与色彩</h1>
        </div>
      )}

      <section className="rounded-[18px] bg-surface p-4">
        <h2 className="text-[15px] font-medium text-accent">主题</h2>
        <div className="mt-4 grid grid-cols-3 gap-3">
          {MODES.map(({ mode, label }) => {
            const selected = prefs.mode === mode;
            return (
              <button key={mode} type="button" role="radio" aria-checked={selected} onClick={() => changeMode(mode)}
                className="flex flex-col items-center gap-3">
                <Preview scheme={mode === "system" ? "auto" : mode} />
                <span className="flex items-center gap-2 text-[15px]">
                  <span aria-hidden className={`grid size-5 place-items-center rounded-full border-2 ${selected ? "border-accent" : "border-zinc-400"}`}>
                    {selected && <span className="size-2.5 rounded-full bg-accent" />}
                  </span>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-[12px] text-zinc-500">
          当前生效：{resolved === "dark" ? "深色" : "浅色"}{prefs.mode === "system" ? "（跟随系统）" : ""}
        </p>
      </section>

      <section className="divide-y divide-hairline rounded-[18px] bg-surface px-4">
        <SwitchItem title="高对比度深色主题" description="深色模式使用纯黑背景，在 AMOLED 屏幕使用纯黑背景可以省电"
          checked={prefs.blackBackground} onChange={(blackBackground) => change({ blackBackground })} />
        <SwitchItem title="播放页始终使用深色主题" description="提供更加沉浸的播放体验"
          checked={prefs.alwaysDarkPlayer} onChange={(alwaysDarkPlayer) => change({ alwaysDarkPlayer })} />
        <SwitchItem title="条目详情页使用动态主题" description="根据封面生成动态主题"
          checked={prefs.dynamicDetail} onChange={(dynamicDetail) => change({ dynamicDetail })} />
        <SwitchItem title="条目详情页动态渐变背景" description="根据封面生成动态渐变背景。开启后可能导致设备发热和耗电增加"
          checked={prefs.animatedGradient} onChange={(animatedGradient) => change({ animatedGradient })} />
        <SwitchItem title="顶栏和导航栏毛玻璃效果" description="为顶栏和导航栏使用模糊的半透明背景"
          checked={prefs.frostedGlass} onChange={(frostedGlass) => change({ frostedGlass })} />
      </section>

      <section className="rounded-[18px] bg-surface p-4">
        <h2 className="text-[15px] font-medium text-accent">主题色</h2>
        <div className="mt-3 flex flex-wrap gap-3">
          {ACCENTS.map((option) => {
            const selected = option.key === accent;
            return (
              <button key={option.key} type="button" aria-label={`主题色 ${option.label}`} aria-pressed={selected} title={option.label}
                onClick={() => setAccentState(setAccent(option.key))}
                className="grid size-9 place-items-center rounded-full border border-zinc-200 transition-transform active:scale-95"
                style={{
                  background: option.swatch,
                  boxShadow: selected ? `0 0 0 2px rgb(var(--jm-surface)), 0 0 0 4px ${option.swatch}` : undefined,
                }}>
                {selected ? <Check className="size-4 text-white" /> : null}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
