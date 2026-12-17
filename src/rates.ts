import { useEffect, useState } from "react";
import type { PortfolioRates } from "../shared/rates";
import { demoRate } from "./demo";

export function useRates(live: boolean) {
  const [data, setData] = useState<PortfolioRates>();
  const [loading, setLoading] = useState(live);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!live) return;
    const controller = new AbortController();
    setLoading(true);
    async function load() {
      try {
        const response = await fetch("/api/v1/trade-plans/exchange-rates", {
          signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const { data } = await response.json();
        if (!Number.isFinite(Number(data?.USD)) || Number(data.USD) <= 0)
          throw Error();
        if (!controller.signal.aborted) setData(data);
      } catch {
        if (!controller.signal.aborted) setData(undefined);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [live, attempt]);
  return {
    rate: live ? Number(data?.USD) || null : demoRate,
    date: data?.date,
    loading,
    attempt,
    reload: () => retry((n) => n + 1),
  };
}
