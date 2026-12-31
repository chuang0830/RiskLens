import Decimal from "decimal.js";
import { portfolioValuation } from "../src/portfolio-valuation.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { localDatabase } from "./local-db.js";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { onRequest as auth } from "../functions/api/auth.js";
import { onRequest } from "../functions/api/v1/portfolio.js";

test("Google sessions, D1 owner isolation, version conflicts and v1 ledger replay", async (t) => {
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const env = { GOOGLE_CLIENT_ID: "test", DB: proxy.env.DB };
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, ...args) =>
    String(url).includes("googleapis.com/oauth2/v3/certs")
      ? Response.json({ keys: [jwk] })
      : String(url).includes("finance.yahoo.com/v8/finance/chart/ABC?")
        ? Response.json({
            chart: {
              result: [
                {
                  meta: {
                    symbol: "ABC",
                    currency: "USD",
                    instrumentType: "EQUITY",
                    exchangeTimezoneName: "America/New_York",
                  },
                  timestamp: [Math.floor(Date.now() / 1000) - 172800],
                  indicators: { quote: [{ close: [42] }] },
                },
              ],
            },
          })
        : realFetch(url, ...args),
  );
  const origin = "http://localhost:5186";
  async function sign(id) {
    const body = await new SignJWT({
      email: id + "@example.com",
      email_verified: true,
    })
      .setSubject(id)
      .setIssuer("https://accounts.google.com")
      .setIssuedAt()
      .setExpirationTime("10m")
      .setAudience("test")
      .setProtectedHeader({ alg: "RS256" })
      .sign(privateKey);
    const login = await auth({
      request: new Request(origin + "/api/auth", {
        method: "POST",
        body,
        headers: { origin, "X-RiskLens": "1" },
      }),
      env,
    });
    assert.equal(login.status, 200);
    assert.match(
      login.headers.get("set-cookie"),
      /^risklens_local=[a-f0-9]{64};.*HttpOnly.*Max-Age=2592000/,
    );
    return login.headers.get("set-cookie").split(";")[0];
  }
  const temp = await sign("temp");
  const inspect = (method = "GET") =>
    auth({
      env,
      request: new Request(origin + "/api/auth", {
        method,
        headers: { origin, cookie: temp, "X-RiskLens": "1" },
      }),
    });
  assert.ok(
    (await (await inspect()).json()).expires > Date.now() / 1000 + 29 * 86400,
  );
  await inspect("DELETE");
  assert.equal(await (await inspect()).json(), null);
  const a = await sign("a"),
    b = await sign("b");
  async function call(cookie, id, body, status = 200, revision, suffix = "") {
    const request = new Request(origin + "/api/v1/portfolio" + suffix, {
      method: body ? "PUT" : "GET",
      headers: {
        cookie,
        origin,
        "X-RiskLens": "1",
        "X-RiskLens-Account": id,
        ...(revision !== undefined
          ? { "X-RiskLens-Revision": String(revision) }
          : {}),
      },
      body: JSON.stringify(body),
    });
    const res = await onRequest({ request, env });
    assert.equal(res.status, status);
    return res.json();
  }
  await call("", "a", undefined, 401);
  await call(a, "b", undefined, 409);
  const read = () => call(a, "a");
  assert.equal((await read()).revision, 0);
  const prefs = {
    en: false,
    green: false,
    hidden: false,
    news: true,
    followDevice: false,
    base: "TWD",
    theme: "dark",
    visible: [1, 2],
    zone: "Asia/Taipei",
    crypto: "daily",
    daily: "08:30",
    risk: "5",
    ratio: "3",
  };
  await call(a, "a", { kind: "settings", prefs, completed: true, revision: 0 });
  const asset = {
    m: 1,
    id: "ABC",
    price: "10",
    risk: "5",
    ratio: "3",
    rules: { 停損: { on: true }, 停利: { on: false } },
    entries: [
      { side: "初始", date: "", price: "10", quantity: "2" },
      { side: "買入", date: "2026-01-01", price: "16", quantity: "1" },
      { side: "賣出", date: "2026-01-01", price: "17", quantity: "1" },
    ],
  };
  const save = (revision, status) =>
    call(a, "a", { kind: "save", asset, revision }, status);
  await save(1);
  const { onRequest: history } =
    await import("../functions/api/v1/trade-plans/assets/[assetId]/daily-close.js");
  const getHistory = (cookie, id) =>
    history({
      env,
      params: { assetId: "US:US:ABC" },
      request: new Request(
        origin + "/api/v1/trade-plans/assets/US:US:ABC/daily-close",
        { headers: { cookie, "X-RiskLens-Account": id } },
      ),
    });
  assert.equal((await getHistory("", "a")).status, 401);
  assert.equal((await getHistory(a, "b")).status, 409);
  assert.equal((await (await getHistory(a, "a")).json()).data[0].price, "42");
  assert.equal((await getHistory(b, "b")).status, 404);
  const state = await call(await sign("a"), "a");
  const subscriptions = (cookie, id, body, status = 200) =>
    call(cookie, id, body, status, undefined, "?subscriptions");
  const [row] = await subscriptions(a, "a");
  assert.equal(row.id, asset.id);
  assert.deepEqual(await subscriptions(b, "b"), []);
  await subscriptions(a, "b", undefined, 409);
  await subscriptions(a, "a", { ...row, enabled: 1 }, 400);
  const { publishNews } = await import("../server/news.js");
  const published = Date.parse("2026-12-23T14:00Z");
  let sent = 0;
  const providers = {
    feed: async () => [
      {
        title: "ABC 擴廠",
        source: "Example",
        published,
        url: "https://news.google.com/rss/articles/example",
      },
    ],
    quote: async () => ({ price: 18 }),
    send: async () => {
      sent++;
      return "sent";
    },
  };
  const feeds = t.mock.fn(providers.feed);
  providers.feed = feeds;
  await publishNews(env, published - 300000, providers);
  assert.equal(feeds.mock.callCount(), 0);
  await publishNews(env, published, providers);
  await publishNews(env, published, providers);
  await publishNews(env, published + 300000, providers);
  assert.equal(feeds.mock.callCount(), 1);
  assert.equal(sent, 1);
  assert.ok((await read()).unread);
  const digest = await env.DB.prepare("SELECT id FROM news_digests").first();
  await env.DB.prepare("UPDATE news_digests SET read_at=1").run();
  assert.deepEqual(await subscriptions(a, "a", { ...row, enabled: false }), []);
  assert.deepEqual(state.prefs, prefs);
  assert.ok(state.completed);
  assert.deepEqual(state.holdings[0].entries, asset.entries);
  assert.equal(+state.holdings[0].rules.停損.price, 11.4);
  const position = async () =>
    JSON.parse(
      (await env.DB.prepare("SELECT snapshot_json FROM positions").first())
        .snapshot_json,
    );
  assert.equal(+(await position()).averageCost, 12);
  assert.equal(+(await position()).quantity, 2);
  assert.deepEqual((await call(b, "b")).holdings, []);
  assert.equal((await call(b, "b")).prefs, null);
  asset.entries[1].price = "19";
  await save(1, 409);
  assert.equal(+(await position()).averageCost, 12);
  await save(2);
  assert.equal(+(await position()).averageCost, 13);
  asset.entries[2].quantity = "10";
  await save(3, 400);
  assert.equal((await read()).revision, 3);
  asset.entries.pop();
  await save(3);
  assert.equal(+(await position()).quantity, 3);
  assert.deepEqual(await subscriptions(a, "a"), []);
  assert.deepEqual(await subscriptions(b, "b", { ...row, enabled: true }), [
    row,
  ]);
  asset.rules.停利.on = true;
  await call(b, "b", { kind: "save", asset, revision: 0 });
  await call(a, "a", { kind: "remove", asset, revision: 4 });
  assert.deepEqual((await read()).holdings, []);
  assert.equal((await call(b, "b")).holdings.length, 1);
  const { onRequest: push } = await import("../functions/api/v1/push.js");
  const { monitor } = await import("../server/monitor.js");
  const { createECDH, randomBytes } = await import("node:crypto");
  const keys = createECDH("prime256v1");
  env.VAPID_PUBLIC_KEY = keys.generateKeys("base64url");
  env.VAPID_PRIVATE_KEY = keys.getPrivateKey("base64url");
  env.VAPID_SUBJECT = "mailto:alerts@example.com";
  const sub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/test-only",
    keys: {
      p256dh: keys.generateKeys("base64url"),
      auth: randomBytes(16).toString("base64url"),
    },
  };
  const api = (cookie, id, method = "GET", body, suffix = "") =>
    push({
      env,
      request: new Request(origin + "/api/v1/push" + suffix, {
        method,
        headers: {
          origin,
          cookie,
          "X-RiskLens": "1",
          "X-RiskLens-Account": id,
        },
        body: JSON.stringify(body),
      }),
    });
  assert.equal((await api(a, "b", "PUT", sub)).status, 409);
  assert.equal(
    (
      await api(b, "b", "PUT", {
        ...sub,
        endpoint: "https://example.com/invalid",
      })
    ).status,
    400,
  );
  assert.equal((await api(b, "b", "PUT", sub)).status, 200);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url) === "https://publisher.example/ABC")
      return new Response(
        `<rss><channel><title>Example</title><item><title>ABC 新聞</title><link>https://publisher.example/abc/story</link><pubDate>${new Date(Date.now() - 60000).toUTCString()}</pubDate></item></channel></rss>`,
      );
    if (url !== sub.endpoint) throw Error("Unexpected request");
    calls.push(options);
    return new Response(null, { status: 201 });
  });
  const { default: worker } = await import("../server/monitor.js");
  env.MONITOR = { fetch: (req) => worker.fetch(req, env) };
  const test = async (cookie, id, body = sub) =>
    (await (await api(cookie, id, "POST", body)).json()).status;
  assert.equal(await test(a, "a"), "expired");
  assert.equal(
    await test(b, "b", { ...sub, keys: { ...sub.keys, auth: "a".repeat(22) } }),
    "expired",
  );
  assert.equal(calls.length, 0);
  assert.equal(await test(b, "b"), "sent");
  assert.equal(await test(b, "b"), "limited");
  assert.equal(calls.length, 1);
  assert.match(calls[0].headers.authorization, /^vapid /);
  assert.ok((await (await api(b, "b")).json()).testTime);
  assert.equal((await (await api(a, "a")).json()).testTime, undefined);
  const testTime = (await (await api(b, "b")).json()).testTime;
  const sync = () => call(b, "b", undefined, 200, 1);
  assert.deepEqual(await sync(), { revision: 1, unread: true });
  await api(b, "b", "PATCH", { ids: [], testTime });
  assert.deepEqual(await sync(), { revision: 1, unread: false });
  calls.length = 0;
  const time = new Date();
  time.setUTCHours(15, 0, 0, 0);
  time.setUTCDate(time.getUTCDate() + 1);
  const { shouldCheckMarket } = await import("../server/market-window.ts");
  while (!shouldCheckMarket("US", time.getTime()))
    time.setUTCDate(time.getUTCDate() + 1);
  const tick = time.getTime();
  const run = (price, at = tick) =>
    monitor(env, tick, async () => [{ low: price, high: price, time: at }]);
  await run(1, tick - 301000);
  assert.equal(calls.length, 0);
  await Promise.all([run(1), run(1)]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers["content-encoding"], "aes128gcm");
  assert.match(calls[0].headers.authorization, /^vapid /);
  assert.equal(calls[0].body.byteLength, 4096);
  const after = await sync();
  assert.equal(after.unread, true);
  const event = (await (await api(b, "b")).json()).events[0];
  assert.equal(event.observed, "1");
  await api(a, "a", "PATCH", { ids: [event.id] });
  assert.equal((await call(b, "b")).unread, true);
  assert.equal(after.holdings[0].rules.停損.triggered, true);
  assert.equal(after.revision, 2);
  assert.equal(after.holdings[0].rules.停利.on, true);
  assert.equal((await (await api(b, "b")).json()).events[0].side, "stop");
  assert.deepEqual((await (await api(a, "a")).json()).events, []);
  await run(1000);
  await run(1000);
  assert.equal(calls.length, 2);
  await api(b, "b", "PATCH", { ids: [event.id] });
  const remaining = (await (await api(b, "b")).json()).events.filter(
    (e) => !e.readAt,
  );
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].side, "target");
  await api(b, "b", "PATCH", { ids: [remaining[0].id] });
  const final = await call(b, "b");
  assert.equal(final.unread, false);
  assert.equal(final.holdings[0].rules.停利.triggered, true);
  assert.equal(final.holdings[0].rules.停損.triggered, true);
  await env.DB.prepare("UPDATE news_digests SET read_at=NULL").run();
  const detail = "?digest=" + digest.id;
  assert.equal((await api(b, "b", "GET", undefined, detail)).status, 404);
  assert.equal((await (await api(b, "b")).json()).digests.length, 0);
  const saved = (await (await api(a, "a", "GET", undefined, detail)).json())[0];
  assert.equal(saved.id, "ABC");
  assert.equal(+saved.position.cost, 12);
  assert.equal(+saved.position.q, 2);
  assert.equal(saved.position.price, 18);
  await api(b, "b", "PATCH", { ids: [digest.id] });
  assert.ok((await read()).unread);
  await api(a, "a", "PATCH", { ids: [digest.id] });
  assert.equal((await read()).unread, false);
  await publishNews(env, published + 86400000, providers);
  assert.equal(sent, 1);
  await call(b, "b", {
    kind: "settings",
    prefs,
    completed: true,
    revision: (await call(b, "b")).revision,
  });
  await subscriptions(a, "a", {
    m: 1,
    id: "VOO",
    name: "Vanguard",
    enabled: true,
  });
  await publishNews(env, published + 86400000, providers);
  assert.equal(sent, 3);
  for (const [cookie, subject, symbol] of [
    [a, "a", "VOO"],
    [b, "b", "ABC"],
  ]) {
    const inbox = await (await api(cookie, subject)).json();
    const entries = await (
      await api(
        cookie,
        subject,
        "GET",
        undefined,
        "?digest=" + inbox.digests[0].id,
      )
    ).json();
    assert.deepEqual(
      entries.map((item) => item.id),
      [symbol],
    );
    assert.equal(Boolean(entries[0].position), symbol === "ABC");
  }
  const refresh = (cookie, id) =>
    api(cookie, id, "POST", { user: "a" }, "?news");
  assert.equal((await refresh(b, "a")).status, 409);
  assert.equal((await refresh(b, "b")).status, 404);
  assert.equal(
    (
      await worker.fetch(
        new Request("https://monitor.internal/news", { method: "POST" }),
        env,
      )
    ).status,
    404,
  );
  const { manualNews } = await import("../server/news.js");
  env.localNewsTesting = true;
  env.MONITOR = {
    fetch: (req) => manualNews(req, { ...env, localNewsTesting: false }),
  };
  assert.equal((await (await refresh(b, "b")).json()).status, "unconfigured");
  env.NEWS_RSS_US = "https://publisher.example/{symbol}";
  env.AI = {
    run: async () => ({
      response: { results: [{ tone: 0, summary: "ABC 公告" }] },
    }),
  };
  env.NEWS_REFRESH_MINUTES = "2";
  const before = calls.length;
  const result = await (await refresh(b, "b")).json();
  assert.equal(result.saved, 1);
  assert.equal(result.sent, 1);
  const cooldown = await (await refresh(b, "b")).json();
  assert.equal(cooldown.status, "cooldown");
  assert.ok(result.retryAfterMs > 110000 && result.retryAfterMs <= 120000);
  assert.ok(
    cooldown.retryAfterMs > 0 && cooldown.retryAfterMs <= result.retryAfterMs,
  );
  assert.equal(calls.length, before + 1);
  const manual = (await (await api(b, "b")).json()).digests.find(
    (d) => d.batch,
  );
  assert.equal(manual.preview, "ABC 新聞");
  assert.equal(
    (await api(a, "a", "GET", undefined, "?digest=" + manual.id)).status,
    404,
  );
  // More than 30 digests and 100 price alerts must not hide a six-day-old push.
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("UPDATE news_digests SET read_at=1"),
    env.DB.prepare(
      `WITH RECURSIVE n(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM n WHERE i<31)
    INSERT INTO news_digests(id,user_id,market,session_day,published_at,preview,snapshot,read_at)
    SELECT 'news-'||i,(SELECT id FROM users WHERE identity_subject='google:a'),1,'manual-test-'||i,? - i*17000000,'','[]',CASE WHEN i<31 THEN 1 END FROM n`,
    ).bind(now),
    env.DB.prepare(
      `WITH RECURSIVE n(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM n WHERE i<100)
    INSERT INTO asset_alert_events(id,user_id,asset_id,side,armed_id,observed_at,delivery,level,read_at)
    SELECT 'alert-'||i,(SELECT id FROM users WHERE identity_subject='google:a'),asset_id,'stop','arm-'||i,? - i*5000000,'sent','1',CASE WHEN i<100 THEN 1 END FROM n CROSS JOIN (SELECT asset_id FROM asset_alert_events LIMIT 1)`,
    ).bind(now),
  ]);
  const list = await (await api(a, "a")).json();
  assert.ok(list.digests.some((d) => d.id === "news-31"));
  assert.ok(list.events.some((e) => e.id === "alert-100"));
  assert.equal(
    new Set(list.digests.map((d) => d.id)).size,
    list.digests.length,
  );
  assert.ok((await read()).unread);
  await api(a, "a", "PATCH", { ids: ["news-31"] });
  assert.ok((await read()).unread);
  await api(a, "a", "PATCH", { ids: ["alert-100"] });
  assert.equal((await read()).unread, false);
  await env.DB.prepare("UPDATE news_digests SET snapshot=? WHERE id='news-31'")
    .bind(
      JSON.stringify([
        {
          id: "ABC",
          articles: [],
          position: { q: "2" },
          currents: { ids: ["ref1", "ref2"], language: "zh" },
        },
      ]),
    )
    .run();
  delete env.localNewsTesting;
  const previousMonitor = env.MONITOR;
  env.MONITOR = { fetch: async () => new Response(null, { status: 503 }) };
  const fallback = await (
    await api(a, "a", "GET", undefined, "?digest=news-31")
  ).json();
  assert.deepEqual(fallback, [
    {
      id: "ABC",
      articles: [],
      position: { q: "2" },
      originalCount: 2,
      unavailable: true,
    },
  ]);
  env.MONITOR = previousMonitor;
  const other = await (await api(b, "b")).json();
  assert.ok(!other.digests.some((d) => d.id === "news-31"));
  assert.ok(!other.events.some((e) => e.id === "alert-100"));
  assert.equal((await api(b, "b", "DELETE", sub)).status, 200);
});

test("catalog uses snapshots only for unavailable venues", async (t) => {
  const { readAssetCatalog } = await import("../server/asset-catalog.ts");
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.includes("openapi.twse.com.tw"))
      return Response.json([{ Code: "2330", Name: "即時名稱" }]);
    return new Response(null, { status: 503 });
  });
  const tw = await readAssetCatalog("TW");
  assert.equal(tw.partial, true);
  assert.deepEqual(
    tw.assets
      .filter((a) => a.venue === "TWSE" && a.symbol === "2330")
      .map((a) => a.name),
    ["即時名稱"],
  );
  assert.ok(tw.assets.some((a) => a.symbol === "6488" && a.venue === "TPEx"));
  assert.ok(!tw.assets.some((a) => a.symbol === "0051"));
  const crypto = await readAssetCatalog("CRYPTO");
  assert.equal(crypto.partial, true);
  assert.ok(crypto.assets.some((a) => a.symbol === "LTC"));
  assert.equal(
    crypto.assets.find((a) => a.symbol === "BTC").name,
    "Bitcoin 比特幣",
  );
  assert.ok(crypto.assets.every((a) => a.venue === "CRYPTO"));
});

test("v1 exchange rates preserve USD when USDT is unavailable", async (t) => {
  const { onRequest } =
    await import("../functions/api/v1/trade-plans/exchange-rates.js");
  const fetchMock = t.mock.method(globalThis, "fetch", async (url) =>
    url.includes("frankfurter")
      ? Response.json({
          base: "USD",
          quote: "TWD",
          rate: 31.5,
          date: "2026-12-17",
        })
      : new Response(null, { status: 503 }),
  );
  const request = new Request(
    "http://localhost/api/v1/trade-plans/exchange-rates",
  );
  for (let i = 0; i < 2; i++) {
    const reply = await onRequest({ request });
    assert.deepEqual(await reply.json(), {
      data: { USD: "31.5", USDT: null, date: "2026-12-17" },
    });
  }
  assert.equal(fetchMock.mock.callCount(), 2);
});

test("quotes validate market identity, venue fallback and previous close", async (t) => {
  const { onRequest } =
    await import("../functions/api/v1/trade-plans/quote.js");
  const get = (market, symbol) =>
    onRequest({
      request: new Request(
        "http://localhost/api/v1/trade-plans/quote?" +
          new URLSearchParams({ market, symbol }),
      ),
    });
  const mock = t.mock.method(globalThis, "fetch", async (url) => {
    if (url.includes("mis.twse")) return Response.json({ msgArray: [] });
    const symbol = new URL(url).pathname.split("/").pop();
    const meta = {
      symbol,
      regularMarketPrice: 110,
      chartPreviousClose: 100,
      regularMarketTime: Math.floor(Date.now() / 1000),
      currency: symbol === "6488.TWO" ? "TWD" : "USD",
      instrumentType: symbol === "BTC-USD" ? "CRYPTOCURRENCY" : "EQUITY",
      exchangeTimezoneName: "America/New_York",
    };
    if (symbol === "OLD") meta.regularMarketTime = 1;
    if (symbol === "ZERO") meta.chartPreviousClose = 0;
    return Response.json({ chart: { result: [{ meta }] } });
  });
  assert.equal((await get("US", "../")).status, 400);
  assert.equal(mock.mock.callCount(), 0);
  for (const [market, symbol, name] of [
    ["TW", "6488", "6488.TWO"],
    ["US", "BRK.B", "BRK-B"],
    ["CRYPTO", "BTC", "BTC-USD"],
  ]) {
    const { data } = await (await get(market, symbol)).json();
    assert.equal(data.name, name);
    assert.equal(data.price, 110);
    assert.equal(data.previous, 100);
  }
  for (const symbol of ["BTC-USD", "OLD", "ZERO"])
    assert.equal((await get("US", symbol)).status, 503);
});

test("quote requests use Workers-compatible redirects and reject 3xx", async (t) => {
  const { onRequest } =
    await import("../functions/api/v1/trade-plans/quote.js");
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(null, {
        status: 302,
        headers: { Location: "https://example.invalid/" },
      }),
  );
  const request = new Request(
    "http://localhost/api/v1/trade-plans/quote?market=TW&symbol=2330",
  );
  const response = await onRequest({ request });
  assert.equal(response.status, 503);
  assert.equal(mock.mock.callCount(), 3);
  for (const call of mock.mock.calls)
    assert.equal(call.arguments[1].redirect, "manual");
});

test("uses current holdings and fixed exchange rates with the last observed close on non-trading days", () => {
  const { points, latest } = portfolioValuation([
    {
      id: "stock",
      quantity: new Decimal(2),
      rate: new Decimal("32.5"),
      closes: [
        { date: "2026-12-10", price: "100" },
        { date: "2026-12-14", price: "110" },
      ],
    },
    {
      id: "crypto",
      quantity: new Decimal("0.5"),
      rate: new Decimal("32.4"),
      closes: [
        { date: "2026-12-11", price: "200" },
        { date: "2026-12-12", price: "180" },
      ],
    },
  ]);
  assert.deepEqual(points, [
    { date: "2026-12-11", value: "9740" },
    { date: "2026-12-12", value: "9416" },
    { date: "2026-12-14", value: "10066" },
  ]);
  assert.equal(latest.get("stock")?.toFixed(), "7150");
  assert.equal(latest.get("crypto")?.toFixed(), "2916");
});

test("omits the entire valuation when a holding has no historical prices", () => {
  const result = portfolioValuation([
    {
      id: "unavailable",
      quantity: new Decimal(2),
      rate: new Decimal(1),
      closes: [],
    },
  ]);
  assert.deepEqual(result.points, []);
  assert.equal(result.latest.size, 0);
});

test("market hours use local session time and a continuous crypto schedule", async () => {
  const { shouldCheckMarket } = await import("../server/market-window.ts");
  const check = (m, iso) => shouldCheckMarket(m, Date.parse(iso));
  assert.equal(check("US", "2026-12-14T14:30Z"), true);
  assert.equal(check("US", "2026-12-14T13:30Z"), false);
  assert.equal(check("US", "2026-07-13T13:30Z"), true);
  assert.equal(check("TW", "2026-12-14T01:05Z"), true);
  assert.equal(check("TW", "2026-12-14T05:35Z"), false);
  assert.equal(check("TW", "2026-12-13T01:00Z"), false);
  assert.equal(check("CRYPTO", "2026-12-13T01:15Z"), true);
  assert.equal(check("CRYPTO", "2026-12-13T01:10Z"), false);
});

test("scheduled closures and early closes preserve the final check", async () => {
  const { shouldCheckMarket } = await import("../server/market-window.ts");
  const check = (m, iso) => shouldCheckMarket(m, Date.parse(iso));
  assert.equal(check("TW", "2026-02-11T01:05Z"), true);
  assert.equal(check("TW", "2026-02-12T01:05Z"), false);
  assert.equal(check("TW", "2026-02-23T01:05Z"), true);
  assert.equal(check("TW", "2027-02-10T01:05Z"), false);
  assert.equal(check("US", "2026-07-03T15:00Z"), false);
  assert.equal(check("CRYPTO", "2026-07-03T15:00Z"), true);
  assert.equal(check("US", "2026-11-27T18:00Z"), true);
  assert.equal(check("US", "2026-11-27T18:05Z"), false);
  assert.equal(check("US", "2028-07-03T17:00Z"), true);
  assert.equal(check("US", "2028-07-03T17:05Z"), false);
});

test("shared interval ignores pre-arm extremes separately for each account and side", async (t) => {
  const { ownerId, savePortfolio, loadPortfolio } =
    await import("../server/portfolio.js");
  const { monitor } = await import("../server/monitor.js");
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  const user = await ownerId(db, "early"),
    other = await ownerId(db, "late");
  const asset = {
    m: 2,
    id: "BTC",
    price: "100",
    risk: "",
    ratio: "3",
    rules: {
      停損: { price: "95", on: true },
      停利: { price: "105", on: true },
    },
    entries: [{ side: "初始", date: "", price: "100", quantity: "1" }],
  };
  const save = (id, revision) =>
    savePortfolio(db, id, { kind: "save", asset, revision });
  await save(user, 0);
  await save(other, 0);
  const end = Math.ceil(Date.now() / 900000) * 900000;
  await db
    .prepare("UPDATE asset_alert_settings SET stop_since=?,target_since=?")
    .bind(end - 900000, end - 900000)
    .run();
  await db
    .prepare(
      "UPDATE asset_alert_settings SET stop_since=?,target_since=? WHERE user_id=?",
    )
    .bind(end - 210000, end - 210000, other)
    .run();
  let reads = 0;
  const read = async () => {
    reads++;
    return [
      { time: end - 901000, low: 1, high: 200 },
      { time: end - 840000, low: 94, high: 108 },
      { time: end - 240000, low: 93, high: 109 },
      { time: end - 120000, low: 99, high: 105 },
      { time: end - 60000, low: 100, high: 103 },
    ];
  };
  await monitor({ DB: db }, end, read);
  assert.equal(reads, 1);
  const events = (
    await db
      .prepare("SELECT user_id,side,observed_price FROM asset_alert_events")
      .all()
  ).results;
  assert.equal(events.length, 3);
  assert.equal(events.find((r) => r.user_id === other).observed_price, "105");
  const state = await loadPortfolio(db, other);
  assert.equal(state.holdings[0].rules.停損.on, true);
  assert.equal(state.holdings[0].rules.停利.triggered, true);
  asset.rules.停利.price = "120";
  await save(other, state.revision);
  const row = await db
    .prepare(
      "SELECT stop_since,target_since FROM asset_alert_settings WHERE user_id=?",
    )
    .bind(other)
    .first();
  assert.equal(row.stop_since, end - 210000);
  assert.equal(row.target_since > 0, true);
});

test("Alpaca returns later qualifying trades even after an earlier extreme", async (t) => {
  const { createWindowReader, extreme } =
    await import("../server/market-window.ts");
  const end = Date.parse("2026-12-14T15:00:00Z");
  const calls = t.mock.method(globalThis, "fetch", async (url) =>
    url.includes("/calendar")
      ? Response.json([{ date: "2026-12-14", open: "09:30", close: "16:00" }])
      : Response.json({
          symbol: "ABC",
          trades: [
            { p: 110, t: "2026-12-14T14:56:00Z" },
            { p: 106, t: "2026-12-14T14:59:05Z" },
            { p: 100, t: "2026-12-14T14:59:50Z" },
          ],
        }),
  );
  const read = createWindowReader({
    ALPACA_KEY_ID: "test",
    ALPACA_SECRET_KEY: "test",
  });
  const samples = await read(
    { symbol: "ABC", market: "US", currency: "USD" },
    end,
  );
  assert.equal(extreme(samples, "US", end, end - 300000, "target").price, 110);
  assert.equal(extreme(samples, "US", end, end - 58000, "target").price, 106);
  assert.equal(calls.mock.callCount(), 2);
});

test("TW closing print tolerance does not include the next minute candle", async (t) => {
  const { createWindowReader, extreme } =
    await import("../server/market-window.ts");
  const end = Date.parse("2026-12-17T05:30Z");
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      chart: {
        result: [
          {
            meta: {
              symbol: "2330.TW",
              currency: "TWD",
              instrumentType: "EQUITY",
              exchangeTimezoneName: "Asia/Taipei",
              dataGranularity: "1m",
              regularMarketTime: end / 1000 + 4,
              regularMarketPrice: 102,
              currentTradingPeriod: { regular: { end: end / 1000 } },
            },
            timestamp: [end / 1000 - 60, end / 1000],
            indicators: { quote: [{ low: [98, 1], high: [101, 999] }] },
          },
        ],
      },
    }),
  );
  const samples = await createWindowReader({})(
    { market: "TW", symbol: "2330", currency: "TWD" },
    end,
  );
  assert.equal(extreme(samples, "TW", end, 0, "target").price, 102);
  assert.equal(extreme(samples, "TW", end, 0, "stop").price, 98);
});

test("push includes symbol, observed price and threshold without holdings", async () => {
  const { notificationBody } = await import("../server/push.js");
  assert.equal(
    notificationBody("stop", false, {
      symbol: "VOO",
      currency: "USD",
      level: "500",
      observed: 499.25,
    }),
    "VOO 停損已觸發｜觸發價 US$499.25，設定價 US$500",
  );
  assert.equal(
    notificationBody("target", true, {
      symbol: "0050",
      currency: "TWD",
      level: "85",
      observed: 86,
    }),
    "0050 take-profit triggered at NT$86 · Set price NT$85",
  );
});

test("news sessions use exchange holidays, DST and the selected crypto zone", async () => {
  const { due } = await import("../server/news.js");
  const p = { news: true, crypto: "tw", zone: "Asia/Taipei", daily: "08:28" };
  const at = (m, iso) => due(m, p, Date.parse(iso));
  assert.equal(at(3, "2026-12-23T00:30Z"), "2026-12-23");
  assert.equal(at(2, "2026-12-23T00:30Z"), "2026-12-23");
  assert.equal(at(1, "2026-12-25T14:00Z"), undefined);
  assert.equal(at(3, "2026-12-25T00:30Z"), undefined);
  p.crypto = "us";
  assert.equal(at(2, "2026-07-15T13:00Z"), "2026-07-15");
  assert.equal(at(1, "2026-07-15T14:00Z"), undefined);
  p.crypto = "daily";
  assert.equal(at(2, "2026-12-26T00:30Z"), "2026-12-26");
  assert.equal(at(2, "2026-12-26T00:35Z"), undefined);
  p.news = false;
  assert.equal(at(2, "2026-12-26T00:30Z"), undefined);
});
test("news deduplication, unsafe links and AI fallback", async () => {
  const { parseNews, summarize, relevant, headlines } =
    await import("../server/news.js");
  const row =
    "<item><title>New product - Publisher</title><source>Publisher</source><link>https://news.google.com/rss/articles/test</link><pubDate>Wed, 23 Dec 2026 00:00:00 GMT</pubDate></item>";
  const items = parseNews(
    "<rss><channel><title>Example</title>" +
      row +
      row +
      row
        .replace("https://", "javascript:")
        .replace("New product", "Bad link") +
      "</channel></rss>",
    Date.parse("2026-12-23T01:00Z"),
  );
  assert.equal(items.length, 1);
  assert.equal(relevant("Apple releases update", 1, "AAPL"), true);
  assert.equal(relevant("ABCD rises", 1, "ABC"), false);
  assert.equal(relevant("臺積電股東會", 3, "2330"), true);
  assert.equal(relevant("Bitcoin report", 2, "BTC"), true);
  assert.equal(relevant("00501", 3, "0050"), false);
  await assert.rejects(headlines(1, "ABC", Date.now(), {}));
  assert.throws(() => parseNews("<html/>", Date.now()));
  assert.deepEqual(
    await summarize({ run: async () => ({ response: "bad" }) }, items, false),
    items,
  );
  const ai = {
    run: async () => ({
      response: '{"results":[{"summary":"新品發布","tone":0}]}',
    }),
  };
  assert.equal((await summarize(ai, items, false))[0].summary, "新品發布");
  assert.deepEqual(await summarize(ai, items, true), items);
});

test("configured market RSS filters before ranking and supports Workers AI object output", async (t) => {
  const { headlines, summarize } = await import("../server/news.js");
  const fixture = ["AAPLX", "AAPLX", "AAPLX", "Apple"]
    .map(
      (title, i) =>
        `<item><title>${title} news ${i}</title><link>https://publisher.example/${i}</link><pubDate>Wed, 23 Dec 2026 00:00:00 GMT</pubDate></item>`,
    )
    .join("");
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), "https://publisher.example/us/AAPL");
    assert.equal(init.redirect, "manual");
    return new Response(
      "<rss><channel><title>Publisher</title>" + fixture + "</channel></rss>",
    );
  });
  const items = await headlines(1, "AAPL", Date.parse("2026-12-23T01:00Z"), {
    NEWS_RSS_US: "https://publisher.example/us/{symbol}",
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Apple news 3");
  const result = await summarize(
    {
      run: async () => ({
        response: { results: [{ summary: "Apple news", tone: 0 }] },
      }),
    },
    items,
    true,
  );
  assert.equal(result[0].summary, "Apple news");
});

test("news notification clicks open the exact saved inbox ID", async () => {
  const { readFile } = await import("node:fs/promises");
  const { runInNewContext } = await import("node:vm");
  const { notificationBody } = await import("../server/push.js");
  const listeners = {};
  let shown, path, job;
  const self = {
    addEventListener: (name, handler) => (listeners[name] = handler),
    registration: {
      showNotification: async (title, opts) => {
        shown = opts;
      },
    },
    clients: {
      matchAll: async () => [],
      openWindow: async (url) => {
        path = url;
      },
    },
  };
  runInNewContext(await readFile("public/sw.js", "utf8"), { self });
  const body = notificationBody("news", false, { market: 3 });
  const waitUntil = (p) => {
    job = p;
  };
  listeners.push({
    data: { json: () => ({ body, id: "news-123" }) },
    waitUntil,
  });
  await job;
  assert.equal(shown.body, "台股開盤前個股訊息");
  listeners.notificationclick({
    notification: { ...shown, close() {} },
    waitUntil,
  });
  await job;
  assert.equal(path, "/?inbox=news-123");
});

test("each symbol gets its own latest three unique stories without padding sparse coverage", async () => {
  const { parseNews } = await import("../server/news.js");
  const time = Date.parse("2026-12-23T12:00Z");
  const stories = [
    "ABC one",
    "ABC two",
    "ABC three",
    "ABC four",
    "ABC one",
    "XYZ one",
    "XYZ two",
    "DEF one",
  ];
  const xml =
    "<rss><channel><title>Publisher</title>" +
    stories
      .map(
        (title, i) =>
          `<item><title>${title}</title><link>https://example.org/${i}</link><pubDate>${new Date(time - (10 - i) * 60000).toUTCString()}</pubDate></item>`,
      )
      .join("") +
    "</channel></rss>";
  const selected = (id) =>
    parseNews(xml, time, 1, id).map((a) => a.url.split("/").pop());
  assert.deepEqual(selected("ABC"), ["4", "3", "2"]);
  assert.deepEqual(selected("XYZ"), ["6", "5"]);
  assert.deepEqual(selected("DEF"), ["7"]);
  assert.deepEqual(selected("OTHER"), []);
});

test("D1 shares public news and per-language summaries, and enforces daily budgets", async (t) => {
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const { cachedFeed, cachedSummaries } =
    await import("../server/news-cache.js");
  const env = {
    DB: proxy.env.DB,
    AI: {},
    NEWS_FEED_LIMIT: "2",
    NEWS_AI_LIMIT: "2",
  };
  const time = Date.now();
  const story = {
    title: "Example news",
    url: "https://example.org/a",
    published: time - 1000,
    source: "Example",
  };
  let loads = 0,
    ai = 0;
  const load = async () => {
    loads++;
    await new Promise((r) => setTimeout(r, 30));
    return [{ ...story, position: "private" }];
  };
  const request = (id, m = 1, now = time) =>
    cachedFeed(env, m, id, "fixture", now, load);
  const [first, second] = await Promise.all([request("ABC"), request("ABC")]);
  assert.equal(loads, 1);
  assert.deepEqual(first.articles, [story]);
  assert.deepEqual(second, first);
  assert.deepEqual((await request("ABC", 1, time + 86400000)).articles, []);
  const generate = async (items) => {
    ai++;
    return items.map((a) => ({ ...a, summary: "Summary " + ai, tone: 0 }));
  };
  const chinese = await cachedSummaries(env, first.articles, false, generate);
  assert.equal(chinese.articles[0].summary, "Summary 1");
  const linked = await cachedSummaries(
    env,
    [{ ...story, url: "https://example.org/b" }],
    false,
    generate,
  );
  assert.equal(linked.articles[0].url, "https://example.org/b");
  assert.equal(linked.articles[0].summary, "Summary 1");
  assert.equal(
    (await cachedSummaries(env, [story], true, generate)).articles[0].summary,
    "Summary 2",
  );
  const mixed = await cachedSummaries(
    env,
    [story, { ...story, title: "Other news" }],
    false,
    generate,
  );
  assert.equal(mixed.limited, true);
  assert.equal(mixed.articles[0].summary, "Summary 1");
  assert.equal(mixed.articles[1].summary, undefined);
  assert.equal(ai, 2);
  const race = await Promise.all([request("XYZ"), request("ABC", 2)]);
  assert.equal(race.filter((r) => r.limited).length, 1);
  assert.equal(loads, 2);
  assert.deepEqual(await request("ABC"), first);
  const rows = await env.DB.prepare("SELECT * FROM news_cache").all();
  assert.ok(!JSON.stringify(rows.results).includes("private"));
  assert.ok(rows.results.every((r) => r.owner === null));
  await env.DB.prepare("UPDATE news_cache SET expires_at=0").run();
  assert.equal((await request("ABC")).limited, true);
  await env.DB.prepare("UPDATE news_usage SET utc_day='2000-01-01'").run();
  assert.equal((await request("ABC")).limited, false);
  assert.equal(loads, 3);
  await assert.rejects(
    cachedFeed(env, 1, "FAIL", "fixture", time, async () => {
      throw Error("offline");
    }),
  );
  assert.equal((await request("FAIL")).limited, true);
  delete env.NEWS_FEED_LIMIT;
  await env.DB.prepare(
    "UPDATE news_usage SET calls=25 WHERE kind='feed' AND utc_day=?",
  )
    .bind(new Date().toISOString().slice(0, 10))
    .run();
  assert.equal((await request("TEST26")).limited, true);
  env.localNewsTesting = true;
  assert.equal((await request("TEST26")).limited, false);
  assert.equal((await request("TEST27")).limited, false);
  assert.equal(
    (
      await env.DB.prepare(
        "SELECT max(calls) AS n FROM news_usage WHERE kind='feed'",
      ).first()
    ).n,
    27,
  );
  env.NEWS_AI_LIMIT = "0";
  assert.equal(
    (
      await cachedSummaries(
        env,
        [{ ...story, title: "Local AI check" }],
        true,
        generate,
      )
    ).limited,
    true,
  );
});

test("Public announcements use issuer, Taipei release time, shared venue cache and SEC contact", async (t) => {
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const { officialNews, hasOfficial, latest, announcements, filings } =
    await import("../server/official-news.js");
  const env = { DB: proxy.env.DB };
  assert.equal(hasOfficial(env, 1), false);
  env.NEWS_SEC_CONTACT = "contact@example.org";
  const now = Date.parse("2026-12-23T07:00:00+08:00");
  const row = {
    公司代號: "2330",
    公司名稱: "台積電",
    發言日期: "1151223",
    發言時間: "63512",
    "主旨 ": "公告",
  };
  const otcRow = {
    SecuritiesCompanyCode: "7547",
    CompanyName: "碩網",
    發言日期: "1151222",
    發言時間: "53752",
    主旨: "公告",
  };
  assert.equal(latest(announcements([otcRow], true)["7547"], now).length, 0);
  const recent = {
    form: ["8-K"],
    accessionNumber: ["0000320193-26-000001"],
    primaryDocument: ["aapl.htm"],
    acceptanceDateTime: ["2026-12-22T22:30:00Z"],
    filingDate: ["2026-12-22"],
  };
  const issuer = {
    name: "Apple",
    tickers: ["AAPL"],
    cik: "0000320193",
    filings: { recent },
  };
  assert.throws(() => filings(issuer, "TSLA", issuer.cik));
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls++;
    if (url.includes("twse.com.tw"))
      return Response.json([row, row, { ...row, 公司代號: "2317" }]);
    assert.equal(options.headers["User-Agent"], "RiskLens contact@example.org");
    if (url.includes("company_tickers"))
      return Response.json({
        fields: ["cik", "ticker"],
        data: [[320193, "AAPL"]],
      });
    assert.equal(url, "https://data.sec.gov/submissions/CIK0000320193.json");
    return Response.json(issuer);
  });
  const get = (m, id) => officialNews(env, m, id, now, (_, load) => load());
  const tw = await get(3, "2330");
  assert.equal(tw.articles.length, 1);
  assert.equal(tw.articles[0].published, Date.parse("2026-12-22T22:35:12Z"));
  assert.match((await get(3, "2317")).articles[0].title, /2317/);
  assert.deepEqual((await get(3, "0050")).articles, []);
  assert.equal(calls, 1);
  assert.match(
    (await get(1, "AAPL")).articles[0].url,
    /320193\/000032019326000001\/aapl.htm$/,
  );
  await get(1, "AAPL");
  assert.equal(calls, 3);
  assert.equal(
    (
      await env.DB.prepare(
        "SELECT calls FROM news_usage WHERE kind='feed'",
      ).first()
    ).calls,
    3,
  );
});

test("GDELT batches markets and keeps cached symbols available through cooldown", async (t) => {
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const env = { DB: proxy.env.DB };
  const { mediaBatch } = await import("../server/news.js");
  const now = Date.parse("2026-12-23T07:00:00Z");
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    calls++;
    if (calls > 1) return new Response(null, { status: 429 });
    const query = new URL(url).searchParams.get("query");
    assert.match(query, /Bitcoin/);
    assert.match(query, /TSMC/);
    const articles = [
      "Bitcoin rises",
      "BTC1 unrelated",
      "台積電公告",
      "AAPL earnings",
      "Bitcoin rises",
      "BTC market",
      "Bitcoin report",
      "BTC outlook",
    ].map((title, i) => ({
      title,
      url: "https://example.org/" + i,
      seendate: "20261223T060000Z",
    }));
    return Response.json({
      articles: [
        ...articles,
        { ...articles[0], title: "BTC stale", seendate: "20261221T000000Z" },
        { ...articles[2], url: "javascript:alert(1)", title: "台積電" },
      ],
    });
  });
  const keys = ["2:BTC", "1:AAPL", "3:2330"];
  const result = await mediaBatch(env, keys, now);
  assert.deepEqual(
    result.get("2:BTC").articles.map((a) => a.title),
    ["BTC market", "Bitcoin report", "BTC outlook"],
  );
  assert.equal(result.get("1:AAPL").articles[0].indexed, true);
  assert.equal(result.get("3:2330").articles.length, 1);
  const mixed = await mediaBatch(env, ["2:BTC", "2:ETH"], now);
  assert.equal(mixed.get("2:BTC").articles.length, 3);
  assert.equal(mixed.get("2:ETH").unavailable, true);
  assert.equal(calls, 1);
  await env.DB.prepare(
    "DELETE FROM news_cache WHERE cache_key='rate:gdelt'",
  ).run();
  assert.equal(
    (await mediaBatch(env, ["2:ETH"], now)).get("2:ETH").unavailable,
    true,
  );
  await mediaBatch(env, ["2:SOL"], now);
  assert.equal(calls, 2);
  assert.equal(
    (
      await env.DB.prepare(
        "SELECT calls FROM news_usage WHERE kind='feed'",
      ).first()
    ).calls,
    2,
  );
  assert.ok(
    (
      await env.DB.prepare(
        "SELECT expires_at FROM news_cache WHERE cache_key='rate:gdelt'",
      ).first()
    ).expires_at >
      Date.now() + 800000,
  );
});

test("Bitcoin Optech accepts newsletters only and expires them after 24 hours", async () => {
  const { parseOptech } = await import("../server/optech.js");
  const entry = (path) =>
    `<entry><title type="html">Bitcoin Optech Newsletter</title><link rel="alternate" href="https://bitcoinops.org/en/${path}/2026/12/18/"/><published>2026-12-18T00:00:00Z</published><summary type="html">Bitcoin development</summary></entry>`;
  const feed = `<feed><id>https://bitcoinops.org/</id>${entry("podcast")}${entry("newsletters").repeat(2)}</feed>`;
  const at = Date.parse("2026-12-18T00:00:00Z");
  const articles = parseOptech(feed, at);
  assert.equal(articles.length, 1);
  assert.match(articles[0].url, /newsletters/);
  assert.match(articles[0].title, /Bitcoin development/);
  assert.deepEqual(parseOptech(feed, at - 1), []);
  assert.deepEqual(parseOptech(feed, at + 86400001), []);
  assert.throws(() => parseOptech("<feed></feed>", at));
});

test("Unzoi keyword coverage, attribution and AI summary across cache hits", async (t) => {
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const { unzoiStories } = await import("../server/news.js");
  const { cachedSummaries } = await import("../server/news-cache.js");
  const env = { DB: proxy.env.DB, AI: {} };
  const time = Date.parse("2026-12-24T01:00:00Z");
  const queries = [];
  let partial = false;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const u = new URL(url);
    assert.equal(u.origin + u.pathname, "https://api.unzoi.com/search");
    assert.equal(opts.headers["x-api-key"], "fake-key");
    assert.equal(opts.redirect, "manual");
    assert.equal(u.searchParams.get("from"), "20261223010000");
    assert.equal(u.searchParams.get("limit"), "10");
    assert.deepEqual([...u.searchParams.keys()].sort(), [
      "from",
      "language",
      "limit",
      "q",
    ]);
    assert.ok(!url.includes("fake-key"));
    const term = u.searchParams.get("q");
    queries.push(term);
    const first = {
      source: "example.org",
      published_at: "20261224003000",
      title: term + " outlook",
      url: "https://example.org/a",
    };
    return Response.json({
      partial,
      coverage: "complete",
      results: [
        first,
        { ...first, url: "https://example.org/b" },
        { ...first, title: "Other", url: "https://example.org/c" },
        { ...first, title: term + " late", published_at: "20261224010100" },
        { ...first, title: term + " old", published_at: "20261223005959" },
        { ...first, url: "javascript:alert(1)" },
        ...["d", "e", "f"].map((s) => ({
          ...first,
          title: term + " " + s,
          url: "https://example.org/" + s,
        })),
      ],
    });
  });
  for (const [m, id] of [
    [3, "2330"],
    [1, "TSLA"],
    [2, "BTC"],
  ]) {
    const run = () => unzoiStories("fake-key", m, id, time, env, true);
    await run();
    const { articles } = await run();
    assert.equal(articles.length, 3);
    assert.equal(articles[0].source, "example.org");
    assert.equal(articles[0].provider, "unzoi");
    assert.equal(articles[0].url, "https://example.org/a");
    const enriched = await cachedSummaries(
      env,
      [...articles, { title: "Official" }],
      true,
      async (items) => {
        return items.map((item) => ({
          summary: item.provider === "unzoi" ? "News" : "Filing",
          tone: 0,
        }));
      },
    );
    assert.equal(enriched.articles[3].summary, "Filing");
    assert.ok(
      enriched.articles
        .slice(0, 3)
        .every(
          (a) =>
            a.summary === "News" && a.tone === 0 && a.source === "example.org",
        ),
    );
  }
  assert.deepEqual(queries, ["TSMC", "Tesla", "Bitcoin"]);
  partial = true;
  await assert.rejects(
    unzoiStories("fake-key", 1, "TSLA", time, undefined, true),
    /Incomplete/,
  );
});

test("Rank portfolio news by impact and collapse duplicate coverage", async () => {
  const { selectArticles } = await import("../server/news.js");
  const rank = (...titles) =>
    selectArticles(
      titles.map((title, i) => ({
        title,
        url: "https://example.org/" + i,
        published: 100 - i,
      })),
    ).map((a) => a.title);
  assert.deepEqual(
    rank(
      "Brazos County public hearing on TSMC tax deals",
      "Brazos County forms group for TSMC project",
      "Brazos County weighs tax breaks for TSMC plant",
      "台積電財報出爐",
    ),
    ["Brazos County public hearing on TSMC tax deals", "台積電財報出爐"],
  );
  assert.deepEqual(
    rank(
      "5 stocks more popular than Tesla among hedge funds",
      "Tesla catches fire after crash",
      "Moderna surges, overtaking Tesla's rally",
      "Tesla faces lawsuit over fatal crash",
    ),
    ["Tesla faces lawsuit over fatal crash"],
  );
  assert.deepEqual(
    rank(
      "Bitcoin price snapshot",
      "How rare could owning Bitcoin become?",
      "Bitcoin braces for US$9 billion options expiry",
      "Bitcoin braces for $9 billion options expiry",
      "Bitcoin ETF outflows",
    ),
    [
      "Bitcoin braces for US$9 billion options expiry",
      "Bitcoin ETF outflows",
      "Bitcoin price snapshot",
    ],
  );
  assert.equal(
    selectArticles([
      {
        title: "Tesla factory",
        url: "https://example.org/sponsored-content/tesla",
      },
    ]).length,
    0,
  );
  assert.equal(
    selectArticles(
      ["BTC ETF outflows", "Bitcoin investors leave ETF"].map((title, i) => ({
        title,
        url: "https://example.org/" + i,
        storyId: "same",
      })),
    ).length,
    1,
  );
});

test("Taiwan Chinese query and English supplement consume separate shared credits", async (t) => {
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const { unzoiStories } = await import("../server/news.js");
  const env = { DB: proxy.env.DB, NEWS_FEED_LIMIT: "2" };
  const queries = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const q = new URL(url).searchParams.get("q");
    queries.push(q);
    return Response.json({
      results: [
        {
          title: q + " 財報",
          source: "example.org",
          url: "https://example.org/" + queries.length,
          published_at: "20261224000000",
          story_id: "same-event",
        },
      ],
    });
  });
  for (let i = 0; i < 2; i++) {
    const result = await unzoiStories(
      "fake",
      3,
      "2330",
      Date.parse("2026-12-24T01:00Z"),
      env,
    );
    assert.deepEqual(
      result.articles.map((a) => a.title),
      ["台積電 財報"],
    );
  }
  assert.deepEqual(queries, ["台積電", "TSMC"]);
  assert.equal(
    (
      await env.DB.prepare(
        "SELECT calls FROM news_usage WHERE kind='feed'",
      ).first()
    ).calls,
    2,
  );
});

test("Unzoi ranks per account after shared cache, excluding third languages", async (t) => {
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const { unzoiStories } = await import("../server/news.js");
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    const rows = [
      ["kor", "Tesla 실적"],
      ["eng", "Tesla earnings"],
      ["eng", "Tesla orders"],
      ["eng", "Tesla factory"],
      ["zho", "Tesla 財報"],
      ["cmn", "Tesla 訂單"],
      [null, "Tesla 工廠"],
      [null, "Tesla ニュース"],
    ];
    return Response.json({
      results: rows.map(([language, title], i) => ({
        title,
        language,
        published_at: "20261224000000",
        source: "example.org",
        url: "https://example.org/" + i,
        story_id: String(i === 4 ? 1 : i),
      })),
    });
  });
  const run = async (en) =>
    (
      await unzoiStories(
        "fake",
        1,
        "TSLA",
        Date.parse("2026-12-24T01:00Z"),
        { DB: proxy.env.DB },
        en,
      )
    ).articles.map((a) => a.title);
  assert.deepEqual(await run(true), [
    "Tesla earnings",
    "Tesla orders",
    "Tesla factory",
  ]);
  assert.deepEqual(await run(false), [
    "Tesla 財報",
    "Tesla 訂單",
    "Tesla 工廠",
  ]);
  assert.equal(calls, 2);
});

test("news providers reject redirects without forwarding credentials", async (t) => {
  const { searchUnzoi } = await import("../server/unzoi.js");
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const env = { DB: proxy.env.DB };
  const { officialNews } = await import("../server/official-news.js");
  const { optech } = await import("../server/optech.js");
  const { mediaBatch } = await import("../server/news.js");
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push([new URL(url).hostname, init.redirect]);
    return Response.redirect("https://example.org/other", 302);
  });
  const now = Date.now();
  await assert.rejects(
    searchUnzoi("test", "TSMC", now, () => true),
    /HTTP 302/,
  );
  await assert.rejects(
    officialNews(env, 3, "2330", now, (_, load) => load()),
    /Public data unavailable/,
  );
  await assert.rejects(optech(env, now), /Optech unavailable/);
  assert.equal(
    (await mediaBatch(env, ["2:BTC"], now)).get("2:BTC").unavailable,
    true,
  );
  assert.deepEqual(
    requests,
    [
      "api.unzoi.com",
      "openapi.twse.com.tw",
      "bitcoinops.org",
      "api.gdeltproject.org",
    ].map((host) => [host, "manual"]),
  );
});

test("Taiwan refresh distinguishes no matches, fallback and outages per symbol", async (t) => {
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const DB = proxy.env.DB;
  const { publishNews, unzoiStories } = await import("../server/news.js");
  const env = { DB, NEWS_GDELT: "true" };
  const now = Date.parse("2026-12-24T01:00:00Z");
  await DB.prepare(
    "INSERT INTO users(id,identity_subject,status,role,created_at) VALUES('u','g:u','ACTIVE','USER','2026')",
  ).run();
  await DB.prepare(
    `INSERT INTO user_preferences(user_id,settings,completed) VALUES('u','{"news":true,"en":false}',1)`,
  ).run();
  await DB.prepare(
    "INSERT INTO news_subscriptions VALUES('u',3,'2330','TSMC',1),('u',3,'2317','Foxconn',1)",
  ).run();
  let outageCalls = 0;
  let fallback = 0,
    mode = "normal",
    sent = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const u = new URL(url);
    if (u.hostname === "openapi.twse.com.tw")
      return Response.json(
        mode === "official"
          ? [
              {
                公司代號: "2330",
                發言日期: "1151224",
                發言時間: "083000",
                "主旨 ": "公司公告",
              },
            ]
          : [],
      );
    if (u.hostname === "api.unzoi.com") {
      if (mode === "outage") {
        outageCalls++;
        throw new TypeError("offline");
      }
      if (mode === "normal" || u.searchParams.get("q") === "鴻海")
        return Response.json({ results: [] });
      if (mode === "offline") throw new TypeError("fetch failed");
      return new Response(null, {
        status: mode === "unauthorized" ? 401 : 503,
      });
    }
    assert.equal(u.hostname, "api.gdeltproject.org");
    assert.equal(init.headers, undefined);
    fallback++;
    if (mode === "offline" || mode === "down" || mode === "official")
      return new Response(null, { status: 429 });
    return Response.json({
      articles: [
        {
          title: "TSMC 財報",
          url: "https://example.org/story",
          seendate: "20261224T003000Z",
        },
      ],
    });
  });
  async function run(next, i) {
    mode = next;
    await DB.prepare("DELETE FROM news_cache").run();
    return publishNews(env, now + i * 301000, {
      legacySearch: unzoiStories.bind(null, "fake"),
      manualUser: "u",
      send: async () => {
        sent++;
        return "sent";
      },
    });
  }
  const empty = await run("normal", 0);
  assert.deepEqual(empty.empty, [3]);
  assert.equal(fallback, 0);
  const backup = await run("backup", 1);
  assert.equal(backup.saved, 1);
  assert.deepEqual(
    backup.details.map((d) => [d.id, d.states]),
    [
      ["2317", ["empty"]],
      ["2330", ["backup"]],
    ],
  );
  assert.equal(fallback, 1);
  const down = await run("down", 2);
  assert.deepEqual(down.empty, []);
  assert.deepEqual(
    down.details.map((d) => [d.id, d.states]),
    [
      ["2317", ["empty"]],
      ["2330", ["unavailable"]],
    ],
  );
  assert.equal(down.saved, 0);
  assert.equal(fallback, 2);
  const official = await run("official", 3);
  assert.equal(official.saved, 1);
  assert.deepEqual(official.details[1].states, ["incomplete"]);
  const badKey = await run("unauthorized", 4);
  assert.deepEqual(badKey.failed, [3]);
  assert.equal(fallback, 3);
  const offline = await run("offline", 5);
  assert.equal(offline.networkError, true);
  assert.equal(offline.saved, 0);
  await DB.prepare(
    "INSERT INTO news_subscriptions VALUES('u',3,'2454','MediaTek',1)",
  ).run();
  env.NEWS_FEED_LIMIT = "50";
  const outage = await run("outage", 6);
  assert.equal(outageCalls, 1);
  assert.equal(outage.details.length, 3);
  assert.equal(outage.saved, 1);
  assert.equal(outage.details.find((d) => d.id === "2330").states[0], "backup");
  assert.equal(sent, 3);
  const retry = await run("outage", 7);
  assert.equal(outageCalls, 2);
  assert.equal(retry.saved, 1);
});

test("VOO uses the SEC fund series and distinguishes partial coverage from no news", async (t) => {
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const DB = proxy.env.DB;
  const { publishNews, unzoiStories } = await import("../server/news.js");
  const env = {
    DB,

    AI: {
      run: async () => ({
        response: { results: [{ summary: "ETF inflows", tone: 1 }] },
      }),
    },
    NEWS_SEC_CONTACT: "contact@example.org",
  };
  await DB.prepare(
    "INSERT INTO users(id,identity_subject,status,role,created_at) VALUES('u','g:u','ACTIVE','USER','2026')",
  ).run();
  await DB.prepare(
    `INSERT INTO user_preferences(user_id,settings,completed) VALUES('u','{"news":true,"en":true}',1)`,
  ).run();
  await DB.prepare(
    "INSERT INTO news_subscriptions VALUES('u',1,'VOO','VOO',1)",
  ).run();
  const queries = [];
  let mode;
  t.mock.method(globalThis, "fetch", async (url) => {
    const u = new URL(url);
    if (u.hostname === "www.sec.gov") {
      if (mode === "secError") return new Response(null, { status: 503 });
      if (mode === "tsm")
        return Response.json({
          fields: ["cik", "ticker"],
          data: [[1046179, "TSM"]],
        });
      assert.equal(u.searchParams.get("CIK"), "S000002839");
      return new Response(
        `<feed><company-info><cik>0000036405</cik></company-info><entry><title>497 - Definitive materials</title><content><filing-href>https://www.sec.gov/Archives/edgar/data/36405/000119312526504822/0001193125-26-504822-index.htm</filing-href></content><updated>${mode === "fund" ? "2026-12-24T00:00:00Z" : "2026-12-21T12:34:25-05:00"}</updated></entry></feed>`,
      );
    }
    if (u.hostname === "data.sec.gov") {
      assert.equal(u.pathname, "/submissions/CIK0001046179.json");
      return Response.json({
        cik: "0001046179",
        name: "TSMC",
        tickers: ["TSM"],
        filings: {
          recent: {
            form: ["6-K"],
            accessionNumber: ["0001046179-26-000123"],
            primaryDocument: ["report.htm"],
            acceptanceDateTime: ["2026-12-24T00:00:00Z"],
            filingDate: ["2026-12-24"],
          },
        },
      });
    }
    assert.equal(u.hostname, "api.unzoi.com");
    const query = u.searchParams.get("q");
    queries.push(query);
    if (mode === "tsm") throw Error("offline");
    if (mode === "mediaError" || mode === "fund")
      return new Response(null, { status: 503 });
    return Response.json({
      results:
        mode === "story" && query === "VOO"
          ? [
              {
                title: "VOO ETF inflows",
                url: "https://example.org/story",
                source: "example.org",
                published_at: "20261224003000",
              },
            ]
          : [],
    });
  });
  async function run(state, i) {
    mode = state;
    await DB.prepare("DELETE FROM news_cache").run();
    return publishNews(env, Date.parse("2026-12-24T01:00Z") + 301000 * i, {
      legacySearch: unzoiStories.bind(null, "fake"),
      manualUser: "u",
      send: async () => "skipped",
    });
  }
  const empty = await run("none", 0);
  assert.deepEqual(queries, ["VOO", "Vanguard S&P 500 ETF", "S&P 500"]);
  assert.deepEqual(empty.failed, []);
  assert.deepEqual(empty.details, [
    { market: 1, id: "VOO", states: ["empty"] },
  ]);
  const story = await run("story", 1);
  assert.equal(story.saved, 1);
  assert.equal(story.partial, false);
  for (const [i, state] of ["secError", "mediaError"].entries()) {
    const result = await run(state, i + 2);
    assert.deepEqual(result.failed, [1]);
    assert.deepEqual(result.empty, []);
    if (state === "mediaError")
      assert.deepEqual(result.details[0].states, ["officialEmpty"]);
  }
  assert.equal((await run("fund", 4)).saved, 1);
  await DB.prepare(
    "UPDATE news_subscriptions SET m=3,id='2330',name='台積電' WHERE user_id='u'",
  ).run();
  assert.equal((await run("tsm", 5)).saved, 1);
  const saved = await DB.prepare(
    "SELECT snapshot FROM news_digests WHERE market=3",
  ).first();
  assert.equal(JSON.parse(saved.snapshot)[0].articles[0].source, "SEC EDGAR");
});

test("Chinese digest only translates when no Chinese article exists and local testing skips cooldown", async (t) => {
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const DB = proxy.env.DB;
  const { publishNews, unzoiStories } = await import("../server/news.js");
  const time = Date.parse("2026-12-18T01:00:00Z");
  await DB.prepare(
    "INSERT INTO users(id,identity_subject,status,role,created_at) VALUES('u','g:u','ACTIVE','USER','2026')",
  ).run();
  await DB.prepare(
    `INSERT INTO user_preferences(user_id,settings,completed) VALUES('u','{"news":true,"en":false}',1)`,
  ).run();
  await DB.prepare(
    "INSERT INTO news_subscriptions VALUES('u',2,'BTC','Bitcoin',1)",
  ).run();
  let calls = 0,
    native = true,
    optechCalls = 0;
  const env = {
    DB,
    localNewsTesting: true,

    AI: {
      run: async (_, input) => {
        calls++;
        return {
          response: {
            results: JSON.parse(input.messages[1].content).map(() => ({
              translatedTitle: "比特幣開發週報",
              summary: "本週整理比特幣開發消息。",
              tone: 0,
            })),
          },
        };
      },
    },
  };
  t.mock.method(globalThis, "fetch", async (url) => {
    if (new URL(url).hostname === "api.unzoi.com")
      return Response.json({
        results: (native ? ["比特幣公告", "Bitcoin media report"] : []).map(
          (title, i) => ({
            title,
            source: "example.org",
            url: "https://example.org/" + i,
            published_at: "20261218000000",
            language: i ? "eng" : "zho",
          }),
        ),
      });
    optechCalls++;
    return new Response(
      '<feed><id>https://bitcoinops.org/</id><entry><title type="html">Bitcoin Optech Newsletter</title><link rel="alternate" href="https://bitcoinops.org/en/newsletters/2026/12/18/"/><published>2026-12-18T00:00:00Z</published><summary type="html">Bitcoin development</summary></entry></feed>',
    );
  });
  async function run(i) {
    const result = await publishNews(env, time + i * 1000, {
      legacySearch: unzoiStories.bind(null, "fake"),
      manualUser: "u",
      send: async () => "skipped",
    });
    assert.equal(result.nextRefreshAt, undefined);
    if (i === 3) {
      assert.equal(result.saved, 0);
      assert.equal(result.translationFailed, true);
      return;
    }
    assert.equal(result.saved, 1);
    return JSON.parse(
      (
        await DB.prepare(
          "SELECT snapshot FROM news_digests ORDER BY published_at DESC LIMIT 1",
        ).first()
      ).snapshot,
    )[0].articles;
  }
  assert.deepEqual(
    (await run(0)).map((x) => x.title),
    ["比特幣公告"],
  );
  assert.equal(optechCalls, 0);
  native = false;
  await DB.prepare("DELETE FROM news_cache").run();
  const articles = await run(1);
  assert.deepEqual(
    articles.map((x) => x.title),
    ["比特幣開發週報"],
  );
  assert.equal(articles[0].originalLanguage, "en");
  assert.deepEqual(await run(2), articles);
  assert.equal(calls, 2);
  await DB.prepare(
    "DELETE FROM news_cache WHERE cache_key LIKE 'summary:%'",
  ).run();
  env.AI.run = async () => {
    throw Error("offline");
  };
  await run(3);
  env.NEWS_FEED_LIMIT = "0";
  await DB.prepare("DELETE FROM news_cache").run();
  await DB.prepare(
    "INSERT INTO news_subscriptions VALUES('u',1,'VOO','VOO',1),('u',3,'2330','TSMC',1)",
  ).run();
  for (const en of [false, true]) {
    await DB.prepare("UPDATE user_preferences SET settings=?")
      .bind(JSON.stringify({ news: true, en }))
      .run();
    const limited = await publishNews(env, time + 5000 + Number(en), {
      legacySearch: unzoiStories.bind(null, "fake"),
      manualUser: "u",
    });
    assert.equal(limited.feedLimited, true);
    assert.equal(limited.saved, 0);
    assert.deepEqual(limited.failed, []);
    assert.deepEqual(limited.empty, []);
    assert.deepEqual(limited.details, []);
  }
});

test("TWSE Chinese press releases use Taipei date only and keep official links", async () => {
  const { parseTwseReleases, taipeiDay } =
    await import("../server/official-news.js");
  const day = taipeiDay(Date.parse("2026-12-27T16:00:01Z"));
  assert.equal(day, "2026-12-28");
  const url = "https://www.twse.com.tw/zh/about/news/news/content.html?abcd";
  const rows = parseTwseReleases(
    [
      "標題,連結,日期",
      '"台積電,台股公告","' + url + '","1151228"',
      '"昨天","' + url + '","1151227"',
      '"其他","https://example.org/","1151228"',
    ].join("\r\n"),
    day,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].dateOnly, day);
  assert.equal(rows[0].url, url);
  assert.throws(() => parseTwseReleases("<html></html>", day));
});

test("ETF index coverage is scoped, labelled and ranked behind direct news", async (t) => {
  const { parseMedia, unzoiStories } = await import("../server/news.js");
  const time = Date.parse("2026-12-24T01:00Z");
  const titles = [
    "標普500成分股調整",
    "Nasdaq‑100 outlook",
    "臺灣50指數換股",
    "Nasdaq Composite outlook",
    "S&P 5000",
    "台股加權指數",
    "VOO 與標普500追蹤誤差",
  ];
  const batch = parseMedia(
    {
      articles: titles.map((title, i) => ({
        title,
        url: "https://example.org/" + i,
        seendate: "20261224T003000Z",
      })),
    },
    ["1:VOO", "1:QQQ", "3:0050"],
    time,
  );
  for (const [key, i] of [
    ["1:VOO", 0],
    ["1:QQQ", 1],
    ["3:0050", 2],
  ]) {
    assert.deepEqual(
      batch
        .get(key)
        .filter((a) => a.indexRelated)
        .map((a) => a.title),
      [titles[i]],
    );
    assert.equal(batch.get(key).length, i === 0 ? 2 : 1);
  }
  const queries = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const q = new URL(url).searchParams.get("q");
    queries.push(q);
    const headlines =
      q === "標普500"
        ? ["標普500創新高", "標普500季度展望", "標普500企業財報"]
        : ["VOO 基金公告"];
    return Response.json({
      results: headlines.map((title, i) => ({
        title,
        url: "https://example.org/" + (q === "標普500" ? i : 4),
        source: "example.org",
        published_at: q === "標普500" ? "20261224003000" : "20261224001000",
      })),
    });
  });
  const result = await unzoiStories("fake", 1, "VOO", time);
  assert.ok(queries.includes("標普500"));
  assert.deepEqual(
    result.articles.map((a) => !!a.indexRelated),
    [false, true, true],
  );
});

for (const local of [true, false])
  test(
    "official Taiwan sources ignore legacy credentials and share revenue snapshots in " +
      (local ? "Vite" : "Worker"),
    async (t) => {
      const { default: monitor } = await import("../wrangler.monitor.json");
      assert.equal(monitor.keep_vars, true);
      assert.equal(monitor.vars, undefined);
      const proxy = await localDatabase();
      t.after(() => proxy.dispose());
      const { DB } = proxy.env;
      const { publishNews } = await import("../server/news.js");
      const { revenueIndex } = await import("../server/official-news.js");
      const row = {
        公司代號: "2330",
        出表日期: "1151217",
        資料年月: "11511",
        "營業收入-去年同月增減(%)": "-12.3456",
        "營業收入-上月比較增減(%)": "0",
      };
      assert.equal(revenueIndex([row], "2026-12-18")["2330"], undefined);
      assert.match(
        revenueIndex([row], "2026-12-17")["2330"],
        /2026 年 11 月營收資料更新.*-12.35%.*0.00%/,
      );
      await DB.prepare(
        "INSERT INTO users(id,identity_subject,status,role,created_at) VALUES('u','g:u','ACTIVE','USER','2026')",
      ).run();
      await DB.prepare(
        "INSERT INTO user_preferences(user_id,settings,completed) VALUES('u','{\"news\":true,\"en\":false}',1)",
      ).run();
      await DB.prepare(
        "INSERT INTO news_subscriptions VALUES('u',3,'2330','TSMC',1),('u',3,'2317','Foxconn',1)",
      ).run();
      const urls = [];
      t.mock.method(globalThis, "fetch", async (url) => {
        urls.push(url);
        if (url.endsWith("t187ap05_L")) return Response.json([row]);
        if (url.endsWith("t187ap04_L")) return Response.json([]);
        if (url.includes("newsList"))
          return new Response(
            '標題,連結,日期\n"測試","https://www.twse.com.tw/zh/about/news/news/content.html?abcd","1151216"',
          );
        throw Error("Unexpected provider");
      });
      const env = {
        DB,
        NEWS_OFFICIAL_ONLY: "true",

        NEWS_GDELT: "true",
        NEWS_RSS_TW: "https://example.org/{symbol}",
        localNewsTesting: local,
      };
      const result = await publishNews(env, Date.parse("2026-12-17T04:00Z"), {
        manualUser: "u",
        send: async () => "sent",
      });
      assert.equal(result.saved, 1);
      assert.equal(result.sent, 1);
      assert.equal(urls.length, 3);
      assert.ok(
        urls.every((u) => new URL(u).hostname.endsWith(".twse.com.tw")),
      );
      const rows = JSON.parse(
        (await DB.prepare("SELECT snapshot FROM news_digests").first())
          .snapshot,
      );
      assert.equal(
        rows.find((r) => r.id === "2330").articles[0].dateOnly,
        "2026-12-17",
      );
      assert.equal(rows.find((r) => r.id === "2317").articles.length, 0);
    },
  );

test("local Currents filters previews, deduplicates and falls back only on empty Chinese results", async () => {
  const { currentsStories } = await import("../server/currents.js");
  const now = Date.now(),
    languages = [];
  const article = {
    title: "台積電公布財報",
    language: "zh",
    description: "本季營收成長",
    published: new Date(now).toISOString(),
    url: "https://example.org/story",
  };
  const search = (rows, en = false) =>
    currentsStories(
      "fake",
      3,
      { id: "2330", name: "台積電" },
      en,
      now,
      async (url, init) => {
        assert.equal(init.redirect, "manual");
        const lang = new URL(url).searchParams.get("language");
        languages.push(lang);
        return Response.json({
          news:
            lang === "zh"
              ? rows
              : [
                  {
                    ...article,
                    title: "TSMC reports earnings",
                    description: "Quarterly results",
                    language: "en",
                  },
                ],
        });
      },
    );
  const invalid = [
    { ...article, url: "https://www.ptt.cc/a" },
    { ...article, description: "undefined | site" },
    { ...article, url: "javascript:void(0)" },
    { ...article, published: new Date(now - 86400001).toISOString() },
    { ...article, title: "另一家公司" },
  ];
  const { articles } = await search([
    ...invalid,
    article,
    {
      ...article,
      title: article.title + " - 媒體",
      url: "https://example.net/story",
    },
  ]);
  assert.equal(articles.length, 1);
  assert.equal(articles[0].excerpt, article.description);
  assert.equal((await search(invalid)).articles[0].language, "en");
  assert.equal((await search([article], true)).articles[0].language, "en");
  assert.deepEqual(languages, ["zh", "zh", "en", "en"]);
  await assert.rejects(
    currentsStories("fake", 3, { id: "2330" }, false, now, async () =>
      Response.redirect("https://example.org/other", 302),
    ),
    /Currents unavailable/,
  );
  await assert.rejects(
    currentsStories(
      "fake",
      3,
      { id: "2330" },
      false,
      now,
      async () => new Response(null, { status: 503 }),
    ),
  );
  assert.equal(
    (
      await currentsStories(
        "fake",
        3,
        { id: "2330" },
        false,
        now,
        async () => new Response(null, { status: 429 }),
      )
    ).limited,
    true,
  );
});

test("production Currents shares scheduled queries and only keeps references for later reading", async (t) => {
  const proxy = await localDatabase();
  t.after(() => proxy.dispose());
  const DB = proxy.env.DB;
  const { publishNews } = await import("../server/news.js");
  const { readCurrents } = await import("../server/currents.js");
  const { notificationBody } = await import("../server/push.js");
  const env = {
    DB,
    CURRENTS_API_KEY: "fake",
    NEWS_OFFICIAL_ONLY: "true",
    NEWS_FEED_LIMIT: "4",
  };
  const now = Date.now();
  const daily = new Date(now).toISOString().slice(11, 16);
  for (const id of ["a", "b"]) {
    await DB.prepare(
      "INSERT INTO users(id,identity_subject,status,role,created_at) VALUES(?,?,'ACTIVE','USER','2026')",
    )
      .bind(id, "google:" + id)
      .run();
    await DB.prepare(
      "INSERT INTO user_preferences(user_id,settings,completed) VALUES(?,?,1)",
    )
      .bind(
        id,
        JSON.stringify({
          news: true,
          en: false,
          crypto: "daily",
          zone: "UTC",
          daily,
        }),
      )
      .run();
    await DB.prepare(
      "INSERT INTO news_subscriptions VALUES(?,2,'BTC','Bitcoin',1)",
    )
      .bind(id)
      .run();
  }
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(new URL(url).hostname, "api.currentsapi.services");
    assert.equal(init.headers.Authorization, "Bearer fake");
    calls++;
    return Response.json({
      news: [
        {
          id: "abc",
          title: "比特幣重要消息",
          description: "節錄內容",
          published: new Date(now - 60000).toISOString(),
          language: "zh",
          url: "https://example.org/article",
        },
      ],
    });
  });
  const bodies = [];
  const send = async (_env, _user, _id, side, en, details) => {
    bodies.push(notificationBody(side, en, details));
    return "sent";
  };
  const scheduled = await publishNews(env, now, { send });
  assert.equal(scheduled.sent, 2);
  assert.equal(calls, 1);
  assert.match(bodies[0], /BTC 共有 1/);
  assert.doesNotMatch(bodies[0], /重要消息|節錄內容/);
  const row = await DB.prepare(
    "SELECT snapshot,preview FROM news_digests WHERE user_id='a'",
  ).first();
  assert.doesNotMatch(JSON.stringify(row), /重要消息|節錄內容|example.org/);
  const read = async () =>
    (
      await readCurrents(
        new Request("https://monitor.internal/currents", {
          method: "POST",
          body: JSON.stringify({
            snapshot: JSON.parse(row.snapshot),
            market: 2,
            time: now,
          }),
        }),
        env,
      )
    ).json();
  assert.equal((await read())[0].articles[0].excerpt, "節錄內容");
  assert.equal(
    (await publishNews(env, now, { manualUser: "a", send })).sent,
    1,
  );
  assert.equal((await read())[0].articles.length, 1);
  const [limited] = await read();
  assert.equal(limited.limited, true);
  assert.equal(limited.originalCount, 1);
  assert.equal(limited.currents, undefined);
  assert.equal(calls, 4);
});

test("Cloudflare controls news refresh minutes without changing the default", async () => {
  const { newsRefreshInterval } = await import("../server/news.js");
  for (const value of [undefined, "", "0", "-1", "ten", "1.5", "1441"])
    assert.equal(newsRefreshInterval({ NEWS_REFRESH_MINUTES: value }), 300000);
  assert.equal(newsRefreshInterval({ NEWS_REFRESH_MINUTES: " 10 " }), 600000);
  assert.equal(newsRefreshInterval({ NEWS_REFRESH_MINUTES: "1" }), 60000);
});

test("push clicks focus a live client and navigate only on missing acknowledgement", async () => {
  const { readFile } = await import("node:fs/promises");
  const { runInNewContext } = await import("node:vm");
  const listeners = {},
    actions = [];
  let ack = true;
  const client = {
    url: "https://example.org/?welcome",
    async focus() {
      actions.push("focus");
    },
    postMessage(data, [port]) {
      actions.push(data.id);
      if (ack) port.postMessage(data.id);
      port.close();
    },
    async navigate(path) {
      actions.push(path);
      return client;
    },
  };
  const self = {
    location: { origin: "https://example.org" },
    addEventListener: (name, fn) => (listeners[name] = fn),
    clients: {
      matchAll: async () => [client],
      openWindow: async () => actions.push("new"),
    },
  };
  runInNewContext(await readFile("public/sw.js", "utf8"), {
    self,
    URL,
    MessageChannel,
    setTimeout,
    clearTimeout,
  });
  let job;
  function click(tag, data) {
    listeners.notificationclick({
      notification: { tag, data, close() {} },
      waitUntil(p) {
        job = p;
      },
    });
    return job;
  }
  await click("news2");
  assert.deepEqual(actions, ["focus", "news2"]);
  ack = false;
  await click("price+alert");
  assert.deepEqual(actions.slice(2), [
    "focus",
    "price+alert",
    "/?inbox=price%2Balert",
  ]);
  client.focus = async () => {
    throw Error("closed");
  };
  ack = true;
  await click("", { id: "crypto" });
  assert.equal(actions.at(-1), "crypto");
  client.focus = () => new Promise(() => {});
  client.id = "pwa";
  const deliver = client.postMessage;
  let firstToken;
  client.postMessage = (data, ports) => {
    if (firstToken) {
      assert.equal(data.token, firstToken);
      return deliver(data, ports);
    }
    firstToken = data.token;
    ports[0].close();
    queueMicrotask(() =>
      listeners.message({
        source: client,
        data: { type: "risklens-inbox-ready" },
      }),
    );
  };
  await click("resume");
  assert.equal(actions.at(-1), "resume");
  client.postMessage = () => {
    throw Error("discarded");
  };
  client.navigate = async () => null;
  await click("news3");
  assert.equal(actions.at(-1), "new");
});

test("local phone pairing expires, limits guesses and redeems once", async (t) => {
  const { devPair } = await import("../scripts/dev-pair.js");
  const { createHash } = await import("node:crypto");
  const db = await localDatabase();
  t.after(() => db.dispose());
  const env = db.env;
  let now = Date.now();
  const pair = devPair(() => now);
  const token = "a".repeat(64);
  await env.DB.prepare(
    "INSERT INTO login_sessions(token_hash,subject,email,expires) VALUES(?,?,?,?)",
  )
    .bind(
      createHash("sha256").update(token).digest("base64"),
      "test",
      "test@example.com",
      Math.floor(now / 1000) + 7200,
    )
    .run();
  const phone = "http://192.168.1.101:5186";
  const call = (body, origin = body ? phone : "http://localhost:5186") =>
    pair({
      env,
      request: new Request(origin + "/api/dev-pair", {
        method: "POST",
        headers: {
          origin,
          "X-RiskLens": "1",
          ...(body
            ? { "content-length": "8" }
            : { cookie: "risklens_local=" + token }),
        },
        body,
      }),
    });
  const issue = async () => (await (await call()).json()).code;
  const old = await issue();
  now += 121000;
  assert.equal((await call(old)).status, 403);
  const locked = await issue();
  for (let i = 0; i < 5; i++) await call("00000000");
  assert.equal((await call(locked)).status, 403);
  const code = await issue();
  const [ok, replay] = await Promise.all([call(code), call(code)]);
  assert.equal(replay.status, 403);
  const cookie = ok.headers.get("set-cookie").split(";")[0];
  const user = await auth({
    env,
    request: new Request(phone + "/api/auth", { headers: { cookie } }),
  });
  assert.equal((await user.json()).id, "test");
});
