import { NavLink, useLocation } from "react-router-dom";
import { UserRound } from "lucide-react";

const destinations = [
  { path: "home", label: "首页", ink: "M2 11Q6 6 11.5 2.6Q18 6 22 11M4.5 10L5 19Q5 21 10 20.5V15Q12 14 14 15L14.3 21Q20 21 19.5 18L19 9" },
  { path: "community", label: "社区", ink: "M4 16Q1 14 2 8Q2 3 10 3Q18 3 18 9Q18 15 10 15L5 19Z M7 9h.2M12 9h.2M20 10Q24 16 19 18L19 22L14 19H11" },
  { path: "search", label: "搜索", ink: "M17.5 10C18 20 2 21 2.5 10C3 0 17 0 17.5 10Z M15.5 16L21.5 22M6 10Q6 8 8 7" },
  { path: "library", label: "书架", ink: "M3 4L7 3.8L7.5 19H3ZM10 3V19M13 6L17 5L21 18L17 19ZM2 21H22" },
  { path: "settings", label: "设置", ink: "M4 6H11M17 6H21M3 17H7M13 17H21M11 6C11 2 17 2 17 6Q17 9 14 9T11 6M7 17C7 13 13 13 13 17Q13 20 10 20T7 17" },
];

export default function SideNav(props: {
  variant?: "sidebar" | "bottom";
  user?: { username: string; uid: unknown; level?: number; levelName?: string };
}) {
  const bottom = props.variant === "bottom";
  const { user } = props;
  const location = useLocation();
  // Home already carries the search field in its top row; the separate search
  // button only appears on the other tabs.
  const onHome = location.pathname === "/home/home" || location.pathname === "/home";
  return (
    <div className={bottom ? "mobile-bottom-nav fixed z-30" : "space-y-3"}>
      <nav aria-label="主导航" className={bottom ? "jm-dock" : "rounded-3xl bg-surface p-2"}>
        {destinations.filter(item => !bottom || item.path !== "search").map(({path, label, ink}) => (
          <NavLink key={path} to={`/home/${path}`} className={bottom ? "jm-destination" : "flex items-center gap-3 rounded-full p-3 text-sm aria-[current=page]:bg-accent/10"}>
            <span><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ink}/></svg></span>
            {label}
          </NavLink>
        ))}
      </nav>
      {bottom && !onHome && <NavLink className="jm-find" aria-label="搜索漫画" to="/home/search">
        <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="8"/><path d="m16.5 16.5 5 5"/></svg>
      </NavLink>}
      {!bottom && user && (
        <section aria-label="登录信息" className="flex items-start gap-3 rounded-[20px] border border-hairline bg-surface/80 p-4">
          <span className="grid h-9 w-9 flex-none place-items-center rounded-full bg-accent/10 text-accent"><UserRound size={18} /></span>
          <div className="min-w-0 space-y-1 text-xs text-zinc-600">
            <div className="truncate text-sm font-semibold text-zinc-900">{user.username}</div>
            <div className="truncate">UID：{String(user.uid)}</div>
            <div className="break-words">{user.level != null && `LV${user.level} `}{user.levelName}</div>
          </div>
        </section>
      )}
    </div>
  );
}
