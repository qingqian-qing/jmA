import { setLandscape } from "../platform/shell";
import type { ReaderOrientation } from "../settings/readerPrefs";

type ScreenOrientationApi = {
  lock?: (mode: string) => Promise<void>;
  unlock?: () => void;
};

function screenOrientation(): ScreenOrientationApi | undefined {
  if (typeof screen === "undefined") return undefined;
  return screen.orientation as unknown as ScreenOrientationApi | undefined;
}

/**
 * 应用阅读方向锁。
 *
 * Android 走原生桥（`setLandscape`），竖屏 = 关、横屏 = 开。浏览器里额外尝试
 * Screen Orientation API（多数浏览器只在全屏时允许，失败就忽略）。
 *
 * 「自动」只能调用 `screen.orientation.unlock()`：Android WebView 不支持它，而
 * 原生桥只有开/关两个状态，所以一旦在 Android 上选过竖屏或横屏，切回「自动」
 * 不会解除原生锁 —— 需要原生补一个「跟随系统」的分支才能真正释放。
 */
export function applyReaderOrientation(mode: ReaderOrientation): void {
  const orientation = screenOrientation();
  if (mode === "auto") {
    try {
      orientation?.unlock?.();
    } catch {
      // ignore
    }
    return;
  }
  setLandscape(mode === "landscape");
  try {
    void orientation
      ?.lock?.(mode === "landscape" ? "landscape" : "portrait")
      ?.catch(() => undefined);
  } catch {
    // ignore
  }
}

/** 离开阅读器时把方向交还给系统。 */
export function releaseReaderOrientation(): void {
  setLandscape(false);
  try {
    screenOrientation()?.unlock?.();
  } catch {
    // ignore
  }
}
