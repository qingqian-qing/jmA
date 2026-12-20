import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import type { Session } from "../auth/session";
import { useSourceMode } from "../source";
import SourceSwitch from "../components/SourceSwitch";
import HomePage from "./HomePage";
import VideoHomePage from "./VideoHomePage";

export default function SourceHomePage(props: {
  session: Session;
  onAuthExpired: () => void;
}) {
  const [source] = useSourceMode();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = `${location.pathname}${location.search}`;
  const openComic = useCallback(
    (aid: string) => navigate(`/detail/${aid}`, { state: { fromPath } }),
    [fromPath, navigate],
  );

  return (
    <main aria-label={source === "acfan" ? "A站视频" : "JM 漫画"} className="min-w-0 pb-4 text-zinc-900">
      <header className="mb-4 flex items-center justify-between pt-3">
        <h1 className="jm-heading">首页</h1>
        <SourceSwitch />
      </header>
      {source === "acfan" ? (
        <VideoHomePage />
      ) : (
        <HomePage
          session={props.session}
          onAuthExpired={props.onAuthExpired}
          onOpenComic={openComic}
        />
      )}
    </main>
  );
}
