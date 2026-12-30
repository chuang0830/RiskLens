const hour = 3600000;
const day = 24 * hour;
const defaults = { feed: 25, ai: 30 };

function limit(env, kind) {
  // Vite provides this boolean internally. Keep counting local calls for diagnostics.
  if (
    kind === "feed" &&
    env.localNewsTesting === true &&
    env.NEWS_FEED_LIMIT === undefined
  )
    return Infinity;
  const value =
    env[kind === "feed" ? "NEWS_FEED_LIMIT" : "NEWS_AI_LIMIT"] ??
    defaults[kind];
  return /^\d{1,6}$/.test(String(value)) ? Number(value) : 0;
}

// Reserve before the external call. Failed calls can still count at the provider.
export async function reserve(env, kind, now) {
  const cap = limit(env, kind);
  if (!cap) return false;
  const row = await env.DB.prepare(
    `INSERT INTO news_usage(utc_day,kind,calls) VALUES(?,?,1)
 ON CONFLICT(utc_day,kind) DO UPDATE SET calls=calls+1 WHERE (?3 IS NULL OR calls<?3) RETURNING calls`,
  )
    .bind(
      new Date(now).toISOString().slice(0, 10),
      kind,
      Number.isFinite(cap) ? cap : null,
    )
    .first();
  return Boolean(row);
}

async function digest(value) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

// A short lease prevents two simultaneous manual requests from buying the same result.
async function cached(env, kind, keys, ttl, now, load, acquire) {
  const db = env.DB,
    owner = crypto.randomUUID();
  const values = new Map();
  const read = async () => {
    const { results } = await db
      .prepare(
        `SELECT c.cache_key,c.payload,c.owner,coalesce(u.calls,0) AS used
 FROM json_each(?) k LEFT JOIN news_cache c ON c.cache_key=k.value AND c.expires_at>?
 LEFT JOIN news_usage u ON u.utc_day=? AND u.kind=?`,
      )
      .bind(
        JSON.stringify(keys),
        now,
        new Date(now).toISOString().slice(0, 10),
        kind,
      )
      .all();
    for (const r of results)
      if (r.payload) values.set(r.cache_key, JSON.parse(r.payload));
    return results;
  };
  const rows = await read();
  const existing = new Set(rows.map((r) => r.cache_key));
  const missing = keys.filter((k) => !existing.has(k));
  // Avoid writing leases after exhaustion. The atomic reservation below handles races.
  if (missing.length && rows[0].used >= limit(env, kind))
    return { values, limited: true };
  let limited = false;
  if (missing.length) {
    const { results } = await db
      .prepare(
        `INSERT INTO news_cache(cache_key,owner,expires_at)
 SELECT value,?,? FROM json_each(?) WHERE true
 ON CONFLICT(cache_key) DO UPDATE SET owner=excluded.owner,payload=NULL,expires_at=excluded.expires_at
 WHERE expires_at<=? RETURNING cache_key`,
      )
      .bind(owner, now + 60000, JSON.stringify(missing), now)
      .all();
    const owned = results.map((r) => r.cache_key);
    if (owned.length) {
      try {
        if (acquire && !(await acquire())) return { values, limited: false };
        limited = !(await reserve(env, kind, now));
        if (!limited) {
          const loaded = await load(owned);
          const writes = [];
          for (const key of owned) {
            const v = loaded.get(key);
            if (v === undefined) continue;
            values.set(key, v);
            writes.push(
              db
                .prepare(
                  "UPDATE news_cache SET payload=?,owner=NULL,expires_at=? WHERE cache_key=? AND owner=?",
                )
                .bind(JSON.stringify(v), now + ttl, key, owner),
            );
          }
          if (writes.length) await db.batch(writes);
        }
      } finally {
        if (owned.some((k) => !values.has(k)))
          await db
            .prepare(
              "DELETE FROM news_cache WHERE cache_key IN (SELECT value FROM json_each(?)) AND owner=?",
            )
            .bind(JSON.stringify(owned), owner)
            .run();
      }
    }
  }
  if (!limited && values.size < keys.length) {
    for (const delay of [0, 150, 350, 750, 1500, 2500]) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      if (!(await read()).some((row) => row.owner)) break;
    }
  }
  return { values, limited };
}

export async function cachedFeed(
  env,
  market,
  symbol,
  source,
  time,
  load,
  acquire,
) {
  const key = "feed:" + market + ":" + symbol + ":" + (await digest(source));
  const { values, limited } = await cached(
    env,
    "feed",
    [key],
    hour,
    Date.now(),
    async () => {
      const articles = await load();
      return new Map([
        [
          key,
          articles.map(
            ({
              title,
              source,
              url,
              published,
              provider,
              language,
              storyId,
              indexRelated,
            }) => ({
              ...(indexRelated ? { indexRelated: true } : {}),
              ...(provider === "unzoi" ? { provider, language, storyId } : {}),
              title,
              source,
              url,
              published,
            }),
          ),
        ],
      ]);
    },
    acquire,
  );
  if (limited) return { limited: true, articles: [] };
  if (!values.has(key)) throw Error("News refresh in progress");
  return {
    limited: false,
    articles: values
      .get(key)
      .filter((a) => a.published <= time && time - a.published <= day),
  };
}

export async function cachedSummaries(env, articles, en, load) {
  if (!articles.length || !env.AI) return { articles, limited: false };
  const keys = await Promise.all(
    articles.map(
      async (a) =>
        "summary:v1:" +
        (a.translate ? "en-to-zh" : en ? "en" : "zh") +
        ":" +
        (await digest(a.title)),
    ),
  );
  const { values, limited } = await cached(
    env,
    "ai",
    [...new Set(keys)],
    day,
    Date.now(),
    async (owned) => {
      const output = await load(owned.map((k) => articles[keys.indexOf(k)]));
      const results = new Map();
      output.forEach(({ summary, tone, translatedTitle }, i) => {
        if (summary)
          results.set(owned[i], {
            summary,
            tone,
            ...(translatedTitle ? { translatedTitle } : {}),
          });
      });
      return results;
    },
  );
  return {
    limited,
    articles: articles.map((a, i) => ({ ...a, ...values.get(keys[i]) })),
  };
}

export async function cachedDataset(env, name, ttl, load) {
  const key = "dataset:" + name;
  const { values, limited } = await cached(
    env,
    "feed",
    [key],
    ttl,
    Date.now(),
    async () => new Map([[key, await load()]]),
  );
  if (limited) return { limited, articles: [] };
  if (!values.has(key)) throw Error("Dataset unavailable");
  return { limited, data: values.get(key) };
}

// A shared request can fill multiple independent symbol caches.
export async function cachedMedia(env, symbols, time, load, acquire) {
  const keys = symbols.map((s) => "media:v2:" + s);
  const { values, limited } = await cached(
    env,
    "feed",
    keys,
    hour,
    Date.now(),
    async (owned) => {
      const rows = await load(owned.map((k) => symbols[keys.indexOf(k)])).catch(
        () => new Map(),
      );
      return new Map(owned.map((k) => [k, rows.get(symbols[keys.indexOf(k)])]));
    },
    acquire,
  );
  return new Map(
    symbols.map((s, i) => {
      const articles = values.get(keys[i]);
      return [
        s,
        articles
          ? {
              limited: false,
              articles: articles.filter(
                (a) => a.published <= time && time - a.published <= day,
              ),
            }
          : { limited, unavailable: true, articles: [] },
      ];
    }),
  );
}
