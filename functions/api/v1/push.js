import { onRequest as session } from "../auth.js";
import { validEndpoint } from "../../../server/push.js";
export async function onRequest({ env, request }) {
  const reply = (data, status = 200) =>
    Response.json(data, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  const { method, headers } = request;
  if (!["GET", "PUT", "DELETE", "POST"].includes(method))
    return reply(null, 405);
  if (
    headers.get("X-RiskLens") !== "1" ||
    (method !== "GET" && headers.get("Origin") !== new URL(request.url).origin)
  )
    return reply(null, 403);
  const auth = await session({
    request: new Request(request.url, { headers }),
    env,
  });
  if (!auth.ok) return auth;
  const identity = await auth.json();
  if (!identity) return reply(null, 401);
  if (identity.id !== headers.get("X-RiskLens-Account"))
    return reply(null, 409);
  const db = env.DB;
  const user = await db
    .prepare(
      "SELECT id FROM users WHERE status='ACTIVE' AND identity_subject=?",
    )
    .bind("google:" + identity.id)
    .first();
  if (!user) return reply(null, 403);
  if (method === "GET") {
    if (!env.VAPID_PUBLIC_KEY) return reply({ publicKey: null, events: [] });
    const { results } = await db
      .prepare(
        `SELECT a.symbol,a.quote_currency AS currency,e.side,e.observed_at AS time,e.level FROM asset_alert_events e JOIN assets a ON a.id=e.asset_id WHERE e.user_id=? AND e.level IS NOT NULL ORDER BY observed_at DESC LIMIT 100`,
      )
      .bind(user.id)
      .all();
    const test = await db
      .prepare("SELECT accepted_at FROM push_tests WHERE user_id=?")
      .bind(user.id)
      .first();
    return reply({
      publicKey: env.VAPID_PUBLIC_KEY || null,
      events: results,
      testTime: test?.accepted_at,
    });
  }
  if (Number(headers.get("Content-Length")) > 4096) return reply(null, 413);
  const sub = await request.json().catch(() => null);
  if (!validEndpoint(sub?.endpoint)) return reply(null, 400);
  if (method === "DELETE") {
    await db
      .prepare("DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?")
      .bind(user.id, sub.endpoint)
      .run();
    return reply({ ok: true });
  }
  if (!env.VAPID_PUBLIC_KEY) return reply(null, 503);
  const { p256dh, auth: key } = sub.keys || {};
  if (!/^[\w-]{87}$/.test(p256dh) || !/^[-\w]{22}$/.test(key))
    return reply(null, 400);
  if (method === "POST") {
    if (!env.MONITOR) return reply(null, 503);
    const response = await env.MONITOR.fetch(
      new Request("https://monitor.internal/test", {
        method: "POST",
        body: JSON.stringify({
          user: user.id,
          endpoint: sub.endpoint,
          auth: key,
          en: sub.en === true,
        }),
      }),
    );
    if (!response.ok) return reply(null, 502);
    return reply(await response.json());
  }
  try {
    await crypto.subtle.importKey(
      "raw",
      Uint8Array.from(
        atob(p256dh.replaceAll("-", "+").replaceAll("_", "/")),
        (c) => c.charCodeAt(0),
      ),
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );
  } catch {
    return reply(null, 400);
  }
  const saved = await db
    .prepare(
      `INSERT INTO push_subscriptions(endpoint,user_id,p256dh,auth,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,updated_at=excluded.updated_at WHERE push_subscriptions.auth=excluded.auth AND push_subscriptions.p256dh=excluded.p256dh`,
    )
    .bind(sub.endpoint, user.id, p256dh, key, Date.now())
    .run();
  if (!saved.meta.changes) return reply(null, 409);
  return reply({ ok: true });
}
