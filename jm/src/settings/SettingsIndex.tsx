import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, ChevronRight, Download, Globe2, HardDrive, Info, LogOut, Palette, Play, Search, X } from "lucide-react";
import { isAccountSession, type Session } from "../auth/session";
import AcfanLoginDialog from "../acfan/AcfanLoginDialog";
import { acfanLogout, acfanMe } from "../acfan/client";
import { registerBackHandler } from "../platform/shell";

export const categories = {
  appearance: { title: "主题与色彩", Icon: Palette, keywords: "深色 浅色 自动 主题色 高对比度 纯黑 动态主题 渐变 毛玻璃 夜间 系统" },
  reader: { title: "漫画阅读", Icon: BookOpen, keywords: "音量键 翻页 连续阅读 图片大小 滚轮 并发 性能 沉浸式 屏幕常亮 翻页距离" },
  player: { title: "视频播放", Icon: Play, keywords: "A站 画面比例 进度 续播 倍速 长按 手势 自动播放 双击 快进" },
  network: { title: "网络与代理", Icon: Globe2, keywords: "域名 测速 API A站 测试 线路 SOCKS5 HTTP" },
  storage: { title: "缓存与备份", Icon: HardDrive, keywords: "阅读进度 导出 导入 清除 删除 空间" },
  about: { title: "关于与更新", Icon: Info, keywords: "版本 发布" },
};
export type SettingsCategory = keyof typeof categories;

const groups: { title: string; items: SettingsCategory[] }[] = [
  { title: "个性化", items: ["appearance", "reader", "player"] },
  { title: "应用", items: ["network", "storage", "about"] },
];

export default function SettingsIndex(props: {
  session: Session;
  onLogin: () => void;
  summaries: Record<SettingsCategory, string>;
  onSelect: (category: SettingsCategory) => void;
  onLogout: () => void;
}) {
  const user = props.session.user;
  const [ac, setAc] = useState(acfanMe);
  const [login, setLogin] = useState(false);
  const [active, setActive] = useState<"jm" | "acfan" | null>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const accounts = {
    jm: { label: "JM 漫画", name: isAccountSession(props.session) ? user.username : "", Icon: BookOpen },
    acfan: { label: "A站视频", name: ac.loggedIn ? ac.account : "", Icon: Play },
  };
  useEffect(() => {
    const dialog = sheet.current;
    if (!active || !dialog) return;
    dialog.showModal();
    if (!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      dialog.animate?.([{ transform: "translateY(100%)" }, { transform: "translateY(0)" }],
        { duration: 230, easing: "cubic-bezier(.2,0,0,1)" });
    }
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const unsubscribe = registerBackHandler(() => { setActive(null); return true; });
    return () => {
      unsubscribe();
      document.body.style.overflow = previous;
      dialog.close();
    };
  }, [active]);
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const showAccounts = `账号 用户名 登录 退出 uid 金币 JM 漫画 A站视频 ${accounts.jm.name} ${accounts.acfan.name}`.toLowerCase().includes(term);
  const showDownloads = "我的下载 视频 漫画 离线 本地 缓存".includes(term);
  const visible = groups.map(({ title, items }) => ({
    title,
    items: items.filter((key) =>
      [title, categories[key].title, categories[key].keywords, props.summaries[key]]
        .some((text) => text.toLowerCase().includes(term)),
    ),
  })).filter(({ items }) => items.length);
  return (
    <>
      <div className="flex items-center gap-2 rounded-full bg-zinc-50 px-4 focus-within:ring-2 focus-within:ring-accent/50">
        <Search className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden />
        <input className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none" aria-label="搜索设置"
          value={query} placeholder="搜索设置" onChange={(event) => setQuery(event.target.value)} />
        {query && <button type="button" aria-label="清空搜索" className="grid h-11 w-9 place-items-center" onClick={() => setQuery("")}><X className="h-4 w-4" /></button>}
      </div>
      {showAccounts && (
        <section aria-label="账号管理" className="grid grid-cols-2 gap-3">
          {(["jm", "acfan"] as const).map((id) => {
            const { Icon, label, name } = accounts[id];
            return (
              <button key={id} type="button" aria-label={`${label} · ${name || "未登录，点击登录"}`}
                onClick={() => {
                  if (name) setActive(id);
                  else if (id === "jm") props.onLogin();
                  else setLogin(true);
                }}
                className="min-w-0 rounded-[24px] bg-accent/10 p-4 text-left transition-colors active:bg-accent/20">
                <span className="flex items-center gap-2 text-xs font-medium text-accent">
                  <Icon size={18} />{label}<ChevronRight size={16} className="ml-auto" />
                </span>
                <span className="mt-4 block truncate text-lg font-semibold">{name || "未登录"}</span>
                <span className="mt-1 block truncate text-xs text-zinc-600">
                  {!name ? "点击登录" : id === "jm" ? `LV${user.level} · ${user.coin} 金币` : "管理账号"}
                </span>
              </button>
            );
          })}
        </section>
      )}
      {showDownloads && <Link to="/home/library?tab=downloads" className="flex items-center gap-3 rounded-[20px] bg-surface p-4 font-medium">
        <Download size={20} className="text-accent" />我的下载<ChevronRight size={18} className="ml-auto text-zinc-500" />
      </Link>}
      {!showAccounts && !showDownloads && !visible.length && <p role="status" className="p-4 text-center text-sm text-zinc-600">没有找到对应设置</p>}
      <AcfanLoginDialog open={login} onClose={() => setLogin(false)} onLoggedIn={() => setAc(acfanMe())} />
      {active && (
        <dialog ref={sheet} aria-labelledby="account-heading"
          onCancel={(e) => { e.preventDefault(); setActive(null); }}
          onClick={(event) => { if (event.target === event.currentTarget) setActive(null); }}
          className="fixed inset-x-0 bottom-0 top-auto m-0 mx-auto max-h-[85dvh] w-full max-w-md rounded-t-[28px] border-0 bg-surface p-0 text-zinc-900 backdrop:bg-black/50">
          <div className="px-6 pt-3 pb-[calc(1.5rem+var(--safe-area-bottom))]">
            <div className="mx-auto h-1 w-9 rounded-full bg-zinc-300" />
            <div className="mt-3 flex items-center justify-between">
              <h2 id="account-heading" className="text-lg font-semibold">{accounts[active].label}账号</h2>
              <button type="button" aria-label="关闭账号管理" className="grid size-11 place-items-center rounded-full bg-accent/10 text-accent" onClick={() => setActive(null)}><X size={19} /></button>
            </div>
            <div className="my-4 rounded-2xl bg-accent/10 p-4">
              <p className="break-all text-xl font-semibold">{accounts[active].name}</p>
              {active === "jm" && <p className="mt-2 break-words text-sm text-zinc-600">UID {String(user.uid)} · LV{user.level} {user.level_name} · {user.coin} 金币</p>}
            </div>
            <button type="button" className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-red-500/10 text-sm font-semibold text-red-600 dark:text-red-300"
              onClick={() => {
                setActive(null);
                if (active === "jm") props.onLogout();
                else { acfanLogout(); setAc(acfanMe()); }
              }}><LogOut size={18} />退出{accounts[active].label}登录</button>
          </div>
        </dialog>
      )}
      {visible.map(({ title, items }) => (
        <section key={title}>
          <h2 className="mb-3 mt-2 text-lg font-semibold tracking-tight text-zinc-900">{title}</h2>
          <div className="overflow-hidden rounded-[18px] bg-surface">
            {items.map((key, index) => {
              const { title, Icon } = categories[key];
              return (
                <button type="button" key={key} onClick={() => props.onSelect(key)}
                  className="flex w-full items-center gap-3 pl-4 text-left transition-colors hover:bg-accent/5 active:bg-accent/10">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <span className={`flex min-w-0 flex-1 items-center gap-2 py-3.5 pr-4 ${index ? "border-t border-zinc-200/60" : ""}`}>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium">{title}</span>
                      <span className="mt-0.5 block truncate text-xs text-zinc-600">{props.summaries[key]}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden />
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
