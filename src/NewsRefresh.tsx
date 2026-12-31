import { useEffect, useState } from "react";
import { account } from "./auth";
import { flushed } from "./storage";

type Result = {
  currents?: boolean;
  localCurrents?: boolean;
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
  const key =
    (import.meta.env.DEV ? "risklens:local-news:" : "risklens:news-refresh:") +
    account?.id;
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
  const [started, setStarted] = useState(0);
  const busy = started !== 0;
  const elapsed = Math.max(0, Math.floor((now - started) / 1000));
  useEffect(() => {
    if (!waiting && !busy) return;
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [waiting, until, busy]);
  const [message, setMessage] = useState("");
  const [last, setLast] = useState<Result | null>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) || "null");
      return waiting && saved?.until === until ? saved.result : null;
    } catch {
      return null;
    }
  });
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
        "請等倒數結束後再取得新聞。",
        "Please wait until the countdown ends before fetching news again.",
      );
    const names = en
      ? ["", "US", "Crypto", "Taiwan"]
      : ["", "美股", "加密貨幣", "台股"];
    const list = (ids: Set<number>) =>
      [1, 2, 3]
        .filter((m) => ids.has(m))
        .map((m) => names[m])
        .join(en ? ", " : "、");
    const failed = new Set([...result.failed, ...result.missing]);
    // Only the market-level result can establish that every symbol was empty.
    const none = new Set(result.empty);
    const incomplete = new Set<number>();
    for (const { market, states } of result.details ?? []) {
      if (
        !failed.has(market) &&
        states.some((state) =>
          [
            "unavailable",
            "officialEmpty",
            "translationFailed",
            "incomplete",
          ].includes(state),
        )
      )
        incomplete.add(market);
    }
    for (const market of failed) none.delete(market);
    const unavailable = list(failed);
    const empty = list(none);
    const partialMarkets = list(incomplete);
    return [
      unavailable &&
        t(
          unavailable + "無法取得新聞。",
          "Could not fetch news for " + unavailable + ".",
        ),
      partialMarkets &&
        t(
          partialMarkets + "部分新聞來源或翻譯暫時無法使用。",
          "Some news sources or translations are unavailable for " +
            partialMarkets +
            ".",
        ),
      empty &&
        t(
          empty + "近 24 小時查無相關新聞。",
          "No related news in the past 24 hours for " + empty + ".",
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
      result.localCurrents &&
        result.saved > 0 &&
        t(
          "本機暫存 15 分鐘，未發送手機推播。",
          "Available locally for 15 minutes. No push sent.",
        ),
      !result.localCurrents &&
        result.saved > result.sent &&
        t(
          "部分或全部推播未確認送達，請查看推播紀錄。",
          "Check Notifications for any undelivered alerts.",
        ),
      result.feedLimited &&
        result.currents &&
        t(
          "Currents 查詢達到上限，請稍後再試。",
          "Currents rate limit reached. Try again later.",
        ),
      !result.currents &&
        result.feedLimited &&
        t(
          "今日新聞查詢額度已用完，每天台灣時間上午 8 點重置。",
          "Daily news limit reached. Resets at 00:00 UTC.",
        ),
      result.aiLimited &&
        t(
          "今日 AI 摘要額度已用完，仍可閱讀新聞原文。",
          "Daily AI limit reached. Original articles remain available.",
        ),
      (result.summaryFailed ?? (result.partial && !unavailable)) &&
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
    const startTime = Date.now();
    setStarted(startTime);
    setNow(startTime);
    const controller = new AbortController();
    let syncing = true;
    let timer: number | undefined;
    setLast(null);
    setMessage("");
    try {
      const synced = await Promise.race([
        flushed(),
        new Promise<false>((resolve) => {
          timer = window.setTimeout(() => resolve(false), 10000);
        }),
      ]);
      window.clearTimeout(timer);
      if (!synced) {
        setMessage(
          t(
            "設定尚未同步，未送出新聞查詢。請檢查連線後再試。",
            "Settings have not synced. News request not sent. Check your connection and retry.",
          ),
        );
        return;
      }
      syncing = false;
      timer = window.setTimeout(() => controller.abort(), 60000);
      const response = await fetch("/api/v1/push?news", {
        method: "POST",
        signal: controller.signal,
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
          if (result.status === "complete")
            sessionStorage.setItem(
              key,
              JSON.stringify({ until: deadline, result }),
            );
        } catch {
          /* In-memory countdown still works. */
        }
      }
      setLast(result);
      if (result.saved) received();
    } catch {
      if (!syncing && controller.signal.aborted) {
        setMessage(
          t(
            "等候新聞回應超過 60 秒。後端可能仍在處理，請稍後查看推播紀錄。",
            "No response after 60 seconds. The server may still be working. Check Notifications shortly.",
          ),
        );
        return;
      }
      setMessage(
        t(
          "無法確認結果，請查看推播紀錄。",
          "Unable to confirm. Check Notifications.",
        ),
      );
    } finally {
      window.clearTimeout(timer);
      setStarted(0);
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
            ? t("取得中…", "Fetching…") + " " + elapsed + "s"
            : waiting
              ? t(countdown + " 後可取得", "Retry in " + countdown)
              : t("立即取得新聞", "Fetch news now")}
        </button>
      </div>
      <small role="status">
        {busy
          ? t(
              "正在查詢訂閱新聞，完成後會在這裡顯示結果。",
              "Fetching subscription news. Results will appear here.",
            )
          : message ||
            (last &&
              (last.status !== "cooldown" || !last.retryAfterMs) &&
              describe(last)) ||
            (waiting &&
              t(
                "本次查詢已送出，倒數結束後可再次取得。",
                "Request submitted. You can retry when the countdown ends.",
              )) ||
            (import.meta.env.DEV &&
              t(
                "每檔最多 3 則近 24 小時新聞。使用 Currents 時僅在本機顯示。",
                "Up to 3 stories per symbol in 24 hours. Currents results are local only.",
              )) ||
            t(
              "每檔顯示近 24 小時內最多 3 則新聞或公告。手動取得也會發送推播。",
              "Up to 3 stories or filings per symbol from the last 24 hours. Manual requests also send push notifications.",
            )}
      </small>
    </>
  );
}
