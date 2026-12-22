/**
 * Theme & colour preferences (the 「主题与色彩」 page).
 *
 * Everything here is plain localStorage plus a set of `data-*` attributes on
 * <html>, so the token layer in `index.css` can react without React state.
 *
 * `index.html` mirrors the same keys before the first paint; keep both sides
 * in sync when adding a preference.
 */

export type ThemeMode = "light" | "dark" | "system";

export type ThemePrefs = {
  /** 浅色 / 深色 / 自动 */
  mode: ThemeMode;
  /** 高对比度深色主题：深色模式下使用纯黑背景 */
  blackBackground: boolean;
  /** 播放页始终使用深色主题 */
  alwaysDarkPlayer: boolean;
  /** 条目详情页使用动态主题（从封面取色） */
  dynamicDetail: boolean;
  /** 条目详情页动态渐变背景 */
  animatedGradient: boolean;
  /** 顶栏和导航栏毛玻璃效果 */
  frostedGlass: boolean;
};

const KEY = "jm_theme_prefs";
export const THEME_PREFS_EVENT = "jm:theme-prefs";

export const DEFAULT_THEME_PREFS: ThemePrefs = {
  mode: "system",
  blackBackground: false,
  alwaysDarkPlayer: true,
  dynamicDetail: false,
  animatedGradient: false,
  frostedGlass: true,
};

function isMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

export function getThemePrefs(): ThemePrefs {
  const prefs = { ...DEFAULT_THEME_PREFS };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<ThemePrefs>;
      if (isMode(saved.mode)) prefs.mode = saved.mode;
      for (const key of ["blackBackground", "alwaysDarkPlayer", "dynamicDetail", "animatedGradient", "frostedGlass"] as const) {
        if (typeof saved[key] === "boolean") prefs[key] = saved[key];
      }
    } else {
      // Migrate the single key written by the old theme module.
      const legacy = localStorage.getItem("jm_theme_mode");
      if (isMode(legacy)) prefs.mode = legacy;
    }
  } catch {
    // localStorage unavailable or corrupt: fall back to defaults.
  }
  return prefs;
}

/** Writes the attributes every stylesheet rule keys off. */
export function applyThemePrefs(prefs: ThemePrefs = getThemePrefs()) {
  const root = document.documentElement;
  root.dataset.black = prefs.blackBackground ? "1" : "0";
  root.dataset.playerDark = prefs.alwaysDarkPlayer ? "1" : "0";
  root.dataset.dynamicDetail = prefs.dynamicDetail ? "1" : "0";
  root.dataset.gradient = prefs.animatedGradient ? "1" : "0";
  root.dataset.glass = prefs.frostedGlass ? "1" : "0";
}

export function setThemePrefs(partial: Partial<ThemePrefs>): ThemePrefs {
  const next = { ...getThemePrefs(), ...partial };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    localStorage.removeItem("jm_theme_mode");
  } catch {
    // ignore
  }
  applyThemePrefs(next);
  window.dispatchEvent(new Event(THEME_PREFS_EVENT));
  return next;
}

export function subscribeThemePrefs(callback: () => void): () => void {
  const handler = () => callback();
  window.addEventListener(THEME_PREFS_EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(THEME_PREFS_EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}
