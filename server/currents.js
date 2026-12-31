import { reserve } from "./news-cache.js";
import { articleLanguage } from "../shared/news-language.ts";
import { priority } from "./news-rank.js";

const aliases = {
  "3:2330": ["台積電", "TSMC"],
  "3:0050": ["元大台灣50", "Yuanta Taiwan 50"],
  "3:2834": ["台企銀", "Taiwan Business Bank"],
  "2:BTC": ["比特幣", "Bitcoin"],
  "2:ETH": ["以太坊", "Ethereum"],
  "1:TSLA": ["特斯拉", "Tesla"],
  "1:NVDA": ["輝達", "Nvidia"],
  "1:TSM": ["台積電", "TSMC"],
};
function normalize(s) {
  return s.normalize("NFKC").replaceAll("臺", "台").toLowerCase();
}
export async function currentsStories(
  key,
  m,
  item,
  en,
  time,
  request = fetch,
  selection,
) {
  const id = item.id;
  const names = aliases[m + ":" + id] ?? [];
  const terms = [
    ...new Set([id, ...names, item.name].filter(Boolean).map(normalize)),
  ];
  const matches = (title) =>
    terms.some((term) =>
      /[\u3400-\u9fff]/u.test(term)
        ? title.includes(term)
        : new RegExp(
            "(^|[^a-z0-9])" +
              term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
              "(?![a-z0-9])",
            "i",
          ).test(title),
    );
  const start = time - 86400000;
  for (const language of selection
    ? [selection.language]
    : en
      ? ["en"]
      : ["zh", "en"]) {
    const alias = names[language === "zh" ? 0 : 1] ?? item.name;
    const keywords = [...new Set([alias, id].filter(Boolean))].join(" OR ");
    const params = new URLSearchParams({
      keywords,
      language,
      start_date: new Date(start).toISOString(),
      end_date: new Date(time).toISOString(),
      page_size: "20",
    });
    const res = await request(
      "https://api.currentsapi.services/v1/search?" + params,
      {
        headers: { Authorization: "Bearer " + key },
        // Workers supports manual redirects. Reject 3xx below without forwarding credentials.
        redirect: "manual",
        signal: AbortSignal.timeout(6000),
      },
    );
    if (res.status === 429) return { limited: true };
    if (!res.ok) throw Error("Currents unavailable");
    const data = await res.json();
    if (!Array.isArray(data.news) || data.status === "error")
      throw Error("Invalid news response");
    const seen = new Set(),
      articles = [];
    for (const row of data.news) {
      const published = Date.parse(row.published);
      if (
        !(published >= start && published <= time) ||
        typeof row.title !== "string" ||
        typeof row.description !== "string" ||
        !row.description.trim() ||
        /^(undefined|null|n\/a|\[removed\])(?:\s|$)/i.test(
          row.description.trim(),
        ) ||
        row.title.trim() === row.description.trim()
      )
        continue;
      const ref = row.id || row.url;
      if (selection && !selection.ids.includes(ref)) continue;
      const title = row.title.trim();
      if (
        articleLanguage({ title, language: row.language }) !== language ||
        !matches(normalize(title))
      )
        continue;
      let url;
      try {
        url = new URL(row.url);
      } catch {
        continue;
      }
      const source = url.hostname.replace(/^www\./, "");
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        /(^|\.)(ptt\.cc|dcard\.tw|reddit\.com|facebook\.com|threads\.net)$/.test(
          source,
        ) ||
        /抽好禮|抽.{0,8}好禮|\[(徵|售|討論|廣告)|二手交易|sponsored|press release distribution/i.test(
          title,
        )
      )
        continue;
      const fingerprint = normalize(title)
        .split(/\s+[|｜–—-]\s+/)[0]
        .replace(/[^\p{L}\p{N}]/gu, "");
      if (
        !fingerprint ||
        seen.has(fingerprint) ||
        seen.has(url.origin + url.pathname + url.search)
      )
        continue;
      seen.add(fingerprint);
      seen.add(url.origin + url.pathname + url.search);
      articles.push({
        provider: "currents",
        ref,
        title,
        source,
        url: url.href,
        published,
        language,
        originalLanguage: language,
        excerpt: row.description.trim(),
      });
    }
    if (articles.length)
      return {
        articles: articles
          .sort(
            (a, b) => priority(b) - priority(a) || b.published - a.published,
          )
          .slice(0, 3),
      };
  }
  return { articles: [] };
}

// Only keep the latest manual batch per account in RAM for the current viewing session.
export function localNews(key) {
  const accounts = new Map();
  return {
    key,
    list(user) {
      return accounts.get(user)?.records ?? [];
    },
    save(user, record) {
      let batch = accounts.get(user);
      if (!batch || batch.time !== record.time) {
        if (batch) clearTimeout(batch.timer);
        batch = {
          time: record.time,
          records: [],
          timer: setTimeout(() => accounts.delete(user), 15 * 60 * 1000),
        };
        batch.timer.unref();
        accounts.set(user, batch);
      }
      batch.records.push(record);
    },
  };
}

// Persist only references and the user's existing position snapshot, never publisher text.
export function referenceSnapshot(snapshot) {
  return snapshot.map(({ articles, ...item }) => ({
    ...item,
    articles: [],
    ...(articles.length
      ? {
          currents: {
            language: articles[0].language,
            ids: articles.map((a) => a.ref),
          },
        }
      : {}),
  }));
}

export function queryCurrents(env, key, m, item, en, time, selection) {
  return currentsStories(
    key,
    m,
    item,
    en,
    time,
    async (url, init) => {
      if (!env.localNewsTesting && !(await reserve(env, "feed", Date.now())))
        return new Response(null, { status: 429 });
      return fetch(url, init);
    },
    selection,
  );
}

// Only reachable via the private binding after Pages verifies digest ownership.
export async function readCurrents(request, env) {
  const { snapshot, market, time } = await request.json();
  const key = env.CURRENTS_API_KEY?.trim();
  for (const item of snapshot) {
    const selection = item.currents;
    if (!selection) continue;
    item.originalCount = selection.ids.length;
    delete item.currents;
    if (Date.now() - time > 29 * 86400000) {
      item.expired = true;
      continue;
    }
    if (!key) {
      item.unavailable = true;
      continue;
    }
    try {
      const result = await queryCurrents(
        env,
        key,
        market,
        item,
        false,
        time,
        selection,
      );
      if (result.limited) item.limited = true;
      else if (!result.articles.length) item.expired = true;
      else item.articles = result.articles;
    } catch {
      item.unavailable = true;
    }
  }
  return Response.json(snapshot);
}
