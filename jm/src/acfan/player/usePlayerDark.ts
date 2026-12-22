import { useEffect, useState } from "react";

/**
 * Whether the player surface must be drawn dark.
 *
 * `data-player-dark="1"` on <html> forces the dark surface; an unset
 * attribute counts as dark too, so a page that never applied the theme
 * preferences still gets a black player. Only an explicit `"0"` opts out.
 */
function readPlayerDark(): boolean {
  if (typeof document === "undefined") return true;
  return document.documentElement.dataset.playerDark !== "0";
}

export default function usePlayerDark(): boolean {
  const [dark, setDark] = useState(readPlayerDark);
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => setDark(readPlayerDark()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-player-dark"],
    });
    return () => observer.disconnect();
  }, []);
  return dark;
}
