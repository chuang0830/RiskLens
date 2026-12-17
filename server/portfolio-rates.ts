import Decimal from "decimal.js";
import type { PortfolioRates } from "../shared/rates";

let cached: { until: number; data: PortfolioRates } | undefined;

async function readJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
    });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

async function fetchRates(): Promise<PortfolioRates> {
  const [fiat, stablecoin] = await Promise.all([
    readJson<{ date?: string; rate?: number; base?: string; quote?: string }>(
      "https://api.frankfurter.dev/v2/rate/USD/TWD",
    ),
    readJson<{ data?: { amount?: string; base?: string; currency?: string } }>(
      "https://api.coinbase.com/v2/prices/USDT-USD/spot",
    ),
  ]);
  const usd =
    fiat?.base === "USD" &&
    fiat.quote === "TWD" &&
    typeof fiat.rate === "number" &&
    Number.isFinite(fiat.rate) &&
    fiat.rate > 0
      ? new Decimal(fiat.rate)
      : null;
  const pair = stablecoin?.data;
  const usdtPrice =
    pair?.base === "USDT" && pair.currency === "USD" ? pair.amount : undefined;
  const usdt =
    usd &&
    typeof usdtPrice === "string" &&
    /^\d+(?:\.\d+)?$/.test(usdtPrice) &&
    new Decimal(usdtPrice).gt(0)
      ? usd.times(usdtPrice).toFixed()
      : null;
  return {
    USD: usd?.toFixed() ?? null,
    USDT: usdt,
    date: usd ? (fiat?.date ?? null) : null,
  };
}

export async function readPortfolioRates(): Promise<PortfolioRates> {
  if (cached && cached.until > Date.now()) return cached.data;
  const data = await fetchRates();
  cached = {
    until: Date.now() + (data.USD && data.USDT ? 15 * 60_000 : 60_000),
    data,
  };
  return data;
}
