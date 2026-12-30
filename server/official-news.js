import { XMLParser } from "fast-xml-parser";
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
  return url.endsWith("&output=atom") ? response.text() : response.json();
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

// SEC fund series S000002839, ETF class C000092055. Never use the entire Vanguard registrant as VOO.
export function vooFilings(xml, time) {
  if (
    typeof xml !== "string" ||
    xml.length > 1000000 ||
    /<!DOCTYPE|<!ENTITY/i.test(xml) ||
    !xml.trimEnd().endsWith("</feed>")
  )
    throw Error("Invalid SEC feed");
  const { feed } = new XMLParser({
    parseTagValue: false,
    isArray: (key) => key === "entry",
  }).parse(xml);
  if (feed?.["company-info"]?.cik !== "0000036405" || !feed.entry?.length)
    throw Error("Unexpected fund feed");
  const rows = feed.entry.map((entry) => {
    const url = entry.content?.["filing-href"];
    const published = Date.parse(entry.updated);
    if (
      !/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/36405\/\d{18}\/\d{10}-\d{2}-\d{6}-index\.htm$/.test(
        url,
      ) ||
      !Number.isFinite(published) ||
      typeof entry.title !== "string"
    )
      throw Error("Invalid fund filing");
    return {
      title: "Vanguard 500 Index Fund (VOO) · " + entry.title.slice(0, 200),
      source: "SEC EDGAR",
      published,
      url,
    };
  });
  return latest(rows, time);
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
  if (symbol === "VOO")
    return cachedFeed(env, 1, symbol, "sec:S000002839", time, async () =>
      vooFilings(
        await sec(
          env,
          "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=S000002839&count=10&output=atom",
        ),
        time,
      ),
    );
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

// The TWSE release feed supplies a Taipei calendar date, not a publication time.
// Only today's releases are guaranteed to fall inside the last 24 hours.
export function taipeiDay(time) {
  return new Date(time + 8 * hour).toISOString().slice(0, 10);
}
export function parseTwseReleases(csv, day) {
  const [header, ...lines] = csv
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);
  if (header !== "標題,連結,日期" || !lines.length)
    throw Error("Unexpected TWSE releases");
  const roc =
    String(Number(day.slice(0, 4)) - 1911) + day.slice(5).replace("-", "");
  const rows = [];
  let valid = 0;
  for (const line of lines) {
    const match =
      /^"((?:[^"]|"")+)","(https:\/\/www\.twse\.com\.tw\/zh\/about\/news\/news\/content\.html\?[a-f0-9]+)","(\d{7})"$/i.exec(
        line,
      );
    if (!match) continue;
    valid++;
    if (match[3] !== roc) continue;
    rows.push({
      title: match[1].replaceAll('""', '"').trim().slice(0, 300),
      url: match[2],
      source: "臺灣證券交易所｜新聞稿",
      dateOnly: day,
      published: Date.parse(day + "T00:00:00+08:00"),
    });
  }
  if (!valid) throw Error("No valid TWSE releases");
  return rows;
}
export async function twseReleases(env, time, shared) {
  const day = taipeiDay(time);
  return shared("twse-releases:" + day, () =>
    cachedDataset(env, "twse-releases:" + day, hour, async () => {
      const response = await fetch(
        "https://www.twse.com.tw/news/newsList?response=open_data",
        { redirect: "manual", signal: AbortSignal.timeout(8000) },
      );
      if (!response.ok) throw Error("TWSE releases unavailable");
      return parseTwseReleases(await response.text(), day);
    }),
  );
}

// The report date is the date of the published dataset, not a company's filing time.
export function revenueIndex(rows, day) {
  if (!Array.isArray(rows)) throw Error("Invalid revenue dataset");
  const index = Object.create(null);
  const roc =
    String(Number(day.slice(0, 4)) - 1911) + day.slice(5).replace("-", "");
  let valid = false;
  for (const row of rows) {
    const id = String(row?.公司代號 ?? "").trim();
    const month = String(row?.資料年月 ?? "");
    const published = String(row?.出表日期 ?? "");
    if (
      !/^\d{4}[A-Z0-9]*$/.test(id) ||
      !/^\d{3}(0[1-9]|1[0-2])$/.test(month) ||
      !/^\d{7}$/.test(published)
    )
      continue;
    const changes = [];
    for (const [label, key] of [
      ["年增率", "營業收入-去年同月增減(%)"],
      ["月增率", "營業收入-上月比較增減(%)"],
    ]) {
      const raw = String(row[key] ?? "").trim();
      if (!/^[+-]?\d+(\.\d+)?$/.test(raw) || !Number.isFinite(Number(raw)))
        continue;
      changes.push(label + " " + Number(raw).toFixed(2) + "%");
    }
    if (!changes.length) continue;
    valid = true;
    if (published !== roc) continue;
    index[id] =
      id +
      " " +
      (Number(month.slice(0, 3)) + 1911) +
      " 年 " +
      Number(month.slice(3)) +
      " 月營收資料更新｜" +
      changes.join("，");
  }
  if (rows.length && !valid) throw Error("Unexpected revenue fields");
  return index;
}
export async function monthlyRevenue(env, id, time, shared) {
  const venue = venues.get(id);
  if (!venue) return { articles: [] };
  const secondary = venue === "TPEx";
  const day = taipeiDay(time);
  const key = "revenue:" + (secondary ? "tpex" : "twse") + ":" + day;
  const result = await shared(key, () =>
    cachedDataset(env, key, 6 * hour, async () =>
      revenueIndex(
        await read(
          secondary
            ? "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O"
            : "https://openapi.twse.com.tw/v1/opendata/t187ap05_L",
        ),
        day,
      ),
    ),
  );
  if (result.limited) return result;
  const title = result.data[id];
  return {
    articles: title
      ? [
          {
            title,
            dateOnly: day,
            published: Date.parse(day + "T00:00:00+08:00"),
            source: secondary
              ? "證券櫃檯買賣中心｜上櫃公司每月營收"
              : "臺灣證券交易所｜上市公司每月營收",
            url:
              "https://data.gov.tw/dataset/" + (secondary ? "56510" : "18420"),
          },
        ]
      : [],
  };
}
