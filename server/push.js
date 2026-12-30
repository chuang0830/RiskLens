import { buildPushPayload } from "@block65/webcrypto-web-push";
export function validEndpoint(endpoint) {
  try {
    const u = new URL(endpoint);
    return (
      typeof endpoint === "string" &&
      endpoint.length < 2048 &&
      u.protocol === "https:" &&
      !u.port &&
      !u.password &&
      !u.username &&
      !u.hash &&
      u.pathname.length > 1 &&
      ([
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
        "web.push.apple.com",
      ].includes(u.hostname) ||
        u.hostname.endsWith(".push.apple.com") ||
        u.hostname.endsWith(".notify.windows.com"))
    );
  } catch {
    return false;
  }
}
export function notificationBody(side, en, details) {
  if (side === "news" && details.newsText)
    return (
      notificationBody(side, en, { ...details, newsText: undefined }) +
      "\n" +
      details.newsText
    );
  if (side === "news" && details.manual)
    return (
      en
        ? ["", "US stock news", "Crypto news", "Taiwan stock news"]
        : ["", "美股訂閱新聞", "加密貨幣訂閱新聞", "台股訂閱新聞"]
    )[details.market];
  if (side === "news")
    return (
      en
        ? [
            "",
            "US premarket news",
            "Daily crypto news",
            "Taiwan premarket news",
          ]
        : ["", "美股開盤前個股訊息", "加密貨幣每日訊息", "台股開盤前個股訊息"]
    )[details.market];
  if (side === "test")
    return en
      ? "Test notification from RiskLens"
      : "這是 RiskLens 的測試通知。";
  const { symbol, currency, level, observed } = details;
  const money = (value) =>
    (currency === "TWD" ? "NT$" : currency === "USD" ? "US$" : currency + " ") +
    value;
  const stop = side === "stop";
  return en
    ? symbol +
        " " +
        (stop ? "stop-loss" : "take-profit") +
        " triggered at " +
        money(observed) +
        " · Set price " +
        money(level)
    : symbol +
        " " +
        (stop ? "停損" : "停利") +
        "已觸發｜觸發價 " +
        money(observed) +
        "，設定價 " +
        money(level);
}
export async function deliver(env, user, id, side, en, details) {
  const { results } = await env.DB.prepare(
    "SELECT endpoint,p256dh,auth FROM push_subscriptions WHERE user_id=?",
  )
    .bind(user)
    .all();
  return send(env, user, id, side, en, results, details);
}
async function send(env, user, id, side, en, results, details) {
  let status = "rejected";
  for (const { endpoint, p256dh, auth } of results) {
    if (!validEndpoint(endpoint)) continue;
    try {
      const body = notificationBody(side, en, details);
      const payload = await buildPushPayload(
        { data: JSON.stringify({ body, id }), options: { ttl: 900 } },
        { endpoint, keys: { p256dh, auth }, expirationTime: null },
        {
          subject: env.VAPID_SUBJECT,
          publicKey: env.VAPID_PUBLIC_KEY,
          privateKey: env.VAPID_PRIVATE_KEY,
        },
      );
      const reply = await fetch(endpoint, {
        ...payload,
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      });
      if (reply.ok) status = "sent";
      else if ([404, 410].includes(reply.status)) {
        if (side === "test") status = "expired";
        await env.DB.prepare(
          "DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=? AND auth=?",
        )
          .bind(user, endpoint, auth)
          .run();
      }
    } catch {
      if (status !== "sent") status = "unconfirmed";
    }
  }
  return status;
}

// Internal service binding only. Never accept arbitrary notification text.
export async function testPush(request, env) {
  if (
    request.method !== "POST" ||
    request.url !== "https://monitor.internal/test"
  )
    return new Response(null, { status: 404 });
  const { user, endpoint, auth, en } = await request.json();
  const sub = await env.DB.prepare(
    "SELECT endpoint,p256dh,auth FROM push_subscriptions WHERE user_id=? AND endpoint=? AND auth=?",
  )
    .bind(user, endpoint, auth)
    .first();
  if (!sub) return Response.json({ status: "expired" });
  const now = Date.now();
  const claim = await env.DB.prepare(
    `INSERT INTO push_tests(user_id,requested_at) VALUES(?,?)
 ON CONFLICT(user_id) DO UPDATE SET requested_at=excluded.requested_at WHERE requested_at<=excluded.requested_at-30000`,
  )
    .bind(user, now)
    .run();
  if (!claim.meta.changes) return Response.json({ status: "limited" });
  const status = await send(env, user, "test-" + now, "test", en, [sub]);
  if (status === "sent")
    await env.DB.prepare(
      "UPDATE push_tests SET accepted_at=? WHERE user_id=? AND requested_at=?",
    )
      .bind(now, user, now)
      .run();
  return Response.json({ status });
}
