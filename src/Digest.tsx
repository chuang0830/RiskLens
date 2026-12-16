import { holdings } from "./demo";
export const zones = [
  "Asia/Taipei",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Tokyo",
  "Asia/Hong_Kong",
  "Europe/London",
  "UTC",
];
export function zoneName(zone: string, en: boolean) {
  const n = zones.indexOf(zone);
  return en || n < 0
    ? zone.replaceAll("_", " ")
    : [
        "台北時間",
        "紐約時間",
        "洛杉磯時間",
        "東京時間",
        "香港時間",
        "倫敦時間",
        "UTC",
      ][n];
}
export function local(iso: string, zone: string) {
  const [date, time] = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(new Date(iso))
    .split(" ");
  return { date, time };
}
export const schedule = (zone: string, summer: boolean) =>
  local(summer ? "2026-07-15T13:00Z" : "2026-12-16T14:00Z", zone).time;
const groups = holdings
  .filter((h) => h.m !== 1)
  .map((h) => {
    const unit = h.m === 3 ? "NT$" : "US$";
    const items: string[][] = [];
    if (h.id === "BTC")
      items.push([
        "Bitcoin retreats after a volatile session",
        "模擬新聞",
        "2026-12-15T18:20Z",
        "比特幣在震盪後回落，短線賣壓增加。",
        "Bitcoin pulled back as selling pressure increased.",
      ]);
    if (h.id === "2330")
      items.push([
        "半導體類股走弱，台積電小幅回落",
        "模擬新聞",
        "2026-12-15T06:30Z",
        "半導體類股回檔，台積電收盤低於前一交易日。",
        "TSMC closed lower as semiconductor stocks declined.",
      ]);
    return {
      id: h.id,
      name: h.name,
      values: [h.q, unit + h.cost, unit + h.price],
      items,
    };
  });
export function Digest({
  zone,
  en,
  hidden,
}: {
  zone: string;
  en: boolean;
  hidden: boolean;
}) {
  const t = (zh: string, eng: string) => (en ? eng : zh);
  function stamp(iso: string) {
    const { date, time } = local(iso, zone);
    return (
      <>
        <time>
          {date} {time}
        </time>
        （{zoneName(zone, en)}）
      </>
    );
  }
  const query = (
    <small>
      {t("查詢時間：", "Checked ")}
      {stamp("2026-12-16T00:28Z")}
    </small>
  );
  return (
    <>
      <article>
        <b>{t("AI 摘要 · 模擬範例", "AI summary · Sample")}</b>
        <div>
          {t(
            "台積電隨半導體類股回落，兆豐金近 24 小時查無重大相關新聞。比特幣震盪後走低。",
            "TSMC closed lower. No major updates for Mega Financial. Bitcoin pulled back after a volatile session.",
          )}
        </div>
        <aside>
          {t(
            "本則為虛構的台股與加密貨幣持倉摘要。",
            "Fictional Taiwan and crypto digest.",
          )}
        </aside>
        {query}
      </article>
      {groups.map((g) => (
        <section key={g.id}>
          <h2>
            {g.id} <span>{g.name}</span>{" "}
            <small>
              {g.id === "BTC" ? t("加密貨幣", "Crypto") : t("台股", "TW")}
            </small>
          </h2>
          {g.items.length ? (
            g.items.map(([title, source, iso, zh, eng]) => (
              <article key={title}>
                <h4>{title}</h4>
                <small>
                  {source} ・ {stamp(iso)}{" "}
                  <b className="sentiment">{t("偏負面", "Negative")}</b>
                </small>
                <div>
                  <b>{t("AI 重點：", "AI notes · ")}</b>
                  {t(zh, eng)}
                </div>
                <small>
                  {t(
                    "原文連結 ↗（範例未附網址）",
                    "Source link unavailable in sample",
                  )}
                </small>
              </article>
            ))
          ) : (
            <aside>
              {t("查無重大相關新聞", "No major news")}
              <br />
              {query}
            </aside>
          )}
          <aside>
            <b>{t("持倉資料", "Position snapshot")}</b>
            <dl>
              {[
                t("數量（股／顆）", "Quantity"),
                t("平均成本", "Average cost"),
                t("現價（整理當下）", "Price at publication"),
                t("停損", "Stop"),
                t("停利", "Target"),
              ].map((label, i) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {i > 2
                      ? t("未設定", "Not set")
                      : hidden
                        ? "••••"
                        : g.values[i]}
                  </dd>
                </div>
              ))}
            </dl>
          </aside>
        </section>
      ))}
    </>
  );
}
