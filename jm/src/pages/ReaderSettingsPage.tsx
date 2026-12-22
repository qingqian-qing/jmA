import { ArrowLeft } from "lucide-react";
import ReaderSettingsPanel from "../reading/ReaderSettingsPanel";

/**
 * 「设置 → 漫画阅读」的挂载点。
 *
 * 阅读器内的设置面板用的是同一个 `ReaderSettingsPanel`，所以两边的开关、
 * 分组与默认值完全一致；这里只是把它包成一页（带返回按钮）。
 */
export default function ReaderSettingsPage(props: { onBack?: () => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-4 text-zinc-900">
      <div className="flex min-h-11 items-center gap-2">
        {props.onBack ? (
          <button
            type="button"
            aria-label="返回设置"
            onClick={props.onBack}
            className="grid h-11 w-11 place-items-center rounded-full bg-surface text-accent hover:bg-accent/10"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        ) : null}
        <h1 className="text-[28px] font-bold tracking-tight">漫画阅读</h1>
      </div>
      <ReaderSettingsPanel />
    </div>
  );
}
