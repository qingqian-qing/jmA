import { useCallback, useEffect, useState } from "react";
import {
  getReaderPrefs,
  saveReaderPrefs,
  subscribeReaderPrefs,
  type ReaderPrefs,
} from "../settings/readerPrefs";

/** 订阅阅读器偏好；任何地方改了偏好，这里都会跟着刷新。 */
export function useReaderPrefs(): ReaderPrefs {
  const [prefs, setPrefs] = useState<ReaderPrefs>(() => getReaderPrefs());
  useEffect(() => subscribeReaderPrefs(() => setPrefs(getReaderPrefs())), []);
  return prefs;
}

export function useUpdateReaderPrefs(): (patch: Partial<ReaderPrefs>) => void {
  return useCallback((patch: Partial<ReaderPrefs>) => {
    saveReaderPrefs(patch);
  }, []);
}
