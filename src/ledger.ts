import Decimal from "decimal.js";
import {
  applyPositionTrade,
  type PositionSnapshot,
} from "../shared/domain/position";
import { calculateAlertLevels } from "../shared/asset-alerts";
import { holdings } from "./demo";
export type Entry = {
  date: string;
  side: "初始" | "買入" | "賣出";
  quantity: string;
  price: string;
};
export type Rule = { price: string; on: boolean; triggered?: boolean };
export const sides = ["停損", "停利"] as const;
export type Asset = (typeof holdings)[number] & {
  value: number;
  gain: number;
  pct: number;
  entries: Entry[];
  rules: Record<(typeof sides)[number], Rule>;
  risk: string;
  ratio: string;
  basis: string;
  synthetic?: boolean;
};
export const clean = (v: string) => v.replaceAll(",", "");
export const fmt = (v: string) => new Decimal(v).toDecimalPlaces(10).toFixed();
export const blank = (): Asset["rules"] => ({
  停損: { price: "", on: false },
  停利: { price: "", on: false },
});
export function initial(): Asset[] {
  return holdings.map((h) => {
    const entries: Entry[] = [
      { date: "", side: "初始", quantity: clean(h.q), price: clean(h.cost) },
    ];
    return replay(
      {
        ...h,
        value: 0,
        gain: 0,
        pct: 0,
        entries,
        basis: new Decimal(clean(h.q)).mul(clean(h.cost)).toFixed(),
        risk: "",
        ratio: "3",
        rules:
          h.id === "AAPL"
            ? {
                停損: { price: "195.00", on: true },
                停利: { price: "222.00", on: false, triggered: true },
              }
            : blank(),
      },
      entries,
    );
  });
}
export function replay(h: Asset, entries: Entry[], en = false): Asset {
  let position: PositionSnapshot | null = null;
  const ordered = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  if (ordered.some((e, i) => i && e.side === "初始"))
    throw Error(
      en
        ? "The initial position cannot be dated after other trades."
        : "初始持倉日期不可晚於其他交易。",
    );
  for (const e of ordered) {
    const result: ReturnType<typeof applyPositionTrade> = applyPositionTrade(
      position,
      { ...e, side: e.side === "賣出" ? "SELL" : "BUY" },
    );
    if (!result.ok)
      throw Error(
        result.code === "INSUFFICIENT_QUANTITY"
          ? en
            ? "You cannot sell more than you held on that date."
            : "賣出數量超過當時持倉，請確認數量及日期。"
          : result.code === "POSITION_CLOSED"
            ? en
              ? "This position is closed. Edit the earlier transactions first."
              : "已清倉，請先調整交易紀錄。"
            : en
              ? "Quantity and price must be positive numbers."
              : "數量和價格須為有效正數。",
      );
    position = result.position;
  }
  const q = position?.quantity ?? "0",
    basis = position?.costBasis ?? "0",
    cost = fmt(position?.averageCost ?? "0");
  const next = {
    ...h,
    q,
    cost,
    basis,
    entries: ordered,
    ...valuation(h.price, q, basis),
  };
  if (!+q) return { ...next, risk: "", rules: blank() };
  if (h.risk) {
    const levels = calculateAlertLevels(cost, h.risk, h.ratio);
    if (!levels)
      throw Error(
        en
          ? "Unable to recalculate prices. Turn off automatic risk / reward first."
          : "新均價無法計算點位，請先關閉風險報酬管理。",
      );
    next.rules = {
      停損: { ...h.rules.停損, price: levels.stop },
      停利: { ...h.rules.停利, price: levels.target },
    };
  }
  return next;
}
function valuation(price: string, q: string, basis: string) {
  const value = new Decimal(clean(price)).mul(q),
    gain = value.minus(basis);
  return {
    value: value.toNumber(),
    gain: gain.toNumber(),
    pct: +basis ? gain.div(basis).mul(100).toNumber() : 0,
  };
}
export function markToMarket(
  h: Asset,
  quote: { price: number; previous: number; name: string },
) {
  const price = new Decimal(quote.price).toFixed();
  return {
    ...h,
    price,
    name: quote.name,
    synthetic: false,
    day: (quote.price / quote.previous - 1) * 100,
    ...valuation(price, h.q, h.basis),
  };
}
// Holdings stay in their ledger currency. Conversion is display-only.
export function convert(h: Asset, usd: boolean, rate: number | null) {
  if ((h.m !== 3) === usd) return h;
  if (!rate) return null;
  const fx = (n: number) =>
    (usd ? new Decimal(n).div(rate) : new Decimal(n).mul(rate)).toNumber();
  return { ...h, value: fx(h.value), gain: fx(h.gain) };
}
export function summary(items: Asset[], market: number) {
  const group = items.filter((h) => !market || h.m === market);
  const total = group.reduce((n, h) => n + h.value, 0),
    gain = group.reduce((n, h) => n + h.gain, 0),
    day = group.reduce((n, h) => n + (h.value * h.day) / (100 + h.day), 0);
  return [
    total,
    day,
    total ? (100 * day) / (total - day) : 0,
    gain,
    total - gain ? (100 * gain) / (total - gain) : 0,
  ];
}
export function validLevel(price: string) {
  return /^\d+([.]\d{1,16})?$/.test(price) && new Decimal(price).gt(0);
}
// Check at arm time only. A missing market price must not trigger an alert.
export function checkLevels(h: Asset, price: string | null = h.price): Asset {
  const rules = { ...h.rules };
  const quote = price ? new Decimal(clean(price)) : null;
  for (const side of sides) {
    const r = rules[side];
    if (!validLevel(r.price)) {
      rules[side] = { price: "", on: false };
      continue;
    }
    if (
      quote &&
      r.on &&
      (side === "停損" ? quote.lte(r.price) : quote.gte(r.price))
    ) {
      rules[side] = { ...r, on: false, triggered: true };
    }
  }
  return { ...h, rules };
}
