import { useCallback, useEffect, useRef, useState } from "react";
import { detailFromHash, hashFor, type DetailView } from "./lib/detail.ts";

/**
 * The open detail view, kept in the URL hash so Back, Forward, and reload work. `open` adds a history entry; `close`
 * goes back when this page opened the view (so Back and the button agree), and otherwise just clears the hash.
 */
export function useDetail() {
  const [detail, setDetail] = useState(() => detailFromHash(window.location.hash));
  const openedHere = useRef(false);
  useEffect(() => {
    const onChange = () => setDetail(detailFromHash(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  const open = useCallback((view: DetailView) => {
    openedHere.current = true;
    window.location.hash = hashFor(view);
  }, []);
  const close = useCallback(() => {
    if (openedHere.current) {
      openedHere.current = false;
      window.history.back();
    } else {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setDetail(null);
    }
  }, []);
  return [detail, open, close] as const;
}
