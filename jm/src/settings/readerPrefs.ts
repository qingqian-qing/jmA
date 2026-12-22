/**
 * 阅读器偏好（「设置 → 漫画阅读」与阅读器内的设置面板共用）。
 *
 * 设计参照 VeneraX 的阅读设置，但只保留本项目真正实现了的项：每一项都会改变
 * 阅读器的行为，没有空壳开关。全部偏好落在 localStorage 的一个键里，写入后
 * 广播 `jm:reader-prefs`，阅读页与设置页都订阅它，所以两边永远一致。
 *
 * 老偏好（图片大小、并发数、滚轮倍率、音量键、沉浸式、屏幕常亮、无缝连读…）
 * 仍然在 `userSettings.ts`，这里只读不写。
 */

export type ReaderMode =
  | "continuousTopToBottom"
  | "galleryLeftToRight"
  | "galleryRightToLeft"
  | "continuousLeftToRight";

export type PageAnimation = "none" | "slide" | "fade";
export type TapAction = "prev" | "next" | "menu" | "none";
export type NightColor = "warm" | "black" | "red";
export type ReaderOrientation = "auto" | "portrait" | "landscape";
export type ReaderBackground = "white" | "gray" | "black" | "sepia" | "green";
export type PagedFit = "contain" | "cover";

export type ReaderPrefs = {
  /** 阅读模式 */
  mode: ReaderMode;
  /** 分页模式的翻页动画 */
  pageAnimation: PageAnimation;
  /** 阅读背景色 */
  background: ReaderBackground;
  /** 分页模式：完整显示（contain）还是裁切铺满（cover） */
  pagedFit: PagedFit;
  /** 连续模式的页面间距（px） */
  pageGap: number;
  /** 预加载的图片数量 */
  preloadCount: number;
  /** 自动翻页间隔（秒，分页模式） */
  autoTurnInterval: number;
  /** 自动滚动速度（连续模式，1–10） */
  autoScrollSpeed: number;
  /** 是否自定义点击分区；关闭时左右分区跟随阅读方向 */
  customTapZones: boolean;
  tapZoneLeft: TapAction;
  tapZoneCenter: TapAction;
  tapZoneRight: TapAction;
  /** 夜间模式 */
  nightMode: boolean;
  nightColor: NightColor;
  nightIntensity: number;
  /** 屏幕页码提示 */
  showPageNumber: boolean;
  /** 屏幕方向 */
  orientation: ReaderOrientation;
};

export const DEFAULT_READER_PREFS: ReaderPrefs = {
  mode: "continuousTopToBottom",
  pageAnimation: "slide",
  background: "gray",
  pagedFit: "contain",
  pageGap: 0,
  // 纵向连续模式原先固定预渲染 12 张，保持不变。
  preloadCount: 12,
  autoTurnInterval: 5,
  autoScrollSpeed: 3,
  customTapZones: false,
  tapZoneLeft: "prev",
  tapZoneCenter: "menu",
  tapZoneRight: "next",
  nightMode: false,
  nightColor: "warm",
  nightIntensity: 0.45,
  showPageNumber: true,
  orientation: "auto",
};

export const MIN_PRELOAD_COUNT = 1;
export const MAX_PRELOAD_COUNT = 16;
export const MIN_AUTO_TURN_INTERVAL = 1;
export const MAX_AUTO_TURN_INTERVAL = 30;
export const MIN_AUTO_SCROLL_SPEED = 1;
export const MAX_AUTO_SCROLL_SPEED = 10;
export const MIN_NIGHT_INTENSITY = 0.1;
export const MAX_NIGHT_INTENSITY = 0.85;
export const MAX_PAGE_GAP = 24;

const KEY = "jm_reader_prefs_v1";
export const READER_PREFS_EVENT = "jm:reader-prefs";

export const READER_MODES: { value: ReaderMode; label: string; hint: string }[] = [
  { value: "continuousTopToBottom", label: "连续 · 从上到下", hint: "整章纵向滚动，可跨章连读" },
  { value: "galleryLeftToRight", label: "分页 · 从左到右", hint: "单页铺满，向左滑动翻到下一页" },
  { value: "galleryRightToLeft", label: "分页 · 从右到左", hint: "单页铺满，向右滑动翻到下一页" },
  { value: "continuousLeftToRight", label: "连续 · 左右", hint: "整章横向连续滚动" },
];

export const PAGE_ANIMATIONS: { value: PageAnimation; label: string }[] = [
  { value: "none", label: "无" },
  { value: "slide", label: "滑动" },
  { value: "fade", label: "淡入" },
];

export const TAP_ACTIONS: { value: TapAction; label: string }[] = [
  { value: "prev", label: "上一页" },
  { value: "next", label: "下一页" },
  { value: "menu", label: "打开菜单" },
  { value: "none", label: "无动作" },
];

export const NIGHT_COLORS: { value: NightColor; label: string; color: string }[] = [
  { value: "warm", label: "暖色", color: "#2a1800" },
  { value: "black", label: "纯黑", color: "#000000" },
  { value: "red", label: "暗红", color: "#3a0000" },
];

export const READER_BACKGROUNDS: { value: ReaderBackground; label: string; color: string }[] = [
  { value: "white", label: "白色", color: "#ffffff" },
  { value: "gray", label: "灰色", color: "#f4f4f5" },
  { value: "black", label: "黑色", color: "#000000" },
  { value: "sepia", label: "羊皮纸", color: "#f4ecd8" },
  { value: "green", label: "护眼绿", color: "#cce8cf" },
];

export const READER_ORIENTATIONS: { value: ReaderOrientation; label: string }[] = [
  { value: "portrait", label: "竖屏" },
  { value: "landscape", label: "横屏" },
  { value: "auto", label: "自动" },
];

function isMode(value: unknown): value is ReaderMode {
  return (
    value === "continuousTopToBottom" ||
    value === "galleryLeftToRight" ||
    value === "galleryRightToLeft" ||
    value === "continuousLeftToRight"
  );
}

function isAnimation(value: unknown): value is PageAnimation {
  return value === "none" || value === "slide" || value === "fade";
}

function isTapAction(value: unknown): value is TapAction {
  return value === "prev" || value === "next" || value === "menu" || value === "none";
}

function isNightColor(value: unknown): value is NightColor {
  return value === "warm" || value === "black" || value === "red";
}

function isOrientation(value: unknown): value is ReaderOrientation {
  return value === "auto" || value === "portrait" || value === "landscape";
}

function isBackground(value: unknown): value is ReaderBackground {
  return value === "white" || value === "gray" || value === "black" || value === "sepia" || value === "green";
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function normalize(raw: Partial<ReaderPrefs> | null | undefined): ReaderPrefs {
  const prefs = { ...DEFAULT_READER_PREFS };
  if (!raw || typeof raw !== "object") return prefs;
  if (isMode(raw.mode)) prefs.mode = raw.mode;
  if (isAnimation(raw.pageAnimation)) prefs.pageAnimation = raw.pageAnimation;
  if (isBackground(raw.background)) prefs.background = raw.background;
  if (raw.pagedFit === "contain" || raw.pagedFit === "cover") prefs.pagedFit = raw.pagedFit;
  prefs.pageGap = Math.round(clampNumber(raw.pageGap, 0, MAX_PAGE_GAP, DEFAULT_READER_PREFS.pageGap));
  prefs.preloadCount = Math.round(
    clampNumber(raw.preloadCount, MIN_PRELOAD_COUNT, MAX_PRELOAD_COUNT, DEFAULT_READER_PREFS.preloadCount),
  );
  prefs.autoTurnInterval = Math.round(
    clampNumber(
      raw.autoTurnInterval,
      MIN_AUTO_TURN_INTERVAL,
      MAX_AUTO_TURN_INTERVAL,
      DEFAULT_READER_PREFS.autoTurnInterval,
    ),
  );
  prefs.autoScrollSpeed = Math.round(
    clampNumber(
      raw.autoScrollSpeed,
      MIN_AUTO_SCROLL_SPEED,
      MAX_AUTO_SCROLL_SPEED,
      DEFAULT_READER_PREFS.autoScrollSpeed,
    ),
  );
  if (typeof raw.customTapZones === "boolean") prefs.customTapZones = raw.customTapZones;
  if (isTapAction(raw.tapZoneLeft)) prefs.tapZoneLeft = raw.tapZoneLeft;
  if (isTapAction(raw.tapZoneCenter)) prefs.tapZoneCenter = raw.tapZoneCenter;
  if (isTapAction(raw.tapZoneRight)) prefs.tapZoneRight = raw.tapZoneRight;
  if (typeof raw.nightMode === "boolean") prefs.nightMode = raw.nightMode;
  if (isNightColor(raw.nightColor)) prefs.nightColor = raw.nightColor;
  prefs.nightIntensity = clampNumber(
    raw.nightIntensity,
    MIN_NIGHT_INTENSITY,
    MAX_NIGHT_INTENSITY,
    DEFAULT_READER_PREFS.nightIntensity,
  );
  if (typeof raw.showPageNumber === "boolean") prefs.showPageNumber = raw.showPageNumber;
  if (isOrientation(raw.orientation)) prefs.orientation = raw.orientation;
  return prefs;
}

export function getReaderPrefs(): ReaderPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return normalize(null);
    return normalize(JSON.parse(raw) as Partial<ReaderPrefs>);
  } catch {
    return normalize(null);
  }
}

export function saveReaderPrefs(patch: Partial<ReaderPrefs>): ReaderPrefs {
  const next = normalize({ ...getReaderPrefs(), ...patch });
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // localStorage 不可用时仍然把事件发出去，内存里的订阅者照常更新。
  }
  window.dispatchEvent(new Event(READER_PREFS_EVENT));
  return next;
}

export function subscribeReaderPrefs(callback: () => void): () => void {
  const handler = () => callback();
  window.addEventListener(READER_PREFS_EVENT, handler);
  return () => window.removeEventListener(READER_PREFS_EVENT, handler);
}

export function isPagedMode(mode: ReaderMode): boolean {
  return mode === "galleryLeftToRight" || mode === "galleryRightToLeft";
}

export function isRtlMode(mode: ReaderMode): boolean {
  return mode === "galleryRightToLeft";
}

export function isHorizontalMode(mode: ReaderMode): boolean {
  return mode === "continuousLeftToRight";
}

export type TapZone = "left" | "center" | "right";

/**
 * 某一分区实际执行的动作。未开启自定义时，左右分区跟随阅读方向：
 * 从左到右 = 左上一页 / 右下一页，从右到左时左右对调；中间永远是「打开菜单」。
 */
export function tapActionFor(prefs: ReaderPrefs, zone: TapZone, rtl: boolean): TapAction {
  if (zone === "center") return prefs.tapZoneCenter;
  if (prefs.customTapZones) return zone === "left" ? prefs.tapZoneLeft : prefs.tapZoneRight;
  const forward: TapAction = rtl ? "prev" : "next";
  const backward: TapAction = rtl ? "next" : "prev";
  return zone === "left" ? backward : forward;
}
