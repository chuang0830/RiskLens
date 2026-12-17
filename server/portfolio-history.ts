import type { DailyClose } from "../shared/history";
import { otc } from "./quotes";
type QuoteAsset = {
  market: string;
  venue: string;
  symbol: string;
  currency: string;
};
const day = 86_400_000;
const lookbackDays = 90;
function dateFormatter(timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}
const taipei = dateFormatter("Asia/Taipei");
const taipeiTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Taipei",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const marketDates: Record<string, Intl.DateTimeFormat> = {
  US: dateFormatter("America/New_York"),
  TW: taipei,
  CRYPTO: dateFormatter("UTC"),
};
const cache = new Map<string, { expires: number; result: DailyClose[] }>();

async function loadJson<T>(url: string, headers?: Record<string, string>) {
  const response = await fetch(url, {
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error("Historical data provider unavailable");
  return (await response.json()) as T;
}

function close(date: string, value: unknown): DailyClose | null {
  const price =
    typeof value === "number"
      ? String(value)
      : typeof value === "string"
        ? value.replaceAll(",", "").trim()
        : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    /^\d+(?:\.\d+)?$/.test(price) &&
    Number(price) > 0 &&
    Number.isFinite(Number(price))
    ? { date, price }
    : null;
}

async function publicHistory(asset: QuoteAsset) {
  const { market, symbol } = asset;
  const suffix =
    market === "TW"
      ? otc.has(symbol)
        ? ".TWO"
        : ".TW"
      : market === "CRYPTO"
        ? "-USD"
        : "";
  const ticker =
    (market === "US" ? symbol.replaceAll(".", "-") : symbol) + suffix;
  const url =
    "/v8/finance/chart/" +
    encodeURIComponent(ticker) +
    "?range=3mo&interval=1d";
  type Chart = {
    chart?: {
      result?: {
        meta?: {
          symbol: string;
          currency: string;
          instrumentType: string;
          exchangeTimezoneName: string;
        };
        timestamp?: number[];
        indicators?: { quote?: { close?: (number | null)[] }[] };
      }[];
    };
  };
  const read = (host: string) =>
    loadJson<Chart>("https://" + host + ".finance.yahoo.com" + url, {
      "User-Agent": "Mozilla/5.0 (compatible; RiskLens/1.0)",
    });
  const data = await read("query2").catch(() => read("query1"));
  const result = data.chart?.result?.[0],
    meta = result?.meta;
  if (
    !meta ||
    meta.symbol !== ticker ||
    meta.currency !== asset.currency ||
    (market === "CRYPTO") !== (meta.instrumentType === "CRYPTOCURRENCY") ||
    (market === "US" && meta.exchangeTimezoneName !== "America/New_York")
  )
    return [];
  const prices = result?.indicators?.quote?.[0]?.close ?? [];
  return (result?.timestamp ?? []).map((time, i) =>
    Number.isFinite(time)
      ? close(marketDates[market].format(time * 1000), prices[i])
      : null,
  );
}

function taiwanClose([date, , , , , , price]: string[]) {
  const parts = /^(\d{2,4})\/(\d{1,2})\/(\d{1,2})$/.exec(date);
  if (!parts) return null;
  const [, year, month, day] = parts;
  return close(
    `${Number(year) + (year.length < 4 ? 1911 : 0)}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`,
    price,
  );
}

async function taiwanHistory(asset: QuoteAsset, start: string, end: string) {
  const months = new Set<string>();
  const first = Date.parse(start);
  const last = Date.parse(end);
  for (let time = first; time <= last; time += day)
    months.add(new Date(time).toISOString().slice(0, 7));

  return (
    await Promise.all(
      [...months].map(async (month) => {
        if (asset.venue.toUpperCase() === "TPEX" || otc.has(asset.symbol)) {
          const params = new URLSearchParams({
            code: asset.symbol,
            date: month.replace("-", "/") + "/01",
            response: "json",
          });
          const { tables } = await loadJson<{
            tables?: { data?: string[][] }[];
          }>(
            "https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?" +
              params,
          );
          return (tables?.[0]?.data ?? []).map(taiwanClose);
        }
        const params = new URLSearchParams({
          stockNo: asset.symbol,
          date: month.replace("-", "") + "01",
          response: "json",
        });
        const { data } = await loadJson<{ data?: string[][] }>(
          "https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?" + params,
        );
        return (data ?? []).map(taiwanClose);
      }),
    )
  ).flat();
}

export async function readDailyCloses(
  asset: QuoteAsset,
): Promise<DailyClose[]> {
  const dates = marketDates[asset.market];
  if (!dates) return [];
  if (asset.market === "CRYPTO" && asset.currency !== "USD") return [];
  const now = new Date();
  const today = dates.format(now);
  const latestDay =
    asset.market === "TW" && taipeiTime.format(now) >= "13:30"
      ? Date.parse(today)
      : Date.parse(today) - day;
  const end = new Date(latestDay).toISOString().slice(0, 10);
  const start = new Date(latestDay - (lookbackDays - 1) * day)
    .toISOString()
    .slice(0, 10);
  const key = [
    asset.currency,
    asset.market,
    asset.venue,
    asset.symbol,
    end,
  ].join(":");
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.result;
  let points =
    asset.market === "TW"
      ? await taiwanHistory(asset, start, end).catch(() => [])
      : [];
  if (!points.some(Boolean)) points = await publicHistory(asset);
  const days = new Map<string, DailyClose>();
  for (const point of points) {
    if (point && point.date >= start && point.date <= end)
      days.set(point.date, point);
  }
  const result = [...days.values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  if (result.length) {
    if (cache.size >= 256) cache.delete(cache.keys().next().value!);
    cache.set(key, { expires: Date.now() + 15 * 60_000, result });
  }
  return result;
}
