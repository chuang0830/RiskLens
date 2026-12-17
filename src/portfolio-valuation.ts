import Decimal from "decimal.js";
import type { DailyClose } from "../shared/history";

export interface ValuationPoint {
  date: string;
  value: string;
}

interface HoldingSeries {
  id: string;
  quantity: Decimal;
  rate: Decimal;
  closes: DailyClose[];
}

export function portfolioValuation(holdings: HoldingSeries[]) {
  if (!holdings.length || holdings.some(({ closes }) => !closes.length))
    return { points: [], latest: new Map<string, Decimal>() };

  const dates = [
    ...new Set(
      holdings.flatMap(({ closes }) => closes.map(({ date }) => date)),
    ),
  ].sort();
  const series = holdings.map(({ id, quantity, rate, closes }) => ({
    id,
    size: quantity.times(rate),
    closes,
    index: -1,
  }));
  const points: ValuationPoint[] = [];
  let latest = new Map<string, Decimal>();

  for (const date of dates) {
    const values = new Map<string, Decimal>();
    for (const holding of series) {
      while (
        holding.index + 1 < holding.closes.length &&
        holding.closes[holding.index + 1].date <= date
      )
        holding.index += 1;
      const close = holding.closes[holding.index];
      if (close) values.set(holding.id, holding.size.times(close.price));
    }
    // Start the curve only once each eligible holding has an observed close.
    if (values.size !== holdings.length) continue;
    latest = values;
    const value = [...values.values()].reduce(
      (sum, item) => sum.plus(item),
      new Decimal(0),
    );
    points.push({ date, value: value.toFixed() });
  }

  return { points, latest };
}
