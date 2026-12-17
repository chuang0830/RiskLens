import { readFileSync, writeFileSync } from "node:fs";
import { readAssetCatalog } from "../server/asset-catalog.ts";
const file = new URL("../server/catalog-snapshot.json", import.meta.url);
const snapshot = JSON.parse(readFileSync(file, "utf8"));
await Promise.all(
  ["TW", "CRYPTO"].map(async (market) => {
    const { assets, partial } = await readAssetCatalog(market);
    if (
      partial ||
      assets.length <
        Math.max(market === "TW" ? 1500 : 200, snapshot[market].length * 0.8)
    ) {
      console.warn("Keeping previous snapshot for", market);
      return;
    }
    snapshot[market] = assets.map(({ symbol, name, venue }) => [
      symbol,
      name,
      venue,
    ]);
    console.log(
      market,
      assets.length,
      assets.filter((a) => a.venue === "TPEx").length,
      "TPEx",
    );
  }),
);
writeFileSync(file, JSON.stringify(snapshot) + "\n");
