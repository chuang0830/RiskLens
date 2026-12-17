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
    return login.headers.get("set-cookie").split(";")[0];
  }
  const a = await sign("a"),
    b = await sign("b");
  async function call(cookie, id, body, status = 200) {
    const request = new Request(origin + "/api/v1/portfolio", {
      method: body ? "PUT" : "GET",
      headers: { cookie, origin, "X-RiskLens": "1", "X-RiskLens-Account": id },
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
  const state = await call(await sign("a"), "a");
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
  await call(b, "b", { kind: "save", asset, revision: 0 });
  await call(a, "a", { kind: "remove", asset, revision: 4 });
  assert.deepEqual((await read()).holdings, []);
  assert.equal((await call(b, "b")).holdings.length, 1);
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
