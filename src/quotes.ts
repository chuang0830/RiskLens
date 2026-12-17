import { useEffect, useState } from "react";
import type { Asset } from "./ledger";

type Quote = {
  price: number;
  previous: number;
  name: string;
  time: number;
  source: string;
};
const markets = ["", "US", "CRYPTO", "TW"];
export const assetKey = (h: Asset) => h.m + ":" + h.id;
export function useQuotes(assets: Asset[], live: boolean, attempt: number) {
  const keys = live ? assets.map(assetKey).sort().join(",") : "";
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [pending, setPending] = useState(Boolean(keys));
  useEffect(() => {
    if (!keys) {
      setQuotes({});
      setPending(false);
      return;
    }
    const controller = new AbortController();
    const queue = keys.split(",");
    const next: Record<string, Quote> = {};
    setPending(true);
    async function worker() {
      while (queue.length && !controller.signal.aborted) {
        const key = queue.shift()!;
        const [market, symbol] = key.split(":");
        try {
          const params = new URLSearchParams({
            market: markets[+market],
            symbol,
          });
          const response = await fetch("/api/v1/trade-plans/quote?" + params, {
            signal: controller.signal,
          });
          if (!response.ok) continue;
          const { data } = await response.json();
          if (
            [data?.price, data?.previous, data?.time].every(
              (n) => Number.isFinite(n) && n > 0,
            )
          )
            next[key] = data;
        } catch {
          /* Each unavailable asset is shown separately. */
        }
      }
    }
    void Promise.all(
      Array.from({ length: Math.min(4, queue.length) }, worker),
    ).then(() => {
      if (!controller.signal.aborted) {
        setQuotes(next);
        setPending(false);
      }
    });
    return () => controller.abort();
  }, [keys, attempt]);
  return { quotes, pending };
}
