import { useEffect, useState, useMemo } from "react";
import Decimal from "decimal.js";
import type { DailyClose } from "../shared/history";
import { portfolioValuation } from "./portfolio-valuation";
import { account } from "./auth";
import { flushed } from "./storage";
import type { Asset } from "./ledger";
import { assetKey } from "./quotes";

const prefix = ["", "US:US:", "CRYPTO:CRYPTO:", "TW:TWSE:"];
export function useCloses(holdings: Asset[], live: boolean, attempt: number) {
  const keys = live
    ? holdings
        .filter((h) => Number(h.q) > 0)
        .map(assetKey)
        .sort()
        .join(",")
    : "";
  const [result, set] = useState<{
    keys: string;
    attempt: number;
    series: Map<string, DailyClose[]>;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    const series = new Map<string, DailyClose[]>();
    const queue = (keys ? keys.split(",") : []).filter((key) => {
      const saved =
        result?.attempt === attempt ? result.series.get(key) : undefined;
      if (saved) series.set(key, saved);
      return !saved;
    });
    async function worker() {
      while (queue.length && !controller.signal.aborted) {
        const key = queue.shift()!;
        const [m, id] = key.split(":");
        const assetId = prefix[+m] + encodeURIComponent(id);
        try {
          const response = await fetch(
            "/api/v1/trade-plans/assets/" + assetId + "/daily-close",
            {
              headers: { "X-RiskLens-Account": account!.id },
              signal: controller.signal,
            },
          );
          if (!response.ok) continue;
          const { data } = await response.json();
          if (Array.isArray(data) && data.length) series.set(key, data);
        } catch {
          /* Missing series are handled per market. */
        }
      }
    }
    async function load() {
      if (await flushed())
        await Promise.all(
          Array.from({ length: Math.min(4, queue.length) }, worker),
        );
      if (!controller.signal.aborted) set({ keys, attempt, series });
    }
    void load();
    return () => controller.abort();
  }, [keys, attempt]);
  return result?.keys === keys && result.attempt === attempt
    ? result.series
    : null;
}

export function HistoryChart({
  holdings,
  market,
  rate,
  usd,
  hidden,
  en,
  series,
}: {
  holdings: Asset[];
  market: number;
  rate: number | null;
  usd: boolean;
  hidden: boolean;
  en: boolean;
  series: ReturnType<typeof useCloses>;
}) {
  const { points, missingFx } = useMemo(() => {
    const selected = holdings.filter(
      (h) => Number(h.q) > 0 && (!market || market === h.m),
    );
    const missingFx = !rate && selected.some((h) => (h.m !== 3) !== usd);
    if (!series || missingFx) return { points: [], missingFx };
    const { points } = portfolioValuation(
      selected.map((h) => ({
        id: assetKey(h),
        quantity: new Decimal(h.q),
        rate:
          (h.m !== 3) === usd
            ? new Decimal(1)
            : usd
              ? new Decimal(1).div(rate!)
              : new Decimal(rate!),
        closes: series.get(assetKey(h)) ?? [],
      })),
    );
    return { points, missingFx };
  }, [holdings, market, rate, usd, series]);
  const tr = (zh: string, english: string) => (en ? english : zh);
  const title = tr("資產變化", "Portfolio value");
  if (points.length < 2)
    return (
      <section>
        <h2>{title}</h2>
        <small role="status">
          {!series
            ? tr("讀取歷史收盤價中…", "Loading closing prices…")
            : missingFx
              ? tr("缺少匯率，暫時無法換算。", "Exchange rate unavailable.")
              : tr(
                  "歷史收盤價不足，暫時無法繪圖。",
                  "Not enough closing prices to chart.",
                )}
        </small>
      </section>
    );
  const values = points.map((p) => Number(p.value));
  const min = Math.min(...values),
    max = Math.max(...values);
  const pad = (max - min) * 0.09 || max * 0.04 || 1;
  const low = Math.max(0, min - pad),
    high = max + pad;
  const last = points.length - 1;
  const x = (i: number) => 54 + (282 * i) / last;
  const y = (v: number) => 10 + (158 * (high - v)) / (high - low);
  const ticks = Math.min(5, points.length);
  const format = new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumSignificantDigits: 4,
  });
  return (
    <section>
      <h2>
        {title} <small>{usd ? "USD" : "TWD"}</small>
      </h2>
      <small>
        {market
          ? tr(
              "以目前持倉數量回算每日收盤市值",
              "Daily closes at current quantities",
            )
          : tr(
              "以目前持倉數量與最新匯率回算每日收盤市值",
              "Daily closes at current quantities and latest FX",
            )}
        <br />
        <time style={{ whiteSpace: "nowrap" }}>{points[0].date}</time> –{" "}
        <time style={{ whiteSpace: "nowrap" }}>{points[last].date}</time>
      </small>
      <svg
        role="img"
        className="chart"
        viewBox="0 0 358 200"
        aria-label={tr(
          "近 90 天回算市值走勢",
          "90-day portfolio value at current quantities",
        )}
      >
        {[0, 1, 2, 3].map((i) => {
          const v = high - ((high - low) * i) / 3;
          return (
            <g key={i}>
              <text x="47" y={y(v) + 4} textAnchor="end">
                {hidden ? "•••" : format.format(v)}
              </text>
              <path
                d={"M54 " + y(v) + " H336"}
                stroke="#283440"
                strokeDasharray={i === 3 ? "" : "3 3"}
              />
            </g>
          );
        })}
        <path
          d={values
            .map((v, i) => (i ? "L" : "M") + x(i) + " " + y(v))
            .join(" ")}
          fill="none"
          stroke="#e8eef4"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {Array.from({ length: ticks }, (_, i) => {
          const j = Math.round((last * i) / (ticks - 1));
          return (
            <text key={j} x={x(j)} y="190" textAnchor="middle">
              {points[j].date.slice(5).replace("-", "/")}
            </text>
          );
        })}
      </svg>
    </section>
  );
}
