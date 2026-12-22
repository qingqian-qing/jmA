/** Small pure helpers shared by the web player pieces. */

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** `m:ss`, or `h:mm:ss` for anything longer than an hour. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}

/** Always `mm:ss`, used for the "±seconds" swipe / double tap indicator. */
export function formatDelta(seconds: number): string {
  const total = Math.max(0, Math.round(Math.abs(seconds)));
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** Two decimals at most, trailing zeros dropped: 1, 1.25, 2. */
export function formatSpeed(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
