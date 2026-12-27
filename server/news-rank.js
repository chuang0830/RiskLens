const major =
  /發債|債券|財報|營收|法說|獲利|訂單|產能|設廠|投資計畫|政策|監管|併購|交車|召回|資金流|選擇權|\b(bonds?|earnings|revenue|profits?|guidance|orders?|capacity|factory|plant|fab|deliveries|production|recalls?|merger|acquisition|regulat\w*|tariffs?|tax (?:breaks?|deals?|incentives?)|etfs?|inflows?|outflows?|options? expiry|sec filing|lawsuit|investigation)\b/i;
const medium =
  /法人|目標價|分析師|評級|外資|\b(analysts?|price target|rating|upgrades?|downgrades?|hedge funds?)\b/i;
const price =
  /即時報價|價格快訊|\b(price|snapshot|trades? at|rises?|falls?|drops?|slips?|surges?)\b/i;
const noise =
  /股票買什麼|精選\d+檔|車禍|事故起火|新手教學|入門指南|如何購買|\b(how (to|rare)|beginners?['’]? guide|what is|catches fire|car crash|injured|fatal collision|stocks? more popular than|stocks? to buy instead of|overtaking|outperforming|better than|next (tesla|bitcoin)|price prediction)\b/i;

export function priority({ title, source }) {
  if (source === "SEC EDGAR" || source?.includes("每日重大訊息")) return 4;
  if (noise.test(title) && !/召回|調查|recall|investigation/i.test(title))
    return -1;
  if (major.test(title)) return 3;
  if (medium.test(title)) return 2;
  return price.test(title) ? 0 : 1;
}

// Different publishers may assign separate clusters to local coverage of one project.
export function projectKey(title) {
  const county = title.match(/\b([A-Z][a-z]+) County\b/);
  if (county && /tax (deals?|breaks?)|project|plant|fab\b/i.test(title))
    return county[1] + "-project";
}

// Unzoi uses ISO 639-3. Fall back to headline script for missing metadata.
export function articleLanguage({ language, title }) {
  const code = language?.toLowerCase().split(/[-_]/)[0];
  if (["zh", "zho", "chi", "cmn", "yue"].includes(code)) return "zh";
  if (["en", "eng"].includes(code)) return "en";
  if (code && code !== "und") return "other";
  if (/[\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(title))
    return "other";
  if (/\p{Script=Han}/u.test(title)) return "zh";
  return /[a-zA-Z]/.test(title) ? "en" : "other";
}
