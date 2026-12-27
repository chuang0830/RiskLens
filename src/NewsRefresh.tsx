import { useEffect, useState } from "react";
import { account } from "./auth";
import { flushed } from "./storage";

type Result = {
  status: "unconfigured" | "empty" | "cooldown" | "complete";
  retryAfterMs?: number;
  saved: number;
  sent: number;
  missing: number[];
  failed: number[];
  details?: { market: number; id: string; states: string[] }[];
  summaryFailed?: boolean;
  empty: number[];
  partial: boolean;
  feedLimited?: boolean;
  aiLimited?: boolean;
};
export function NewsRefresh({
  en,
  received,
}: {
  en: boolean;
  received: () => void;
}) {
  const key = "risklens:news-refresh:" + account?.id;
  const [until, setUntil] = useState(() => {
    try {
      return Number(localStorage.getItem(key)) || 0;
    } catch {
      return 0;
    }
  });
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  const waiting = seconds > 0;
  const countdown = [Math.floor(seconds / 60), seconds % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
  useEffect(() => {
    if (!waiting) return;
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [waiting, until]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const t = (zh: string, english: string) => (en ? english : zh);
  function describe(result: Result) {
    if (result.status === "unconfigured")
      return t(
        "尚未設定可用的新聞來源，請聯絡管理員。",
        "No news source is configured. Contact the administrator.",
      );
    if (result.status === "empty")
      return t(
        "請先到推播紀錄的「個股訂閱」選擇標的。",
        "Subscribe to a symbol in Notifications first.",
      );
    if (result.status === "cooldown")
      return t(
        "每 5 分鐘可取得一次新聞，請稍後再試。",
        "Please wait five minutes between requests.",
      );
    const names = en
      ? ["", "US", "Crypto", "Taiwan"]
      : ["", "美股", "加密", "台股"];
    const list = (ids: number[]) =>
      ids.map((m) => names[m]).join(en ? ", " : "、");
    const details = result.details ?? [];
    function symbols(state: string) {
      return names
        .flatMap((name, market) => {
          const ids = details
            .filter((d) => d.market === market && d.states.includes(state))
            .map((d) => d.id);
          return ids.length ? [name + " " + ids.join(en ? ", " : "、")] : [];
        })
        .join(en ? "; " : "、");
    }
    const empty = symbols("empty") || list(result.empty);
    const unavailable = symbols("unavailable");
    const failed = result.failed.filter(
      (m) =>
        !details.some(
          (d) => d.market === m && d.states.includes("unavailable"),
        ),
    );
    return [
      symbols("backup") &&
        symbols("backup") +
          t(" 已改用 GDELT 備援新聞。", " used GDELT backup news."),
      symbols("incomplete") &&
        symbols("incomplete") +
          t(
            " 部分來源無法取得，已保留可用內容。",
            " has partial coverage. Available stories were saved.",
          ),
      unavailable &&
        unavailable +
          t(
            " 無法取得新聞，請稍後再試。",
            " news could not be retrieved. Try again later.",
          ),
      result.saved > 0 &&
        t(
          "已新增 " + result.saved + " 則至推播紀錄。",
          result.saved + " saved to Notifications.",
        ),
      result.sent > 0 &&
        t(
          "推播服務已接受 " + result.sent + " 則。",
          result.sent + " accepted by the push service.",
        ),
      result.saved > result.sent &&
        t(
          "部分或全部推播未確認送達，請查看推播紀錄。",
          "Check Notifications for any undelivered alerts.",
        ),
      result.feedLimited &&
        t(
          "今日新聞查詢額度已用完，仍可查看已儲存的新聞。",
          "Daily news limit reached. Saved news is still available.",
        ),
      result.aiLimited &&
        t(
          "今日 AI 摘要額度已用完，仍可閱讀新聞原文。",
          "Daily AI limit reached. Original articles remain available.",
        ),
      (result.summaryFailed ?? result.partial) &&
        !result.aiLimited &&
        !result.feedLimited &&
        t(
          result.summaryFailed
            ? "部分新聞暫時無法產生 AI 摘要。"
            : "部分來源或 AI 摘要暫時無法使用。",
          result.summaryFailed
            ? "Some AI summaries are unavailable."
            : "Some sources or AI summaries are unavailable.",
        ),
      result.missing.length > 0 &&
        list(result.missing) +
          t("尚未設定來源。", " sources are not configured."),
      empty &&
        empty +
          " " +
          t(
            "近 24 小時查無相關新聞。",
            "No related news in the last 24 hours.",
          ),
      failed.length > 0 &&
        list(failed) +
          t("取得失敗，請稍後再試。", " failed. Please try again later."),
    ]
      .filter(Boolean)
      .join(" ");
  }
  async function refresh() {
    if (!account) {
      setMessage(
        t(
          "體驗模式提供範例新聞。請登入後取得訂閱新聞。",
          "Demo mode shows samples. Sign in to fetch news.",
        ),
      );
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      if (!(await flushed())) throw Error();
      const response = await fetch("/api/v1/push?news", {
        method: "POST",
        headers: { "X-RiskLens": "1", "X-RiskLens-Account": account.id },
      });
      if (!response.ok) throw Error();
      const result: Result = await response.json();
      if (result.retryAfterMs) {
        const start = Date.now();
        const deadline = start + result.retryAfterMs;
        setNow(start);
        setUntil(deadline);
        try {
          localStorage.setItem(key, String(deadline));
        } catch {
          /* In-memory countdown still works. */
        }
      }
      setMessage(
        result.status === "cooldown" && result.retryAfterMs
          ? ""
          : describe(result),
      );
      if (result.saved) received();
    } catch {
      setMessage(
        t(
          "無法確認結果，請查看推播紀錄。",
          "Unable to confirm. Check Notifications.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="pref">
        <b>{t("訂閱新聞", "News")}</b>
        <button
          className="pill news-refresh"
          disabled={busy || waiting}
          onClick={refresh}
        >
          {busy
            ? t("取得中…", "Fetching…")
            : waiting
              ? t(countdown + " 後可取得", "Retry in " + countdown)
              : t("立即取得新聞", "Fetch news now")}
        </button>
      </div>
      <small role="status">
        {message ||
          t(
            "每檔顯示近 24 小時內最多 3 則新聞或公告。手動取得也會發送推播。",
            "Up to 3 stories or filings per symbol from the last 24 hours. Manual requests also send push notifications.",
          )}
      </small>
    </>
  );
}
