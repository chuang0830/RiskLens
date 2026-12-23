import {
  assetCatalog,
  type CatalogAsset,
  type MarketCatalog,
  type AssetMarket,
} from "../shared/asset-catalog";

export const codes: Record<number, AssetMarket> = {
  1: "US",
  2: "CRYPTO",
  3: "TW",
};
export const normalize = (s: string) =>
  s.trim().toUpperCase().replaceAll("臺", "台");
export const ticker = (a: CatalogAsset, market: AssetMarket) =>
  market === "CRYPTO" ? a.symbol + "/USDT" : a.symbol;

export function search(
  items: CatalogAsset[],
  market: AssetMarket,
  query: string,
  exists: (symbol: string) => boolean,
) {
  const exact: CatalogAsset[] = [],
    names: CatalogAsset[] = [],
    partial: CatalogAsset[] = [];
  for (const a of items) {
    const code = normalize(ticker(a, market)),
      name = normalize(a.name),
      alias = normalize(a.alias ?? "");
    if (exists(a.symbol)) continue;
    if (normalize(a.symbol) === query || code === query) exact.push(a);
    else if (name === query || alias === query) names.push(a);
    else if (
      code.includes(query) ||
      name.includes(query) ||
      alias.includes(query)
    )
      partial.push(a);
  }
  return [...exact, ...names, ...partial];
}

export async function getCatalog(
  code: AssetMarket,
  signal: AbortSignal,
): Promise<MarketCatalog> {
  try {
    const response = await fetch(
      "/api/v1/trade-plans/asset-catalog?market=" + code,
      { signal },
    );
    if (!response.ok) throw Error();
    const { data } = await response.json();
    if (!Array.isArray(data?.assets)) throw Error();
    return data;
  } catch {
    return {
      partial: true,
      assets: Object.entries(assetCatalog[code].symbols).map(
        ([symbol, name]) => ({ symbol, name, venue: code }),
      ),
    };
  }
}
