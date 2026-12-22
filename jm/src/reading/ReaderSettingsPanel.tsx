import { useEffect, useState, type ReactNode } from "react";
import {
  DEFAULT_READ_IMG_SCALE,
  DEFAULT_WHEEL_MULTIPLIER,
  MAX_READ_IMG_SCALE,
  MAX_WHEEL_MULTIPLIER,
  MIN_READ_IMG_SCALE,
  MIN_WHEEL_MULTIPLIER,
  getContinuousReading,
  getPageStep,
  getReadAwake,
  getReadImageScale,
  getReadImmersive,
  getReadVolumeKeys,
  getReadWheelMultiplier,
  setContinuousReading,
  setPageStep,
  setReadAwake,
  setReadImageScale,
  setReadImmersive,
  setReadVolumeKeys,
  setReadWheelMultiplier,
  subscribeSettings,
} from "../settings/userSettings";
import { hasAndroidShell } from "../platform/shell";
import {
  MAX_AUTO_SCROLL_SPEED,
  MAX_AUTO_TURN_INTERVAL,
  MAX_NIGHT_INTENSITY,
  MAX_PAGE_GAP,
  MAX_PRELOAD_COUNT,
  MIN_AUTO_SCROLL_SPEED,
  MIN_AUTO_TURN_INTERVAL,
  MIN_NIGHT_INTENSITY,
  MIN_PRELOAD_COUNT,
  NIGHT_COLORS,
  PAGE_ANIMATIONS,
  READER_BACKGROUNDS,
  READER_MODES,
  READER_ORIENTATIONS,
  TAP_ACTIONS,
  isPagedMode,
  isRtlMode,
  type NightColor,
  type PageAnimation,
  type ReaderBackground,
  type ReaderMode,
  type ReaderOrientation,
  type ReaderPrefs,
  type TapAction,
} from "../settings/readerPrefs";
import { useReaderPrefs, useUpdateReaderPrefs } from "./useReaderPrefs";

export type BookScaleControls = {
  /** 本书缩放；null 表示跟随全局 */
  local: number | null;
  effective: number;
  minPercent: number;
  maxPercent: number;
  defaultPercent: number;
  onChange: (value: number) => void;
  onReset: () => void;
  onFollow: () => void;
};

const toggleClass =
  "h-6 w-11 flex-none cursor-pointer appearance-none rounded-full bg-zinc-300 p-0.5 transition-colors before:block before:h-5 before:w-5 before:rounded-full before:bg-surface before:shadow before:transition-transform checked:bg-accent checked:before:translate-x-5 checked:before:bg-accent-fg";

function Section(props: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="rounded-[18px] bg-surface p-4">
      <h2 className="text-sm font-semibold text-accent">{props.title}</h2>
      {props.description ? <p className="mt-1 text-xs text-zinc-500">{props.description}</p> : null}
      <div className="mt-3 space-y-3">{props.children}</div>
    </section>
  );
}

function ToggleRow(props: {
  title: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="block text-sm font-medium text-zinc-900">{props.title}</span>
        {props.description ? <span className="block text-xs text-zinc-500">{props.description}</span> : null}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={props.title}
        checked={props.checked}
        className={toggleClass}
        onChange={(event) => props.onChange(event.currentTarget.checked)}
      />
    </label>
  );
}

function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  hint?: string;
}) {
  return (
    <div role="group" aria-label={props.label}>
      <div className="mb-2 text-sm text-zinc-700">{props.label}</div>
      <div className="flex flex-wrap gap-1 rounded-2xl bg-zinc-100 p-1">
        {props.options.map((option) => {
          const active = option.value === props.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              className={[
                "min-h-10 flex-1 rounded-xl px-3 text-xs font-medium transition-colors",
                active ? "bg-accent text-accent-fg" : "text-zinc-600 hover:text-zinc-900",
              ].join(" ")}
              onClick={() => props.onChange(option.value)}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      {props.hint ? <p className="mt-1 text-xs text-zinc-500">{props.hint}</p> : null}
    </div>
  );
}

function SliderRow(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="flex items-center justify-between gap-3 text-sm text-zinc-700">
        <span>{props.label}</span>
        <span className="font-medium tabular-nums text-zinc-900">{props.format(props.value)}</span>
      </span>
      <input
        type="range"
        aria-label={props.label}
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        className="mt-1 h-8 w-full accent-accent"
        onChange={(event) => props.onChange(Number(event.currentTarget.value))}
      />
      {props.hint ? <span className="mt-1 block text-xs text-zinc-500">{props.hint}</span> : null}
    </label>
  );
}

/** 老偏好（userSettings）只读不写，这里订阅它的变化，保证两边一致。 */
function useLegacyReaderSettings() {
  const [state, setState] = useState(() => ({
    imageScale: getReadImageScale(),
    wheelMultiplier: getReadWheelMultiplier(),
    continuousReading: getContinuousReading(),
    volumeKeys: getReadVolumeKeys(),
    pageStep: getPageStep(),
    awake: getReadAwake(),
    immersive: getReadImmersive(),
  }));
  useEffect(
    () =>
      subscribeSettings(() =>
        setState({
          imageScale: getReadImageScale(),
          wheelMultiplier: getReadWheelMultiplier(),
          continuousReading: getContinuousReading(),
          volumeKeys: getReadVolumeKeys(),
          pageStep: getPageStep(),
          awake: getReadAwake(),
          immersive: getReadImmersive(),
        }),
      ),
    [],
  );
  return state;
}

function describeDefaultZones(prefs: ReaderPrefs): string {
  const rtl = isRtlMode(prefs.mode);
  if (!isPagedMode(prefs.mode)) return "连续模式下，点击屏幕中间打开菜单。";
  return `分页模式默认：左 = ${rtl ? "下一页" : "上一页"}，中 = 打开菜单，右 = ${rtl ? "上一页" : "下一页"}。`;
}

/**
 * 阅读设置面板：既挂在「设置 → 漫画阅读」里，也能在阅读器内以面板打开。
 * 分组照 VeneraX：阅读模式 / 页面布局 / 自动翻页与预加载 / 手势 / 显示。
 */
export default function ReaderSettingsPanel(props: {
  /** 阅读器内才有：本书专属缩放 */
  bookScale?: BookScaleControls;
  className?: string;
}) {
  const prefs = useReaderPrefs();
  const update = useUpdateReaderPrefs();
  const legacy = useLegacyReaderSettings();
  const [android] = useState(() => hasAndroidShell());
  const paged = isPagedMode(prefs.mode);
  const rtl = isRtlMode(prefs.mode);
  const continuous = !paged;

  return (
    <div className={["space-y-3 text-zinc-900", props.className ?? ""].join(" ")}>
      <Section title="阅读模式">
        <div role="group" aria-label="阅读模式" className="grid gap-2 sm:grid-cols-2">
          {READER_MODES.map((option) => {
            const active = prefs.mode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                className={[
                  "rounded-2xl border px-3 py-2 text-left transition-colors",
                  active ? "border-accent bg-accent/10" : "border-zinc-200 hover:bg-zinc-50",
                ].join(" ")}
                onClick={() => update({ mode: option.value as ReaderMode })}
              >
                <span className="block text-sm font-medium text-zinc-900">{option.label}</span>
                <span className="block text-xs text-zinc-500">{option.hint}</span>
              </button>
            );
          })}
        </div>
        <Segmented<PageAnimation>
          label="翻页动画"
          value={prefs.pageAnimation}
          options={PAGE_ANIMATIONS}
          onChange={(pageAnimation) => update({ pageAnimation })}
          hint={paged ? undefined : "只在分页模式下生效。"}
        />
        <ToggleRow
          title="无缝连读"
          description="连续模式下预加载相邻章节，可跨章节来回滚动"
          checked={legacy.continuousReading}
          onChange={(enabled) => setContinuousReading(enabled)}
        />
      </Section>

      <Section title="页面布局">
        <div role="group" aria-label="阅读背景色">
          <div className="mb-2 text-sm text-zinc-700">阅读背景色</div>
          <div className="flex flex-wrap gap-3">
            {READER_BACKGROUNDS.map((option) => {
              const selected = prefs.background === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-label={`背景色 ${option.label}`}
                  aria-pressed={selected}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-zinc-200"
                  style={{
                    background: option.color,
                    boxShadow: selected ? "0 0 0 2px rgb(var(--jm-surface)), 0 0 0 4px rgb(var(--jm-accent))" : undefined,
                  }}
                  onClick={() => update({ background: option.value as ReaderBackground })}
                />
              );
            })}
          </div>
        </div>
        <Segmented
          label="单页填充"
          value={prefs.pagedFit}
          options={[
            { value: "contain", label: "完整显示" },
            { value: "cover", label: "裁切铺满" },
          ]}
          onChange={(pagedFit) => update({ pagedFit })}
          hint={paged ? undefined : "只在分页模式下生效。"}
        />
        <SliderRow
          label="页面间距"
          value={prefs.pageGap}
          min={0}
          max={MAX_PAGE_GAP}
          step={2}
          format={(value) => `${value}px`}
          onChange={(pageGap) => update({ pageGap })}
          hint={continuous ? undefined : "只在连续模式下生效。"}
        />
        <SliderRow
          label="图片大小"
          value={Math.round(legacy.imageScale * 100)}
          min={Math.round(MIN_READ_IMG_SCALE * 100)}
          max={Math.round(MAX_READ_IMG_SCALE * 100)}
          step={5}
          format={(value) => `${value}%`}
          onChange={(value) => setReadImageScale(value / 100)}
          hint={`全局默认 ${Math.round(DEFAULT_READ_IMG_SCALE * 100)}%`}
        />
        {props.bookScale ? (
          <div className="rounded-2xl bg-zinc-50 p-3">
            <SliderRow
              label="本书缩放"
              value={Math.round((props.bookScale.local ?? legacy.imageScale) * 100)}
              min={props.bookScale.minPercent}
              max={props.bookScale.maxPercent}
              step={5}
              format={(value) => `${value}% · 实际 ${Math.round((props.bookScale?.effective ?? 1) * 100)}%`}
              onChange={(value) => props.bookScale?.onChange(value / 100)}
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="h-10 rounded-pill bg-accent/10 px-3.5 text-[13px] text-accent"
                onClick={props.bookScale.onReset}
              >
                重置本书（{props.bookScale.defaultPercent}%）
              </button>
              <button
                type="button"
                className="h-10 rounded-pill bg-accent/10 px-3.5 text-[13px] text-accent"
                onClick={props.bookScale.onFollow}
              >
                跟随全局
              </button>
            </div>
          </div>
        ) : null}
        <div className="hidden md:block">
          <SliderRow
            label="鼠标滚轮滚动倍率"
            value={legacy.wheelMultiplier}
            min={MIN_WHEEL_MULTIPLIER}
            max={MAX_WHEEL_MULTIPLIER}
            step={0.1}
            format={(value) => `${value.toFixed(1)}x`}
            onChange={(value) => setReadWheelMultiplier(value)}
            hint={`仅对鼠标滚轮增幅，默认 ${DEFAULT_WHEEL_MULTIPLIER.toFixed(1)}x`}
          />
        </div>
      </Section>

      <Section title="自动翻页与预加载" description="自动翻页间隔 / 自动滚动速度与预加载的图片数量">
        <SliderRow
          label="自动翻页间隔"
          value={prefs.autoTurnInterval}
          min={MIN_AUTO_TURN_INTERVAL}
          max={MAX_AUTO_TURN_INTERVAL}
          step={1}
          format={(value) => `${value} 秒`}
          onChange={(autoTurnInterval) => update({ autoTurnInterval })}
          hint={paged ? undefined : "分页模式按间隔翻页；连续模式改为按速度滚动。"}
        />
        <SliderRow
          label="自动滚动速度"
          value={prefs.autoScrollSpeed}
          min={MIN_AUTO_SCROLL_SPEED}
          max={MAX_AUTO_SCROLL_SPEED}
          step={1}
          format={(value) => `${value}`}
          onChange={(autoScrollSpeed) => update({ autoScrollSpeed })}
          hint={continuous ? undefined : "只在连续模式下生效。"}
        />
        <SliderRow
          label="预加载图片数量"
          value={prefs.preloadCount}
          min={MIN_PRELOAD_COUNT}
          max={MAX_PRELOAD_COUNT}
          step={1}
          format={(value) => `${value} 张`}
          onChange={(preloadCount) => update({ preloadCount })}
        />
      </Section>

      <Section title="手势">
        <ToggleRow
          title="自定义点击分区"
          description="分页模式下左 / 中 / 右三个区域各做什么"
          checked={prefs.customTapZones}
          onChange={(enabled) =>
            update(
              enabled
                ? {
                    customTapZones: true,
                    tapZoneLeft: rtl ? "next" : "prev",
                    tapZoneRight: rtl ? "prev" : "next",
                    tapZoneCenter: prefs.tapZoneCenter,
                  }
                : { customTapZones: false },
            )
          }
        />
        {prefs.customTapZones ? (
          <div className="space-y-3 rounded-2xl bg-zinc-50 p-3">
            <Segmented<TapAction>
              label="左侧点击"
              value={prefs.tapZoneLeft}
              options={TAP_ACTIONS}
              onChange={(tapZoneLeft) => update({ tapZoneLeft })}
            />
            <Segmented<TapAction>
              label="中间点击"
              value={prefs.tapZoneCenter}
              options={TAP_ACTIONS}
              onChange={(tapZoneCenter) => update({ tapZoneCenter })}
            />
            <Segmented<TapAction>
              label="右侧点击"
              value={prefs.tapZoneRight}
              options={TAP_ACTIONS}
              onChange={(tapZoneRight) => update({ tapZoneRight })}
            />
          </div>
        ) : (
          <p className="text-xs text-zinc-500">{describeDefaultZones(prefs)}</p>
        )}
        <ToggleRow
          title="音量键翻页"
          description="阅读时用音量键上一页 / 下一页"
          checked={legacy.volumeKeys}
          onChange={(enabled) => setReadVolumeKeys(enabled)}
        />
        {legacy.volumeKeys ? (
          <SliderRow
            label="翻页距离"
            value={legacy.pageStep}
            min={50}
            max={100}
            step={1}
            format={(value) => `屏幕高度的 ${value}%`}
            onChange={(value) => setPageStep(value)}
            hint="连续模式按屏幕高度的比例滚动；分页模式直接翻页。"
          />
        ) : null}
      </Section>

      <Section title="显示">
        <ToggleRow
          title="夜间模式"
          description="在页面上叠一层可调颜色与强度的滤镜"
          checked={prefs.nightMode}
          onChange={(nightMode) => update({ nightMode })}
        />
        {prefs.nightMode ? (
          <div className="space-y-3 rounded-2xl bg-zinc-50 p-3">
            <div role="group" aria-label="夜间模式颜色">
              <div className="mb-2 text-sm text-zinc-700">夜间模式颜色</div>
              <div className="flex flex-wrap gap-3">
                {NIGHT_COLORS.map((option) => {
                  const selected = prefs.nightColor === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-label={`夜间模式颜色 ${option.label}`}
                      aria-pressed={selected}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-zinc-200"
                      style={{
                        background: option.color,
                        boxShadow: selected ? "0 0 0 2px rgb(var(--jm-surface)), 0 0 0 4px rgb(var(--jm-accent))" : undefined,
                      }}
                      onClick={() => update({ nightColor: option.value as NightColor })}
                    />
                  );
                })}
              </div>
            </div>
            <SliderRow
              label="夜间模式强度"
              value={prefs.nightIntensity}
              min={MIN_NIGHT_INTENSITY}
              max={MAX_NIGHT_INTENSITY}
              step={0.05}
              format={(value) => `${Math.round(value * 100)}%`}
              onChange={(nightIntensity) => update({ nightIntensity })}
            />
          </div>
        ) : null}
        <ToggleRow
          title="显示页码"
          description="在屏幕上显示当前页码"
          checked={prefs.showPageNumber}
          onChange={(showPageNumber) => update({ showPageNumber })}
        />
        <Segmented<ReaderOrientation>
          label="屏幕方向"
          value={prefs.orientation}
          options={READER_ORIENTATIONS}
          onChange={(orientation) => update({ orientation })}
          hint="只在阅读时生效，离开阅读器后交还给系统。"
        />
        {android ? (
          <>
            <ToggleRow
              title="阅读时屏幕常亮"
              checked={legacy.awake}
              onChange={(enabled) => setReadAwake(enabled)}
            />
            <ToggleRow
              title="沉浸式阅读"
              description="阅读时隐藏状态栏与导航栏"
              checked={legacy.immersive}
              onChange={(enabled) => setReadImmersive(enabled)}
            />
          </>
        ) : null}
      </Section>
    </div>
  );
}
