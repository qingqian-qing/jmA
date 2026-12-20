import { useEffect, useState } from "react";
import { readStorage, writeStorage } from "./utils/storage";

export type SourceMode = "jm" | "acfan";

const SOURCE_KEY = "jm_home_source";
const SOURCE_EVENT = "jm-source-change";

export function getSourceMode(): SourceMode {
  return readStorage(SOURCE_KEY) === "acfan" ? "acfan" : "jm";
}

export function setSourceMode(mode: SourceMode): void {
  writeStorage(SOURCE_KEY, mode);
  window.dispatchEvent(new Event(SOURCE_EVENT));
}

export function useSourceMode(): readonly [SourceMode, (mode: SourceMode) => void] {
  const [mode, setMode] = useState<SourceMode>(() => getSourceMode());
  useEffect(() => {
    const sync = () => setMode(getSourceMode());
    window.addEventListener(SOURCE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SOURCE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return [mode, setSourceMode] as const;
}
