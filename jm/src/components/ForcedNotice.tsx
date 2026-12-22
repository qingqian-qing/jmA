import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, BookOpen, Clock3, Code2, ExternalLink } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";

import { registerBackHandler } from "../platform/shell";

const NOTICE_SECONDS = 10;
const NOTICE_MS = NOTICE_SECONDS * 1000;

function RepoRow(props: { name: string; author: string; role: string; url: string }) {
  const open = () => {
    void openUrl(props.url).catch(() => {
      window.open(props.url, "_blank", "noopener,noreferrer");
    });
  };
  return (
    <button
      type="button"
      onClick={open}
      className="flex w-full items-center gap-2 rounded-md bg-zinc-50 px-3 py-2 text-left transition-colors hover:bg-zinc-100 active:bg-zinc-200"
      title={`打开 ${props.url}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block break-all font-mono text-[12px] font-semibold text-zinc-800">
          {props.name}
        </span>
        <span className="mt-0.5 block text-[11.5px] leading-4 text-zinc-500">
          {props.author} · {props.role}
        </span>
      </span>
      <ExternalLink className="h-3.5 w-3.5 flex-none text-zinc-400" aria-hidden="true" />
    </button>
  );
}

function NoticeItem(props: { children: ReactNode }) {
  return (
    <li className="flex gap-2">
      <span aria-hidden="true" className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-zinc-400" />
      <span>{props.children}</span>
    </li>
  );
}

/**
 * Full-screen, non-dismissible notice shown before the app content mounts.
 *
 * It cannot be skipped: there is no close button, the Android back gesture is
 * swallowed, and the enter button stays disabled until the full 10-second
 * reading period has elapsed.
 */
export default function ForcedNotice(props: { onAccept: () => void }) {
  const deadlineRef = useRef(Date.now() + NOTICE_MS);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, []);

  // Swallow Android's back gesture while this screen is up.
  useEffect(() => registerBackHandler(() => true), []);

  const remainingMs = Math.max(0, deadlineRef.current - now);
  const remaining = Math.ceil(remainingMs / 1000);
  const ready = remainingMs <= 0;
  const progress = Math.min(1, Math.max(0, (NOTICE_MS - remainingMs) / NOTICE_MS));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="jm-notice-title"
      className="safe-area-x relative flex h-[100dvh] w-full flex-col overflow-hidden bg-zinc-100 text-zinc-900"
    >
      <div className="safe-area-top relative mx-auto min-h-0 w-full max-w-md flex-1 overflow-y-auto px-5 pb-4">
        <header className="pb-5 pt-7">
          <img src="/favicon.png" alt="" className="mb-5 size-16 rounded-[22px]" />
          <h1 id="jm-notice-title" className="text-3xl font-semibold tracking-tight">欢迎使用 jmA</h1>
          <p className="mt-2 text-sm text-zinc-600">开始之前，请阅读使用须知。</p>
        </header>
        <RepoRow name="在 GitHub 查看 jmA 源码" author="qingqian-qing" role="GPL-3.0"
          url="https://github.com/qingqian-qing/jmA" />
        <section className="mt-3 rounded-2xl bg-surface p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="h-4 w-4 text-accent" />
            使用须知
          </div>
          <ul className="mt-2 space-y-2 text-[13px] leading-5 text-zinc-700">
            <NoticeItem>
              本应用仅供个人学习、研究与技术交流，请勿用于商业或任何违法用途。
            </NoticeItem>
            <NoticeItem>
              本应用不是官方客户端，与禁漫官方及下列开源项目作者均无关联。
            </NoticeItem>
            <NoticeItem>
              内容来自第三方站点，版权归原权利人。阅读缓存、观看记录和下载可能保存在本机。
            </NoticeItem>
            <NoticeItem>
              第三方接口可能随时变更，应用不保证长期可用。请遵守所在地区法律法规，未成年人请勿使用。
            </NoticeItem>
          </ul>
        </section>

        <details className="mt-3 rounded-2xl bg-surface p-4">
          <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
            <Code2 className="h-4 w-4 text-accent" />
            开源致谢 · 点击展开
          </summary>
          <div className="mt-3 space-y-2">
            <RepoRow
              name="hect0x7/JMComic-Crawler-Python"
              author="hect0x7"
              role="禁漫 API 与图片解码参考 · MIT"
              url="https://github.com/hect0x7/JMComic-Crawler-Python"
            />
            <RepoRow
              name="alexsunxl/jm-tauri"
              author="alexsunxl"
              role="Tauri + React 客户端上游 · GPL-3.0"
              url="https://github.com/alexsunxl/jm-tauri"
            />
            <RepoRow
              name="qusuan85-dev/jm-tauri-darkmode"
              author="qusuan85-dev"
              role="暗色模式、搜索增强、导出等修改版 · GPL-3.0"
              url="https://github.com/qusuan85-dev/jm-tauri-darkmode"
            />
            <RepoRow
              name="youshen2/PicaV"
              author="youshen2"
              role="AcFan 接口协议研究（未复制界面）"
              url="https://github.com/youshen2/PicaV"
            />
            <RepoRow
              name="misaka10032w/Han1meViewer"
              author="misaka10032w"
              role="播放器交互研究（未复制界面） · Apache-2.0"
              url="https://github.com/misaka10032w/Han1meViewer"
            />
            <RepoRow
              name="Kyosee/VeneraX"
              author="Kyosee"
              role="首页栏目、阅读器与阅读设置参考（重新实现） · GPL-3.0"
              url="https://github.com/Kyosee/VeneraX"
            />
            <RepoRow
              name="open-ani/animeko"
              author="OpenAni"
              role="播放器界面与手势、主题与代理设置参考（重新实现） · AGPL-3.0"
              url="https://github.com/open-ani/animeko"
            />
            <RepoRow
              name="JUKOMU/JMComic-Api-Java"
              author="JUKOMU"
              role="接口实现参考"
              url="https://github.com/JUKOMU/JMComic-Api-Java"
            />
            <RepoRow
              name="tonquer/JMComic-qt"
              author="tonquer"
              role="图片拼接算法与移动端 API 参考"
              url="https://github.com/tonquer/JMComic-qt"
            />
          </div>
          <p className="mt-3 text-[11.5px] leading-4 text-zinc-500">
            以上项目仅用于接口与交互研究；界面与功能按 jmA 的技术栈重新实现，未复制其源码。
          </p>
        </details>
      </div>

      <footer className="safe-area-bottom safe-area-x relative shrink-0 border-t border-zinc-200 bg-zinc-100/95 backdrop-blur">
        <div className="mx-auto w-full max-w-md px-5 pb-4 pt-3">
          <div className="flex items-center justify-between text-xs text-zinc-600">
            <span className="flex items-center gap-1.5">
              <Clock3 className="h-3.5 w-3.5" />
              阅读倒计时
            </span>
            <span className="font-semibold tabular-nums text-accent" aria-live="polite">
              {ready ? "已完成" : `${remaining} 秒`}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-pill bg-zinc-200">
            <div
              className="h-full rounded-pill bg-accent transition-[width] duration-200 ease-linear"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
          <button
            type="button"
            disabled={!ready}
            onClick={props.onAccept}
            className="mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-pill bg-accent px-5 text-sm font-semibold text-accent-fg shadow-lg shadow-accent/20 transition disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-600 disabled:shadow-none"
          >
            {ready ? (
              <>
                <BookOpen className="h-4 w-4" />
                我已知晓，进入应用
              </>
            ) : (
              `请仔细阅读（还剩 ${remaining} 秒）`
            )}
          </button>
        </div>
      </footer>
    </div>
  );
}
