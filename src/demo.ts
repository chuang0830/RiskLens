// Fictional preview only. Keep all display surfaces on the same fixture.
export const markets = ["全部", "美股", "加密貨幣", "台股"];
export const colors = ["", "#3071d6", "#ed9008", "#0f9394"];
export const demoRate = 32;
export const holdings = [
  {
    m: 1,
    id: "MSFT",
    name: "Microsoft",
    price: "435.00",
    day: 1.16,
    q: "6",
    cost: "420.00",
  },
  {
    m: 1,
    id: "AAPL",
    name: "Apple",
    price: "224.00",
    day: -0.67,
    q: "12",
    cost: "208.50",
  },
  {
    m: 2,
    id: "BTC",
    name: "Bitcoin",
    price: "68,000.00",
    day: -1.45,
    q: "0.025",
    cost: "72,000.00",
  },
  {
    m: 3,
    id: "2330",
    name: "台積電",
    price: "980.00",
    day: -0.51,
    q: "80",
    cost: "915.00",
  },
  {
    m: 3,
    id: "2886",
    name: "兆豐金",
    price: "40.50",
    day: 0.75,
    q: "1,500",
    cost: "38.20",
  },
];
// Relative paths for each mock market, ending at the current valuation.
const paths = [
  [],
  [
    91, 93, 92, 95, 94, 96, 93, 92, 94, 93, 96, 98, 96, 97, 99, 98, 101, 99,
    100, 102, 99, 100,
  ],
  [
    114, 108, 112, 103, 107, 111, 105, 99, 103, 106, 102, 97, 101, 99, 102, 98,
    94, 96, 97, 99, 102, 100,
  ],
  [
    88, 90, 92, 91, 87, 89, 90, 93, 95, 96, 94, 96, 98, 97, 96, 98, 97, 101,
    103, 102, 100, 100,
  ],
];
export function trend(market: number, totals: number[][]) {
  return paths[1].map((_, i) =>
    paths.reduce(
      (sum, path, m) =>
        !m || (market && m !== market)
          ? sum
          : sum + (totals[m][0] * path[i]) / 100000,
      0,
    ),
  );
}
