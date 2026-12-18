import { useEffect, useState, useRef } from "react";
import { flushed } from "./storage";

export function UpdatePrompt({
  en,
  editing,
}: {
  en: boolean;
  editing: boolean;
}) {
  const prompt = useRef<HTMLElement>(null);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let checking = false;
    async function check() {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const response = await fetch("/version.json", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) return;
        const { version } = await response.json();
        if (typeof version === "string" && version)
          setAvailable(version !== import.meta.env.APP_VERSION);
      } catch {
        // A failed check should not interrupt the portfolio.
      } finally {
        checking = false;
      }
    }
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    window.addEventListener("online", check);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("online", check);
    };
  }, []);
  if (!available || editing) return null;
  async function update() {
    setBusy(true);
    try {
      setOffline(false);
      const response = await fetch("/version.json", {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok || !(await response.json()).version) throw Error();
      if ((await flushed()) && prompt.current) location.reload();
    } catch {
      setOffline(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <aside ref={prompt} className="update-prompt" aria-live="polite">
      <strong>
        {en ? "A new version of RiskLens is available" : "RiskLens 有新版本"}
      </strong>
      <p>
        {offline
          ? en
            ? "Check your connection and try again."
            : "請確認網路連線後再試。"
          : en
            ? "Update to get the latest features."
            : "更新後即可使用最新功能。"}
      </p>
      <div>
        <button
          className="pill"
          disabled={busy}
          onClick={() => setAvailable(false)}
        >
          {en ? "Later" : "稍後更新"}
        </button>
        <button className="primary" disabled={busy} onClick={update}>
          {en ? "Update now" : "立即更新"}
        </button>
      </div>
    </aside>
  );
}
