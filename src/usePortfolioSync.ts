import { useEffect, useRef, useState } from "react";
import { portfolio, restored, syncPortfolio } from "./storage";
import type { Asset } from "./ledger";
import type { Prefs } from "./Preferences";

export function usePortfolioSync(
  live: boolean,
  paused: boolean,
  apply: (assets: Asset[], prefs: Prefs | null) => void,
) {
  const [read, mark] = useState(() => live && !portfolio?.unread);
  const [refreshInbox, refresh] = useState(0);
  const resume = useRef(false);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    if (!live) return;
    if (paused) {
      resume.current = true;
      return;
    }
    let cancelled = false,
      running = false,
      again = false;
    async function sync() {
      if (cancelled || document.hidden) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        const result = await syncPortfolio(() => cancelled);
        if (!result || cancelled) return;
        if (result.changed) applyRef.current(restored(), portfolio.prefs);
        mark(!result.unread);
        if (result.unread || result.changed) refresh((n) => n + 1);
      } catch {
        // Keep the last saved view when offline. Retry on reconnect or the next tick.
      } finally {
        running = false;
        if (again) {
          again = false;
          void sync();
        }
      }
    }
    const message = (e: MessageEvent) => {
      if (e.data?.type === "risklens-push") void sync();
    };
    const show = (e: PageTransitionEvent) => {
      if (e.persisted) void sync();
    };
    if (resume.current) {
      resume.current = false;
      void sync();
    }
    const timer = window.setInterval(sync, 300000);
    window.addEventListener("pageshow", show);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    navigator.serviceWorker?.addEventListener?.("message", message);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("pageshow", show);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
      navigator.serviceWorker?.removeEventListener?.("message", message);
    };
  }, [live, paused]);
  return { read, mark, refreshInbox };
}
