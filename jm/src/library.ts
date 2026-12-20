import { acfanMe } from "./acfan/client";

export type VideoEntry = {
  id: string;
  title: string;
  cover?: string;
  kind?: "video" | "post";
};
export type LibraryTab = "favorites" | "history" | "downloads";
export type SavedVideo = VideoEntry & { at: number; path?: string };
export const libraryEvent = "jma-library-change";

// Downloads refer to files in the shared phone folder. Browsing and favorites
// stay separate for guests and for each signed-in AcFan identity.
function storageKey(tab: LibraryTab) {
  const owner = tab === "downloads" ? "device" : acfanMe().account || "@guest";
  return `jma-library-v1:${tab}:${owner}`;
}

export function videoKey(item: VideoEntry) {
  return `${item.kind ?? "video"}:${item.id}`;
}

export function savedVideos(tab: LibraryTab): SavedVideo[] {
  try {
    const rows = JSON.parse(localStorage.getItem(storageKey(tab)) || "[]");
    return Array.isArray(rows) ? rows.filter(row => row && typeof row.id === "string" &&
      typeof row.title === "string" && Number.isFinite(row.at) &&
      (row.cover === undefined || typeof row.cover === "string") &&
      (tab !== "downloads" || typeof row.path === "string")) : [];
  } catch {
    return [];
  }
}

function save(tab: LibraryTab, rows: SavedVideo[]) {
  try {
    localStorage.setItem(storageKey(tab), JSON.stringify(rows));
    window.dispatchEvent(new Event(libraryEvent));
    return true;
  } catch {
    return false;
  }
}

// Never persist API payloads, signed playback URLs or session fields.
function entry({ id, kind, title, cover }: VideoEntry): SavedVideo {
  return { id, kind, title, cover: cover?.startsWith("https://") ? cover : undefined, at: Date.now() };
}

export function recordVideoHistory(item: VideoEntry) {
  const others = savedVideos("history").filter(row => videoKey(row) !== videoKey(item));
  save("history", [entry(item), ...others.slice(0, 299)]);
}

export function isVideoFavorite(item: VideoEntry) {
  return savedVideos("favorites").some(row => videoKey(row) === videoKey(item));
}

export function toggleVideoFavorite(item: VideoEntry): boolean {
  const rows = savedVideos("favorites");
  const others = rows.filter(row => videoKey(row) !== videoKey(item));
  const adding = rows.length === others.length;
  return save("favorites", adding ? [entry(item), ...others] : others) ? adding : !adding;
}

export function recordVideoDownload(item: VideoEntry, path: string) {
  if (!path || path.startsWith("ERR:")) return;
  const others = savedVideos("downloads").filter(row => row.path !== path);
  save("downloads", [{ ...entry(item), path }, ...others]);
}

export function removeRecord(tab: LibraryTab, item: SavedVideo) {
  return save(tab, savedVideos(tab).filter(row => tab === "downloads"
    ? row.path !== item.path : videoKey(row) !== videoKey(item)));
}
