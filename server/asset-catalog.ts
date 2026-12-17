import snapshot from "./catalog-snapshot.json";
import {
  assetCatalog,
  type AssetMarket,
  type CatalogAsset,
  type MarketCatalog,
} from "../shared/asset-catalog";

const nasdaqDirectory = "https://www.nasdaqtrader.com/dynamic/SymDir/";
const validSymbol = /^[A-Z0-9][A-Z0-9.-]{0,19}$/;
const taiwanSecurity = /^(?:[1-9]\d{3}[A-Z]?|00\d{2,4}[A-Z]?)$/;
const refreshInterval = 60 * 60 * 1000;
const retryInterval = 60 * 1000;
const defaultVenue = { US: "US", TW: "TWSE", CRYPTO: "CRYPTO" } as const;

async function fetchCatalogSource(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok)
    throw new Error(`Catalog request failed with HTTP ${response.status}.`);
  return response;
}

async function loadUSDirectory(
  file: string,
  testIndex: number,
  symbolIndex: number,
) {
  const response = await fetchCatalogSource(nasdaqDirectory + file);
  return (await response.text())
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .flatMap((row): CatalogAsset[] => {
      const fields = row.split("|");
      const symbol = fields[symbolIndex]?.trim();
      const name = fields[1]?.trim();
      return fields[testIndex] === "N" &&
        symbol &&
        name &&
        validSymbol.test(symbol)
        ? [{ symbol, name, venue: "US" }]
        : [];
    });
}

async function loadTaiwanDirectory(
  url: string,
  venue: string,
  symbolKey: string,
  nameKey: string,
) {
  const response = await fetchCatalogSource(url);
  const rows = await response.json<Record<string, string>[]>();
  return rows.flatMap((row): CatalogAsset[] => {
    const symbol = row[symbolKey]?.trim();
    const name = row[nameKey]?.trim();
    return symbol && name && taiwanSecurity.test(symbol)
      ? [{ symbol, name, venue }]
      : [];
  });
}

async function loadCryptoDirectory() {
  const response = await fetchCatalogSource(
    "https://data-api.binance.vision/api/v3/exchangeInfo?symbolStatus=TRADING&permissions=SPOT&showPermissionSets=false",
  );
  const { symbols } = await response.json<{
    symbols: {
      baseAsset: string;
      quoteAsset: string;
      status: string;
      isSpotTradingAllowed: boolean;
    }[];
  }>();
  return symbols.flatMap((row): CatalogAsset[] =>
    row.status === "TRADING" &&
    row.isSpotTradingAllowed &&
    row.quoteAsset === assetCatalog.CRYPTO.currency &&
    validSymbol.test(row.baseAsset)
      ? [{ symbol: row.baseAsset, name: row.baseAsset, venue: "CRYPTO" }]
      : [],
  );
}

const sources = {
  US: [
    () => loadUSDirectory("nasdaqlisted.txt", 3, 0),
    () => loadUSDirectory("otherlisted.txt", 6, 3),
  ],
  TW: [
    () =>
      loadTaiwanDirectory(
        "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
        "TWSE",
        "Code",
        "Name",
      ),
    () =>
      loadTaiwanDirectory(
        "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes",
        "TPEx",
        "SecuritiesCompanyCode",
        "CompanyName",
      ),
  ],
  CRYPTO: [loadCryptoDirectory],
} satisfies Record<AssetMarket, (() => Promise<CatalogAsset[]>)[]>;

const cache = new Map<
  AssetMarket,
  { catalog: MarketCatalog; expiresAt: number }
>();

export async function readAssetCatalog(
  market: AssetMarket,
): Promise<MarketCatalog> {
  const cached = cache.get(market);
  if (cached && cached.expiresAt > Date.now()) return cached.catalog;

  const results = await Promise.allSettled(
    sources[market].map((load) => load()),
  );
  const partial = results.some(
    (result) => result.status === "rejected" || !result.value.length,
  );
  if (partial && cached && !cached.catalog.partial) {
    cache.set(market, {
      catalog: cached.catalog,
      expiresAt: Date.now() + retryInterval,
    });
    return cached.catalog;
  }
  const aliases: Record<string, string> = assetCatalog[market].symbols;
  const assets = new Map<string, CatalogAsset>();
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const asset of result.value) {
      if (assets.has(asset.symbol)) continue;
      const alias = aliases[asset.symbol];
      assets.set(asset.symbol, {
        ...asset,
        name: market === "CRYPTO" && alias ? alias : asset.name,
        alias:
          alias && alias !== asset.name && market !== "CRYPTO"
            ? alias
            : undefined,
      });
    }
  }
  if (partial && market !== "US") {
    // Only restore missing feeds so delisted symbols cannot override a live directory.
    const liveVenues = new Set(
      [...assets.values()].map((asset) => asset.venue),
    );
    for (const [symbol, name, venue] of snapshot[market]) {
      if (!liveVenues.has(venue) && !assets.has(symbol)) {
        const alias = aliases[symbol];
        assets.set(symbol, {
          symbol,
          name,
          venue,
          alias: alias !== name ? alias : undefined,
        });
      }
    }
  }
  if (partial) {
    for (const [symbol, name] of Object.entries(aliases)) {
      if (!assets.has(symbol))
        assets.set(symbol, { symbol, name, venue: defaultVenue[market] });
    }
  }
  const catalog = {
    assets: [...assets.values()].sort((left, right) =>
      left.symbol.localeCompare(right.symbol),
    ),
    partial,
  };
  cache.set(market, {
    catalog,
    expiresAt: Date.now() + (partial ? retryInterval : refreshInterval),
  });
  return catalog;
}
