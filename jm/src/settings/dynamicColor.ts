import { useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { getThemePrefs, subscribeThemePrefs } from "./themePrefs";

/**
 * Dynamic detail-page theme: derive one seed colour from the cover and expose
 * it as CSS variables scoped to the page. Canvas read-back fails for images
 * that do not allow it; the caller then simply keeps the global accent.
 */

export type Seed = { r: number; g: number; b: number };

const memory = new Map<string, Seed | null>();
const KEY = "jm_seed_colors_v1";

function loadStore(): Record<string, Seed | null> {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function remember(url: string, seed: Seed | null) {
  memory.set(url, seed);
  try {
    const store = loadStore();
    const keys = Object.keys(store);
    if (keys.length > 200) for (const key of keys.slice(0, keys.length - 150)) delete store[key];
    store[url] = seed;
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // ignore
  }
}

function readSeed(url: string): Seed | null | undefined {
  if (memory.has(url)) return memory.get(url);
  const stored = loadStore()[url];
  if (stored !== undefined) memory.set(url, stored);
  return stored;
}

/** Averages the saturated pixels of the image; ignores white, black and greys. */
export function seedFromPixels(data: Uint8ClampedArray): Seed | null {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    const pr = data[i], pg = data[i + 1], pb = data[i + 2];
    const max = Math.max(pr, pg, pb), min = Math.min(pr, pg, pb);
    if (max < 40 || min > 225 || max - min < 28) continue;
    r += pr; g += pg; b += pb; n++;
  }
  if (n < 8) return null;
  return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) };
}

export async function seedFromImage(url: string): Promise<Seed | null> {
  const cached = readSeed(url);
  if (cached !== undefined) return cached;
  try {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("image"));
    });
    image.src = url;
    await loaded;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 24;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, 24, 24);
    const seed = seedFromPixels(context.getImageData(0, 0, 24, 24).data);
    remember(url, seed);
    return seed;
  } catch {
    remember(url, null);
    return null;
  }
}

function clamp(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

/** Darkens light covers so text on top keeps its contrast. */
export function readableSeed(seed: Seed): Seed {
  const luminance = (0.299 * seed.r + 0.587 * seed.g + 0.114 * seed.b) / 255;
  if (luminance > 0.62) {
    const k = 0.62 / luminance;
    return { r: clamp(seed.r * k), g: clamp(seed.g * k), b: clamp(seed.b * k) };
  }
  return seed;
}

export function seedVariables(seed: Seed): CSSProperties {
  const { r, g, b } = readableSeed(seed);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return {
    "--jm-accent": `${r} ${g} ${b}`,
    "--jm-accent-strong": `${clamp(r * 0.85)} ${clamp(g * 0.85)} ${clamp(b * 0.85)}`,
    "--jm-accent-fg": luminance > 0.6 ? "20 20 20" : "255 255 255",
    "--jm-seed": `${r} ${g} ${b}`,
  } as CSSProperties;
}

/**
 * Style for a detail page root: dynamic accent from the cover and/or the
 * animated gradient background, depending on the theme preferences.
 */
export function useDetailTheme(coverUrl?: string | null) {
  const [prefs, setPrefs] = useState(getThemePrefs);
  const [seed, setSeed] = useState<Seed | null>(() => (coverUrl ? readSeed(coverUrl) ?? null : null));
  useEffect(() => subscribeThemePrefs(() => setPrefs(getThemePrefs())), []);
  useEffect(() => {
    if (!coverUrl || !prefs.dynamicDetail) return;
    let active = true;
    void seedFromImage(coverUrl).then((value) => { if (active) setSeed(value); });
    return () => { active = false; };
  }, [coverUrl, prefs.dynamicDetail]);

  return useMemo(() => {
    const style = prefs.dynamicDetail && seed ? seedVariables(seed) : ({} as CSSProperties);
    return {
      style,
      gradient: prefs.animatedGradient,
      dynamic: prefs.dynamicDetail && Boolean(seed),
    };
  }, [prefs.dynamicDetail, prefs.animatedGradient, seed]);
}
