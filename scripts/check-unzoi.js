import process from "node:process";
import { loadEnv } from "vite";
import { unzoiStories } from "../server/news.js";
const { NEWS_UNZOI_KEY: key } = loadEnv(
  "development",
  process.cwd(),
  "NEWS_UNZOI_KEY",
);
if (!key) {
  console.error("請在 .env.local 設定 NEWS_UNZOI_KEY。未送出查詢。");
  process.exitCode = 1;
} else {
  const now = Date.now();
  for (const [market, symbol] of [
    [3, "2330"],
    [1, "TSLA"],
    [2, "BTC"],
  ]) {
    try {
      const { articles: rows, partial } = await unzoiStories(
        key,
        market,
        symbol,
        now,
      );
      console.log(
        symbol,
        partial ? "部分來源失敗" : "",
        rows.length,
        rows.map((r) => r.source).join(", "),
      );
    } catch (error) {
      console.error(
        symbol,
        /^Unzoi HTTP \d{3}$/.test(error.message)
          ? error.message
          : "查詢失敗或結果不完整",
      );
      process.exitCode = 1;
      if (/401|403|429/.test(error.message)) break;
    }
  }
}
