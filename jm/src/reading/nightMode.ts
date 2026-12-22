import { NIGHT_COLORS, type NightColor, type ReaderPrefs } from "../settings/readerPrefs";

/** 夜间模式盖在整页上的颜色（与 VeneraX 同一组色值）。 */
export function nightModeColor(color: NightColor): string {
  return NIGHT_COLORS.find((item) => item.value === color)?.color ?? "#2a1800";
}

/** 夜间模式覆盖层的样式；关闭时返回 null。 */
export function nightModeOverlayStyle(prefs: ReaderPrefs): {
  background: string;
  opacity: number;
} | null {
  if (!prefs.nightMode) return null;
  return {
    background: nightModeColor(prefs.nightColor),
    opacity: prefs.nightIntensity,
  };
}
