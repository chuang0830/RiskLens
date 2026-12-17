import snapshot from "./catalog-snapshot.json";
import type { AssetMarket } from "../shared/asset-catalog";

export const otc = new Set(
  snapshot.TW.filter((row) => row[2] === "TPEx").map((row) => row[0]),
);
async function json(url: string) {
  const response = await fetch(url, {
    // Workers supports manual redirects here. The response.ok check rejects 3xx.
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
    headers: {
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0 (compatible; RiskLens/1.0)",
    },
  });
  if (!response.ok) throw Error("No quote");
  return response.json();
}

function quote(
  price: number,
  previous: number,
  time: number,
  name: string,
  source: string,
) {
  if (
    ![price, previous, time].every((n) => Number.isFinite(n) && n > 0) ||
    time > Date.now() + 300000 ||
    time < Date.now() - 10 * 86400000
  )
    throw Error("Invalid quote");
  return { price, previous, time, name, source };
}
async function taiwan(symbol: string) {
  const keys = ["tse", "otc"].map((v) => v + "_" + symbol + ".tw").join("|");
  const data = (await json(
    "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=" +
      encodeURIComponent(keys) +
      "&json=1&delay=0",
  )) as { msgArray?: Record<string, string>[] };
  const row = data.msgArray?.find(
    (r) => r.c === symbol && ["tse", "otc"].includes(r.ex) && Number(r.z) > 0,
  );
  if (!row) throw Error("No Taiwan trade");
  const date = row.d.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  return quote(
    Number(row.z),
    Number(row.y),
    Date.parse(date + "T" + row.t + "+08:00"),
    row.n || symbol,
    "TWSE MIS",
  );
}
async function chart(market: AssetMarket, ticker: string, host: string) {
  const data = (await json(
    "https://" +
      host +
      ".finance.yahoo.com/v8/finance/chart/" +
      encodeURIComponent(ticker) +
      "?range=1d&interval=1d",
  )) as {
    chart?: {
      result?: {
        meta?: {
          symbol: string;
          currency: string;
          instrumentType: string;
          exchangeTimezoneName: string;
          regularMarketPrice: number;
          regularMarketTime: number;
          chartPreviousClose: number;
          shortName?: string;
        };
      }[];
    };
  };
  const m = data.chart?.result?.[0]?.meta;
  if (
    !m ||
    m.symbol !== ticker ||
    m.currency !== (market === "TW" ? "TWD" : "USD") ||
    (market === "CRYPTO"
      ? m.instrumentType !== "CRYPTOCURRENCY"
      : !["EQUITY", "ETF", "MUTUALFUND"].includes(m.instrumentType)) ||
    (market === "US" && m.exchangeTimezoneName !== "America/New_York")
  )
    throw Error("Wrong instrument");
  return quote(
    m.regularMarketPrice,
    m.chartPreviousClose,
    m.regularMarketTime * 1000,
    m.shortName || ticker,
    "Yahoo Finance",
  );
}
export async function readQuote(market: AssetMarket, symbol: string) {
  if (market === "TW") {
    const first = otc.has(symbol) ? ".TWO" : ".TW";
    const second = first === ".TW" ? ".TWO" : ".TW";
    return taiwan(symbol)
      .catch(() => chart(market, symbol + first, "query1"))
      .catch(() => chart(market, symbol + second, "query2"));
  }
  const ticker =
    market === "CRYPTO" ? symbol + "-USD" : symbol.replaceAll(".", "-");
  return chart(market, ticker, "query1").catch(() =>
    chart(market, ticker, "query2"),
  );
}
