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
        title: "ABC expands",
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
  await publishNews(env, published, providers);
  await publishNews(env, published, providers);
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
  const { parseNews, summarize } = await import("../server/news.js");
  const row =
    "<item><title>New product - Publisher</title><source>Publisher</source><link>https://news.google.com/rss/articles/test</link><pubDate>Wed, 23 Dec 2026 00:00:00 GMT</pubDate></item>";
  const items = parseNews(
    "<rss><channel><title>Example</title>" +
      row +
      row +
      row.replace("news.google.com", "example.org") +
      "</channel></rss>",
    Date.parse("2026-12-23T01:00Z"),
  );
  assert.equal(items.length, 1);
  assert.throws(() => parseNews("<html/>", Date.now()));
  assert.deepEqual(
    await summarize({ run: async () => ({ response: "bad" }) }, items, false),
    items,
  );
  const ai = {
    run: async () => ({ response: '[{"summary":"新品發布","tone":0}]' }),
  };
  assert.equal((await summarize(ai, items, false))[0].summary, "新品發布");
});
