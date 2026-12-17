export const assetCatalog = {
  US: {
    currency: "USD",
    symbols: {
      AAPL: "Apple",
      AMD: "Advanced Micro Devices",
      AMZN: "Amazon",
      AVGO: "Broadcom",
      "BRK.B": "Berkshire Hathaway",
      COST: "Costco",
      GOOGL: "Alphabet (Google)",
      META: "Meta Platforms",
      MSFT: "Microsoft",
      NVDA: "NVIDIA",
      PLTR: "Palantir",
      QQQ: "Invesco QQQ",
      SPY: "SPDR S&P 500 ETF",
      TSLA: "Tesla",
      TSM: "台積電 ADR",
      VOO: "Vanguard S&P 500 ETF",
      VTI: "Vanguard Total Stock Market ETF",
    },
  },
  CRYPTO: {
    currency: "USDT",
    symbols: {
      ADA: "Cardano",
      AVAX: "Avalanche",
      BNB: "BNB",
      BTC: "Bitcoin 比特幣",
      DOGE: "Dogecoin 狗狗幣",
      ETH: "Ethereum 以太幣",
      LINK: "Chainlink",
      SOL: "Solana",
      XRP: "XRP",
    },
  },
  TW: {
    currency: "TWD",
    symbols: {
      "0050": "元大台灣50",
      "0056": "元大高股息",
      "006208": "富邦台50",
      "00878": "國泰永續高股息",
      "00919": "群益台灣精選高息",
      "1101": "台泥",
      "1216": "統一",
      "1301": "台塑",
      "2002": "中鋼",
      "2303": "聯電",
      "2308": "台達電",
      "2317": "鴻海",
      "2330": "台積電",
      "2382": "廣達",
      "2454": "聯發科",
      "2603": "長榮",
      "2881": "富邦金",
      "2882": "國泰金",
      "2886": "兆豐金",
      "2891": "中信金",
    },
  },
} satisfies Record<
  string,
  { currency: string; symbols: Record<string, string> }
>;

export type AssetMarket = keyof typeof assetCatalog;

export interface CatalogAsset {
  symbol: string;
  name: string;
  venue: string;
  alias?: string;
}

export interface MarketCatalog {
  assets: CatalogAsset[];
  partial: boolean;
}
