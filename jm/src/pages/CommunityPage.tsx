import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { UserRound, LogOut } from "lucide-react";
import AcfanCommunityPanel from "../acfan/AcfanCommunityPanel";
import AcfanLoginDialog from "../acfan/AcfanLoginDialog";
import { acfanLogout, acfanMe } from "../acfan/client";

export default function CommunityPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [account, setAccount] = useState(() => acfanMe());
  const [loginOpen, setLoginOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const sync = () => setAccount(acfanMe());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const openPost = (id: string) => {
    navigate(`/video/community/${encodeURIComponent(id)}`, {
      state: { background: { pathname: location.pathname, search: location.search, hash: location.hash } },
    });
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <header className="flex min-h-11 items-center justify-between gap-3 text-zinc-900">
        <h1 className="text-[28px] font-bold tracking-tight">社区</h1>
        {account.loggedIn ? (
            <button
              type="button"
              onClick={() => {
                acfanLogout();
                setAccount(acfanMe());
                setRefreshKey((key) => key + 1);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-surface px-4 text-sm hover:bg-zinc-50"
              title={`退出 ${account.account}`}
            >
              <LogOut size={16} />退出
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setLoginOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-surface px-4 text-sm hover:bg-zinc-50"
            >
              <UserRound size={16} />登录 A站
            </button>
          )}
      </header>
      <AcfanCommunityPanel
        key={`${account.account}:${refreshKey}`}
        account={account}
        onRequireLogin={() => setLoginOpen(true)}
        onOpenPost={openPost}
      />
      <AcfanLoginDialog
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onLoggedIn={() => {
          setAccount(acfanMe());
          setRefreshKey((key) => key + 1);
        }}
      />
    </div>
  );
}
