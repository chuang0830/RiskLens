import { articleLanguage } from "../shared/news-language";
import { initial, clean } from "./ledger";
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
import { useEffect, useState } from "react";
import { account } from "./auth";
type Article = {
  title: string;
  source: string;
  indexed?: boolean;
  indexRelated?: boolean;
  reader?: boolean;
  provider?: string;
  excerpt?: string;
  language?: string;
  originalLanguage?: string;
  published: number;
  dateOnly?: string;
  url?: string;
  summary?: string;
  tone?: number;
};
type Item = {
  id: string;
  name: string;
  unavailable?: boolean;
  expired?: boolean;
  limited?: boolean;
  originalCount?: number;
  incomplete?: boolean;
  articles: Article[];
  position?: {
    q: string;
    cost: string;
    price: number | string | null;
    stop: string | null;
    target: string | null;
  };
};
const snapshot = initial();
export function Digest({
  digestId,
  market,
  iso,
  zone,
  en,
  hidden,
}: {
  digestId?: string;
  market: number;
  iso: string;
  zone: string;
  en: boolean;
  hidden: boolean;
}) {
  const t = (zh: string, english: string) => (en ? english : zh);
  const news: Record<string, [string, string, number][]> = {
    "2330": [
      [
        t("台積電擴充先進製程產能", "TSMC expands advanced chip capacity"),
        t(
          "新產線將分階段投產，可望增加高階晶片供應。",
          "New production lines could increase supply of advanced chips.",
        ),
        1,
      ],
      [
        t("台積電公布法說會日期", "TSMC sets earnings call date"),
        t(
          "公司將在法說會說明下一季展望。",
          "Management will discuss next quarter’s outlook.",
        ),
        0,
      ],
    ],
    BTC: [
      [
        t("比特幣現貨 ETF 出現淨流出", "Spot Bitcoin ETFs see outflows"),
        t(
          "贖回金額超過申購金額，短期買盤減弱。",
          "Redemptions exceeded inflows, indicating softer demand.",
        ),
        -1,
      ],
    ],
    MSFT: [
      [
        t("微軟雲端業務成長", "Microsoft cloud revenue grows"),
        t(
          "企業客戶增加雲端服務用量，帶動營收。",
          "Increased enterprise usage lifted cloud revenue.",
        ),
        1,
      ],
    ],
    AAPL: [
      [
        t("蘋果即將公布財報", "Apple to report earnings"),
        t(
          "市場關注服務業務營收與新機銷量。",
          "Investors await service revenue and device sales figures.",
        ),
        0,
      ],
    ],
  };
  const [items, setItems] = useState<Item[]>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    if (!digestId || !account) return;
    const controller = new AbortController();
    fetch("/api/v1/push?digest=" + encodeURIComponent(digestId), {
      signal: controller.signal,
      cache: "no-store",
      headers: { "X-RiskLens": "1", "X-RiskLens-Account": account.id },
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const rows = await r.json();
        if (!Array.isArray(rows)) throw Error();
        setItems(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [digestId]);
  if (digestId && !items)
    return (
      <p>
        {failed
          ? t("無法讀取新聞", "Could not load news")
          : t("載入中…", "Loading…")}
      </p>
    );
  const rows: Item[] = digestId
    ? items!
    : snapshot
        .filter((h) => h.m === market)
        .map((h) => ({
          id: h.id,
          name: h.name,
          position: {
            q: h.q,
            cost: h.cost,
            price: h.price,
            stop: h.rules.停損.price,
            target: h.rules.停利.price,
          },
          articles: (news[h.id] ?? []).map(([title, summary, tone]) => ({
            title,
            summary,
            tone,
            source: t("示範新聞", "Sample news"),
            published: Date.parse(iso),
          })),
        }));
  const money = (value: string | number) =>
    (market === 3 ? "NT$" : "US$") +
    Number(clean(String(value))).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 12,
    });
  return (
    <>
      {rows.map((h) => {
        const articles = h.articles.filter(
          (a) =>
            (!en && a.provider === "currents" && a.language === "en") ||
            articleLanguage(a) === (en ? "en" : "zh"),
        );
        const pos = h.position;
        function level(price: string | null) {
          if (!price || !Number(price)) return t("未設定", "Not set");
          if (!pos?.price) return money(price);
          const pct =
            (Number(clean(String(pos.price))) / Number(price) - 1) * 100;
          return (
            <>
              {money(price)} {en ? "(" : "（距現價 "}
              <span style={{ whiteSpace: "nowrap" }}>
                {pct >= 0 ? "+" : ""}
                {pct.toFixed(2)}%
              </span>
              {en ? " from price)" : "）"}
            </>
          );
        }
        return (
          <section key={h.id}>
            <h2>
              {h.id} <span>{h.name === h.id ? "" : h.name}</span>
            </h2>
            {h.incomplete && (
              <aside>
                {t(
                  "部分來源無法取得，以下為可用內容。",
                  "Some sources were unavailable.",
                )}
              </aside>
            )}
            {!articles.length && (
              <aside>
                {h.originalCount !== undefined && (
                  <div>
                    {t(
                      `推播當時共 ${h.originalCount} 篇新聞`,
                      `Original digest · ${h.originalCount} ${h.originalCount === 1 ? "article" : "articles"}`,
                    )}
                  </div>
                )}
                {h.expired
                  ? t(
                      "原新聞已無法取回。",
                      "Original news no longer available.",
                    )
                  : h.limited
                    ? t(
                        "今日新聞查詢額度已用完，額度重置後可再試。",
                        "Daily news limit reached. Try again after the quota resets.",
                      )
                    : h.unavailable && h.originalCount !== undefined
                      ? t(
                          "暫時無法重新取得新聞，請稍後再試。",
                          "Could not reload these articles. Try again later.",
                        )
                      : h.unavailable
                        ? t(
                            "整理當下無法取得新聞。",
                            "News was unavailable when this digest was prepared.",
                          )
                        : h.articles.length
                          ? t(
                              "這則紀錄沒有中文新聞。",
                              "No English articles in this digest.",
                            )
                          : t(
                              "近 24 小時查無相關新聞",
                              "No related news in the past 24 hours",
                            )}
              </aside>
            )}
            {articles.map(
              ({
                title,
                summary,
                tone,
                source,
                published,
                dateOnly,
                url,
                indexed,
                indexRelated,
                reader,
                provider,
                excerpt,
                originalLanguage,
              }) => {
                const { date, time } = local(
                  new Date(published).toISOString(),
                  zone,
                );
                return (
                  <article key={JSON.stringify([url, title, published])}>
                    <h4>
                      {indexRelated && (
                        <small className="index-label">
                          {t("指數相關", "Index related")}
                        </small>
                      )}
                      {title}
                    </h4>
                    <div className="digest-source">
                      {source} ·{" "}
                      {indexed && (
                        <>
                          <a
                            href="https://www.gdeltproject.org/"
                            style={{ color: "inherit" }}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            GDELT Project
                          </a>{" "}
                          {t("收錄於", "indexed")}{" "}
                        </>
                      )}
                      {dateOnly ? (
                        <time>{dateOnly}（台北日期）</time>
                      ) : (
                        <>
                          <time>
                            {date} {time}
                          </time>{" "}
                          ({zoneName(zone, en)})
                        </>
                      )}
                    </div>
                    {(url?.startsWith("https://data.gov.tw/dataset/") ||
                      source === "臺灣證券交易所｜新聞稿") && (
                      <details className="digest-source">
                        <summary>
                          {t("資料來源與授權", "Data source and license")}
                        </summary>
                        {source} ·{" "}
                        {dateOnly?.slice(0, 4) ??
                          local(
                            new Date(published).toISOString(),
                            "Asia/Taipei",
                          ).date.slice(0, 4)}
                        {source === "臺灣證券交易所｜新聞稿" && (
                          <>
                            {" "}
                            ·{" "}
                            <a
                              href="https://data.gov.tw/dataset/11546"
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              證交所新聞
                            </a>
                          </>
                        )}
                        <div>
                          此開放資料依政府資料開放授權條款 (Open Government Data
                          License)
                          進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。
                        </div>
                        <a
                          href="https://data.gov.tw/license/"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {t(
                            "政府資料開放授權條款第 1 版",
                            "Open Government Data License v1.0",
                          )}
                        </a>
                      </details>
                    )}
                    {provider === "currents" ? (
                      <>
                        <div className="news-excerpt">
                          <b>{t("新聞節錄", "Excerpt")}</b> {excerpt}
                        </div>
                        <div className="digest-source">
                          Powered by Currents News API
                        </div>
                      </>
                    ) : reader ? null : summary && tone !== undefined ? (
                      <>
                        <b>{t("AI 摘要", "AI summary")}</b>{" "}
                        <span
                          className={
                            "sentiment " + ["down", "neutral", "up"][tone + 1]
                          }
                        >
                          {
                            (en
                              ? ["Negative", "Neutral", "Positive"]
                              : ["偏負面", "中性", "偏正面"])[tone + 1]
                          }
                        </span>
                        {digestId && (
                          <small className="digest-source">
                            {originalLanguage === "en"
                              ? "英文標題經 AI 翻譯及整理"
                              : t("依新聞標題整理", "Based on headline")}
                          </small>
                        )}
                        <div>{summary}</div>
                      </>
                    ) : (
                      <div>
                        {t("AI 摘要暫時無法使用", "AI summary unavailable")}
                      </div>
                    )}
                    {url?.startsWith("https://") && (
                      <a
                        style={{ color: "inherit" }}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {originalLanguage === "en"
                          ? t("英文原文 ↗", "Read original ↗")
                          : url.startsWith("https://data.gov.tw/dataset/")
                            ? t("公告資料來源 ↗", "Announcement dataset ↗")
                            : t("原文連結 ↗", "Read article ↗")}
                      </a>
                    )}
                  </article>
                );
              },
            )}
            {pos && (
              <aside>
                <b>{t("持倉資料", "Position")}</b>
                <dl>
                  {[
                    t("數量（股／顆）", "Quantity"),
                    t("平均成本", "Average cost"),
                    t("現價（整理當下）", "Price at publication"),
                    t("停損", "Stop-loss"),
                    t("停利", "Take-profit"),
                  ].map((name, i) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>
                        {hidden
                          ? "••••"
                          : [
                              pos.q,
                              money(pos.cost),
                              pos.price ? money(pos.price) : "—",
                              level(pos.stop),
                              level(pos.target),
                            ][i]}
                      </dd>
                    </div>
                  ))}
                </dl>
              </aside>
            )}
          </section>
        );
      })}
    </>
  );
}
