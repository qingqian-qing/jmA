import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import type { Session } from "../auth/session";
import SearchPage from "./SearchPage";

/** The bottom-navigation search is always the JM comic search. */
export default function UnifiedSearchPage(props: {
  session: Session;
  onAuthExpired: () => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = `${location.pathname}${location.search}`;
  const openComic = useCallback(
    (aid: string) => navigate(`/detail/${aid}`, { state: { fromPath } }),
    [fromPath, navigate],
  );

  return (
    <SearchPage
      session={props.session}
      onAuthExpired={props.onAuthExpired}
      onOpenComic={openComic}
    />
  );
}
