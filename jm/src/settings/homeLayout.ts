import { useCallback, useEffect, useMemo, useState } from "react";

/**
 * Home layout: which sections are shown and in which order.
 *
 * Sections are identified by a stable id per source. Dynamic sections (the
 * AcFan channel shelves) are merged into the stored layout the first time they
 * appear, so a new shelf shows up at the end instead of being dropped.
 */

export type HomeLayoutItem = { id: string; visible: boolean };

const KEY = "jm_home_layout_v1";

function key(source: string) {
  return `${KEY}:${source}`;
}

export function defaultHomeLayout(ids: string[]): HomeLayoutItem[] {
  return ids.map((id) => ({ id, visible: true }));
}

/** Stored order first, then any id that is new; unknown ids are dropped. */
export function mergeHomeLayout(stored: HomeLayoutItem[] | null, ids: string[]): HomeLayoutItem[] {
  const known = new Set(ids);
  const merged: HomeLayoutItem[] = (stored ?? [])
    .filter((item) => item && typeof item.id === "string" && known.has(item.id))
    .map((item) => ({ id: item.id, visible: item.visible !== false }));
  const present = new Set(merged.map((item) => item.id));
  for (const id of ids) if (!present.has(id)) merged.push({ id, visible: true });
  return merged;
}

export function getHomeLayout(source: string, ids: string[]): HomeLayoutItem[] {
  try {
    const raw = localStorage.getItem(key(source));
    const parsed = raw ? (JSON.parse(raw) as HomeLayoutItem[]) : null;
    return mergeHomeLayout(Array.isArray(parsed) ? parsed : null, ids);
  } catch {
    return defaultHomeLayout(ids);
  }
}

export function saveHomeLayout(source: string, layout: HomeLayoutItem[]) {
  try {
    localStorage.setItem(key(source), JSON.stringify(layout));
  } catch {
    // ignore
  }
}

export function useHomeLayout(source: string, ids: string[]) {
  const signature = ids.join("|");
  const [layout, setLayout] = useState(() => getHomeLayout(source, ids));

  useEffect(() => {
    setLayout((current) => {
      const merged = mergeHomeLayout(current, signature ? signature.split("|") : []);
      return merged.length === current.length && merged.every((item, index) => item.id === current[index].id && item.visible === current[index].visible)
        ? current
        : merged;
    });
  }, [source, signature]);

  const update = useCallback((next: HomeLayoutItem[]) => {
    setLayout(next);
    saveHomeLayout(source, next);
  }, [source]);

  const reset = useCallback(() => {
    update(defaultHomeLayout(signature ? signature.split("|") : []));
  }, [signature, update]);

  const visible = useMemo(() => layout.filter((item) => item.visible).map((item) => item.id), [layout]);
  return { layout, visible, update, reset };
}
