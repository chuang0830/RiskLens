import { cachedDataset, cachedFeed } from "./news-cache.js";
import catalog from "./catalog-snapshot.json";
const venues = new Map(catalog.TW.map(([id, , venue]) => [id, venue]));

const hour = 3600000;
const ticker = (s) => s.toUpperCase().replaceAll(".", "-");
export function hasOfficial(env, m) {
  return (
    m === 3 ||
    (m === 1 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.NEWS_SEC_CONTACT || ""))
  );
}

async function read(url, headers) {
  const response = await fetch(url, {
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error("Public data unavailable");
  return response.json();
}

export function announcements(rows, secondary) {
  if (!Array.isArray(rows)) throw Error("Invalid announcement dataset");
  const index = Object.create(null);
  for (const r of rows) {
    const code = String(r["公司代號"] ?? r.SecuritiesCompanyCode ?? "").trim();
    const date = String(r["發言日期"]);
    const time = String(r["發言時間"]).padStart(6, "0");
    const subject = (r["主旨 "] ?? r["主旨"] ?? "").replace(/\s+/g, " ").trim();
    if (
      !/^\d{4}[A-Z0-9]*$/.test(code) ||
      !/^\d{7}$/.test(date) ||
      !/^\d{6}$/.test(time) ||
      !subject
    )
      continue;
    const published = Date.parse(
      `${Number(date.slice(0, 3)) + 1911}-${date.slice(3, 5)}-${date.slice(5)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4)}+08:00`,
    );
    if (!Number.isFinite(published)) continue;
    (index[code] ??= []).push({
      title: (
        code +
        " " +
        (r["公司名稱"] ?? r.CompanyName ?? "") +
        "｜" +
        subject
      ).slice(0, 300),
      published,
      source: secondary
        ? "證券櫃檯買賣中心｜上櫃公司每日重大訊息"
        : "臺灣證券交易所｜上市公司每日重大訊息",
      url: "https://data.gov.tw/dataset/" + (secondary ? "18418" : "18415"),
    });
  }
  if (rows.length && !Object.keys(index).length)
    throw Error("Unknown announcement fields");
  return index;
}

export function companies({ fields, data }) {
  const id = fields.indexOf("cik"),
    symbol = fields.indexOf("ticker");
  const index = Object.create(null);
  for (const row of data) {
    if (row[symbol] && /^\d{1,10}$/.test(row[id]))
      index[ticker(row[symbol])] = String(row[id]).padStart(10, "0");
  }
  if (!Object.keys(index).length) throw Error("Empty SEC index");
  return index;
}

export function filings(json, symbol, cik) {
  if (
    Number(json.cik) !== Number(cik) ||
    !json.tickers.some((s) => ticker(s) === ticker(symbol))
  )
    throw Error("SEC ticker mismatch");
  const r = json.filings.recent;
  return r.form.flatMap((form, i) => {
    if (!/^(8-K|6-K|10-Q|10-K|20-F|40-F|N-CSR|N-CSRS)(\/A)?$/.test(form))
      return [];
    const accession = r.accessionNumber[i],
      doc = r.primaryDocument[i],
      published = Date.parse(r.acceptanceDateTime[i]);
    if (
      !/^\d{10}-\d{2}-\d{6}$/.test(accession) ||
      !/^\w[\w.-]*$/.test(doc) ||
      !Number.isFinite(published)
    )
      return [];
    const description = r.primaryDocDescription?.[i];
    return [
      {
        title: [
          json.name,
          form,
          r.filingDate[i],
          description !== form && description,
          r.items?.[i] && "Items " + r.items[i],
        ]
          .filter(Boolean)
          .join(" · ")
          .slice(0, 300),
        published,
        source: "SEC EDGAR",
        url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replaceAll("-", "")}/${doc}`,
      },
    ];
  });
}

export function latest(rows, time) {
  const seen = new Set();
  return rows
    .filter((a) => a.published <= time && time - a.published <= 24 * hour)
    .sort((a, b) => b.published - a.published)
    .filter((a) => {
      const key = a.source === "SEC EDGAR" ? a.url : a.title;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3);
}

// Share the SEC request interval across scheduled and manual Worker invocations.
async function sec(env, url) {
  for (let i = 0; i < 10; i++) {
    const now = Date.now();
    const slot = await env.DB.prepare(
      `INSERT INTO news_cache(cache_key,expires_at) VALUES('rate:sec',?)
 ON CONFLICT(cache_key) DO UPDATE SET expires_at=excluded.expires_at WHERE expires_at<=? RETURNING cache_key`,
    )
      .bind(now + 200, now)
      .first();
    if (slot)
      return read(url, { "User-Agent": "RiskLens " + env.NEWS_SEC_CONTACT });
    await new Promise((resolve) => setTimeout(resolve, 210));
  }
  throw Error("SEC busy");
}

export async function officialNews(env, m, symbol, time, shared) {
  if (!hasOfficial(env, m)) throw Error("Missing source");
  if (m === 3) {
    const venue = venues.get(symbol);
    const getVenue = async (secondary) => {
      const name = secondary ? "tpex" : "twse";
      const result = await shared(name, () =>
        cachedDataset(env, name, hour, async () =>
          announcements(
            await read(
              secondary
                ? "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap04_O"
                : "https://openapi.twse.com.tw/v1/opendata/t187ap04_L",
            ),
            secondary,
          ),
        ),
      );
      return result;
    };
    let result = await getVenue(venue === "TPEx");
    if (!venue && !result.limited && !result.data[symbol])
      result = await getVenue(true);
    if (result.limited) return result;
    return {
      limited: false,
      articles: latest(result.data[symbol] ?? [], time),
    };
  }
  const result = await shared("sec", () =>
    cachedDataset(env, "sec", 24 * hour, async () =>
      companies(
        await sec(
          env,
          "https://www.sec.gov/files/company_tickers_exchange.json",
        ),
      ),
    ),
  );
  if (result.limited) return result;
  const cik = result.data[ticker(symbol)];
  if (!cik) return { unsupported: true, limited: false, articles: [] };
  return cachedFeed(env, m, symbol, "sec:" + cik, time, async () =>
    latest(
      filings(
        await sec(env, "https://data.sec.gov/submissions/CIK" + cik + ".json"),
        symbol,
        cik,
      ),
      time,
    ),
  );
}
