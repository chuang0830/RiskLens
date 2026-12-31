import { recentNews, recentAlerts } from "../../../server/inbox.js";
import { onRequest as session } from "../auth.js";
import { validEndpoint } from "../../../server/push.js";
export async function onRequest({ env, request }) {
  const reply = (data, status = 200) =>
    Response.json(data, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  const { method, headers } = request;
  if (!["GET", "PUT", "DELETE", "POST", "PATCH"].includes(method))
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
  if (method === "POST" && new URL(request.url).searchParams.has("news")) {
    if (env.localNewsTesting !== true) return reply(null, 404);
    if (!env.MONITOR) return reply({ status: "unconfigured" });
    const result = await env.MONITOR.fetch(
      new Request("https://monitor.internal/news", {
        method: "POST",
        body: JSON.stringify({ user: user.id }),
      }),
    );
    return result.ok ? reply(await result.json()) : reply(null, 502);
  }
  if (method === "PATCH") {
    const payload = await request.text();
    if (payload.length > 7000) return reply(null, 413);
    let data;
    try {
      data = JSON.parse(payload);
    } catch {
      return reply(null, 400);
    }
    const { ids, testTime } = data || {};
    if (
      !Array.isArray(ids) ||
      ids.length > 130 ||
      ids.some((id) => typeof id !== "string" || id.length > 64) ||
      (testTime != null && !Number.isSafeInteger(testTime))
    )
      return reply(null, 400);
    const now = Date.now();
    for (const entry of env.currents?.list(user.id) ?? [])
      if (ids.includes(entry.id)) entry.readAt = now;
    await db.batch([
      db
        .prepare(
          "UPDATE news_digests SET read_at=? WHERE user_id=? AND read_at IS NULL AND id IN (SELECT value FROM json_each(?))",
        )
        .bind(now, user.id, JSON.stringify(ids)),
      db
        .prepare(
          "UPDATE asset_alert_events SET read_at=? WHERE user_id=? AND read_at IS NULL AND id IN (SELECT value FROM json_each(?))",
        )
        .bind(now, user.id, JSON.stringify(ids)),
      db
        .prepare(
          "UPDATE push_tests SET read_at=? WHERE user_id=? AND accepted_at=?",
        )
        .bind(now, user.id, testTime ?? null),
    ]);
    return reply({ ok: true });
  }
  if (method === "GET") {
    const digest = new URL(request.url).searchParams.get("digest");
    const local = env.currents?.list(user.id) ?? [];
    if (digest) {
      const record = local.find((e) => e.id === digest);
      const row =
        record ??
        (await db
          .prepare(
            "SELECT snapshot,market,published_at AS time FROM news_digests WHERE user_id=? AND id=?",
          )
          .bind(user.id, digest)
          .first());
      if (!row) return reply(null, 404);
      const snapshot = record ? row.snapshot : JSON.parse(row.snapshot);
      if (!snapshot.some((item) => item.currents)) return reply(snapshot);
      // A failed provider or binding must not hide the owner's saved positions.
      if (env.MONITOR) {
        try {
          const response = await env.MONITOR.fetch(
            new Request("https://monitor.internal/currents", {
              method: "POST",
              body: JSON.stringify({
                snapshot,
                market: row.market,
                time: row.time,
              }),
            }),
          );
          if (response.ok) return reply(await response.json());
        } catch {
          console.warn("Currents digest reader unavailable");
        }
      }
      return reply(
        snapshot.map(({ currents, ...item }) =>
          currents
            ? { ...item, originalCount: currents.ids.length, unavailable: true }
            : item,
        ),
      );
    }
    const [events, tests, digests] = await db.batch([
      db
        .prepare(
          `SELECT e.id,a.symbol,a.quote_currency AS currency,e.side,e.observed_at AS time,e.level,e.observed_price AS observed,e.read_at AS readAt FROM (${recentAlerts("?1", "id,asset_id,side,observed_at,level,observed_price,read_at")}) e JOIN assets a ON a.id=e.asset_id ORDER BY observed_at DESC,e.id DESC`,
        )
        .bind(user.id),
      db
        .prepare("SELECT accepted_at,read_at FROM push_tests WHERE user_id=?")
        .bind(user.id),
      db
        .prepare(
          `SELECT id,market,CASE WHEN session_day LIKE 'manual-%' THEN session_day END AS batch,published_at AS time,preview,read_at AS readAt FROM (${recentNews("?1", "id,market,session_day,published_at,preview,read_at")}) ORDER BY published_at DESC,id DESC`,
        )
        .bind(user.id),
    ]);
    const test = tests.results[0];
    return reply({
      publicKey: env.VAPID_PUBLIC_KEY || null,
      events: events.results,
      digests: [
        ...local.map(({ id, market, time, batch, preview, readAt }) => ({
          id,
          market,
          time,
          batch,
          preview,
          readAt,
        })),
        ...digests.results,
      ],
      testTime: test?.accepted_at,
      testUnread: !!test?.accepted_at && test.accepted_at > (test.read_at ?? 0),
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
