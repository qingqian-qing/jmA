export type PlayerPrefs = {
  autoPlay: boolean;
  rememberProgress: boolean;
  gestures: boolean;
  longPressSpeed: number;
  speed: number;
  resizeMode: "fit" | "fill" | "zoom";
  doubleTapSeek: number;
};

const key = "jmA.player.v1";
function normalize(p: Partial<PlayerPrefs>): PlayerPrefs {
  const valid = (v: unknown, min: number, max: number, fallback: number) =>
    typeof v === "number" && v >= min && v <= max ? v : fallback;
  return {
    autoPlay: p.autoPlay !== false,
    rememberProgress: p.rememberProgress !== false,
    gestures: p.gestures !== false,
    longPressSpeed: valid(p.longPressSpeed, 0.5, 3, 2),
    speed: valid(p.speed, 0.5, 3, 1),
    resizeMode: p.resizeMode === "fill" || p.resizeMode === "zoom" ? p.resizeMode : "fit",
    doubleTapSeek: Math.round(valid(p.doubleTapSeek, 5, 60, 10)),
  };
}
export function getPlayerPrefs(): PlayerPrefs {
  try { return normalize(JSON.parse(localStorage.getItem(key) || "{}")); }
  catch { return normalize({}); }
}
export function savePlayerPrefs(partial: Partial<PlayerPrefs>): PlayerPrefs {
  const next = normalize({ ...getPlayerPrefs(), ...partial });
  localStorage.setItem(key, JSON.stringify(next));
  return next;
}
