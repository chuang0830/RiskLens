import { otc } from "./quotes";
import Decimal from "decimal.js";

export type QuoteAsset = {
  market: string;
  symbol: string;
  venue: string;
  currency: string;
};
export type AlertQuote = { price: string; time: number; source: string };
export type Sample = { time: number; low: number; high: number };
export type QuoteBindings = {
  ALPACA_KEY_ID?: string;
  ALPACA_SECRET_KEY?: string;
};

const timezones = { US: "America/New_York", TW: "Asia/Taipei" } as const;

// https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule?date=2027&response=json
// https://www.nyse.com/trade/hours-calendars
function dates(year: number, days: string) {
  return days.split(" ").map((day) => year + "-" + day);
}
const holidays = {
  TW: new Set([
    ...dates(
      2026,
      "01-01 02-12 02-13 02-15 02-16 02-17 02-18 02-19 02-20 02-27 02-28 04-03 04-04 04-05 04-06 05-01 06-19 09-25 09-28 10-09 10-10 10-25 10-26 12-25",
    ),
    ...dates(
      2027,
      "01-01 02-02 02-03 02-04 02-05 02-06 02-07 02-08 02-09 02-10 02-28 03-01 04-04 04-05 04-06 04-30 05-01 06-09 09-15 09-28 10-10 10-11 10-25 12-24 12-25 12-31",
    ),
  ]),
  US: new Set([
    ...dates(
      2026,
      "01-01 01-19 02-16 04-03 05-25 06-19 07-03 09-07 11-26 12-25",
    ),
    ...dates(
      2027,
      "01-01 01-18 02-15 03-26 05-31 06-18 07-05 09-06 11-25 12-24",
    ),
    ...dates(2028, "01-17 02-21 04-14 05-29 06-19 07-04 09-04 11-23 12-25"),
  ]),
};
const usEarlyClose = new Set([
  "2026-11-27",
  "2026-12-24",
  "2027-11-26",
  "2028-07-03",
  "2028-11-24",
]);

function sessionTime(market: keyof typeof timezones, time: number) {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en", {
      timeZone: timezones[market],
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(time)
      .map(({ type, value }) => [type, value]),
  );
  const minutes = Number(values.hour) * 60 + Number(values.minute);
  const date = `${values.year}-${values.month}-${values.day}`;
  const hours =
    market === "US" ? [570, usEarlyClose.has(date) ? 780 : 960] : [540, 810];
  return {
    open:
      !["Sat", "Sun"].includes(values.weekday) &&
      !holidays[market].has(date) &&
      minutes >= hours[0] &&
      minutes <= hours[1],
    date,
    minutes,
  };
}

export function shouldCheckMarket(market: string, time: number) {
  const minute = new Date(time).getUTCMinutes();
  if (market === "CRYPTO") return minute % 15 === 0;
  return (
    (market === "US" || market === "TW") &&
    minute % 5 === 0 &&
    sessionTime(market, time).open
  );
}

async function getJson<T>(
  url: string,
  headers?: HeadersInit,
): Promise<T | null> {
  try {
    const response = await fetch(url, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(5_000),
    });
    if (response.ok) return (await response.json()) as T;
  } catch {
    // Skip this sample if the provider is unavailable.
  }
  return null;
}

function checkedQuote(
  price: unknown,
  time: number,
  now: number,
  source: string,
): AlertQuote | null {
  const decimal =
    typeof price === "number" || typeof price === "string" ? String(price) : "";
  if (
    !/^\d{1,24}(?:\.\d{1,16})?$/.test(decimal) ||
    !new Decimal(decimal).gt(0) ||
    !Number.isSafeInteger(time) ||
    time < now - 300_000 ||
    time > now + 5_000
  )
    return null;
  return { price: decimal, time, source };
}

export function alpacaHeaders(env: QuoteBindings) {
  return env.ALPACA_KEY_ID && env.ALPACA_SECRET_KEY
    ? {
        "APCA-API-KEY-ID": env.ALPACA_KEY_ID,
        "APCA-API-SECRET-KEY": env.ALPACA_SECRET_KEY,
      }
    : undefined;
}

export function createUsAlertWindowReader(env: QuoteBindings) {
  const headers = alpacaHeaders(env);
  type CalendarDay = { date: string; open: string; close: string };
  const calendars = new Map<string, Promise<CalendarDay | undefined>>();

  return async (
    asset: QuoteAsset,
    scheduledTime: number,
  ): Promise<Sample[] | null> => {
    if (!headers || asset.currency !== "USD") return null;
    const session = sessionTime("US", scheduledTime);
    if (!session.open) return null;

    let calendar = calendars.get(session.date);
    if (!calendar) {
      const params = new URLSearchParams({
        start: session.date,
        end: session.date,
      });
      calendar = getJson<CalendarDay[]>(
        `https://paper-api.alpaca.markets/v2/calendar?${params}`,
        headers,
      ).then((days) =>
        Array.isArray(days)
          ? days.find(({ date }) => date === session.date)
          : undefined,
      );
      calendars.set(session.date, calendar);
    }
    const tradingDay = await calendar;
    if (!tradingDay) return null;

    const midnight =
      Math.floor(scheduledTime / 60_000) * 60_000 - session.minutes * 60_000;
    const toTimestamp = (time: string) => {
      if (!/^\d{2}:\d{2}$/.test(time)) return NaN;
      const [hour, minute] = time.split(":").map(Number);
      return midnight + (hour * 60 + minute) * 60_000;
    };
    const start = Math.max(
      toTimestamp(tradingDay.open),
      scheduledTime - 300_000,
    );
    const end = Math.min(toTimestamp(tradingDay.close), scheduledTime);
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      scheduledTime > end ||
      start > end
    )
      return null;

    const params = new URLSearchParams({
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
      feed: "iex",
      limit: "10000",
    });
    const url = `https://data.alpaca.markets/v2/stocks/${encodeURIComponent(asset.symbol)}/trades`;
    const samples: Sample[] = [];
    // Bound subrequests per symbol while preserving any trades already observed.
    for (let page = 0; page < 4; page++) {
      const result = await getJson<{
        symbol?: string;
        trades?: { p: number; t: string }[];
        next_page_token?: string | null;
      }>(`${url}?${params}`, headers);
      if (result?.symbol !== asset.symbol || !Array.isArray(result.trades))
        break;
      for (const trade of result.trades) {
        const time = Date.parse(trade.t);
        if (!(time >= start && time <= end)) continue;
        if (checkedQuote(trade.p, time, scheduledTime, "Alpaca IEX"))
          samples.push({ time, low: trade.p, high: trade.p });
      }
      if (!result.next_page_token) break;
      params.set("page_token", result.next_page_token);
    }
    return samples;
  };
}

const minute = 60_000;
function startTime(market: string, end: number) {
  if (market === "CRYPTO") return end - 15 * minute;
  const us = market === "US";
  const session = sessionTime(us ? "US" : "TW", end);
  return Math.max(
    end - 5 * minute,
    Math.floor(end / minute) * minute -
      (session.minutes - (us ? 570 : 540)) * minute,
  );
}

type Chart = {
  chart?: {
    result?: {
      meta: {
        symbol: string;
        currency: string;
        instrumentType: string;
        dataGranularity: string;
        exchangeTimezoneName: string;
        currentTradingPeriod?: { regular?: { end: number } };
        regularMarketTime?: number;
        regularMarketPrice?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: { low: (number | null)[]; high: (number | null)[] }[];
      };
    }[];
  };
};
async function readMinutes(asset: QuoteAsset, end: number) {
  const { market, symbol, currency } = asset;
  const ticker =
    market === "TW"
      ? symbol + (otc.has(symbol) ? ".TWO" : ".TW")
      : market === "CRYPTO"
        ? symbol + "-USD"
        : symbol.replaceAll(".", "-");
  const start = startTime(market, end);
  // A rolling range spans UTC midnight for crypto. Filter by timestamps locally.
  const params = new URLSearchParams({
    interval: "1m",
    period1: String(Math.floor(start / 1000)),
    period2: String(Math.floor(end / 1000) + 1),
  });
  for (const host of ["query1", "query2"]) {
    const data = await getJson<Chart>(
      "https://" +
        host +
        ".finance.yahoo.com/v8/finance/chart/" +
        encodeURIComponent(ticker) +
        "?" +
        params,
      { "User-Agent": "Mozilla/5.0 (compatible; RiskLens/1.0)" },
    );
    const result = data?.chart?.result?.[0],
      meta = result?.meta;
    if (
      !meta ||
      meta.symbol !== ticker ||
      meta.currency !== currency ||
      meta.dataGranularity !== "1m" ||
      (market === "CRYPTO"
        ? meta.instrumentType !== "CRYPTOCURRENCY"
        : !["EQUITY", "ETF", "MUTUALFUND"].includes(meta.instrumentType)) ||
      (market === "US" && meta.exchangeTimezoneName !== "America/New_York") ||
      (market === "TW" && meta.exchangeTimezoneName !== "Asia/Taipei")
    )
      continue;
    const bars = result?.indicators?.quote?.[0];
    const samples: Sample[] = [];
    for (const [i, stamp] of (result?.timestamp ?? []).entries()) {
      const time = stamp * 1000,
        low = bars?.low?.[i],
        high = bars?.high?.[i];
      if (
        time % minute !== 0 ||
        time < start ||
        time + minute > end ||
        !low ||
        !high ||
        low <= 0 ||
        high < low
      )
        continue;
      samples.push({ time, low, high });
    }
    // Include a timestamped trade (not the whole unfinished candle) at the boundary.
    const time = Number(meta.regularMarketTime) * 1000,
      price = meta.regularMarketPrice;
    // The provider sometimes stamps the closing auction a few seconds after close.
    const closingPrint =
      market !== "CRYPTO" &&
      Number(meta.currentTradingPeriod?.regular?.end) * 1000 === end &&
      time > end &&
      time <= end + 5000;
    if (price && price > 0 && time >= start && (time <= end || closingPrint))
      samples.push({
        time: closingPrint ? end : time,
        low: price,
        high: price,
      });
    if (samples.length) return samples;
  }
  return null;
}

export function createWindowReader(env: QuoteBindings) {
  const alpaca = createUsAlertWindowReader(env);
  return (asset: QuoteAsset, end: number) =>
    asset.market === "US" && alpacaHeaders(env)
      ? alpaca(asset, end)
      : readMinutes(asset, end);
}

// A minute candle is eligible only when its start is at or after arming.
export function extreme(
  samples: Sample[],
  market: string,
  end: number,
  since: number,
  side: "stop" | "target",
) {
  const start = Math.max(startTime(market, end), since);
  let best: { price: number; time: number } | undefined;
  for (const { time, low, high } of samples) {
    if (
      !Number.isSafeInteger(time) ||
      time < start ||
      time > end ||
      !Number.isFinite(low) ||
      !Number.isFinite(high) ||
      low <= 0 ||
      high < low
    )
      continue;
    const price = side === "stop" ? low : high;
    if (!best || (side === "stop" ? price < best.price : price > best.price))
      best = { time, price };
  }
  return best;
}
