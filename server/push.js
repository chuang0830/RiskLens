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
export async function deliver(env, user, id, side, en) {
  const db = env.DB;
  const { results } = await db
    .prepare(
      "SELECT endpoint,p256dh,auth FROM push_subscriptions WHERE user_id=?",
    )
    .bind(user)
    .all();
  let status = "rejected";
  for (const { endpoint, p256dh, auth } of results) {
    if (!validEndpoint(endpoint)) continue;
    try {
      const body =
        side === "stop"
          ? en
            ? "Stop-loss alert triggered"
            : "停損通知已觸發"
          : en
            ? "Take-profit alert triggered"
            : "停利通知已觸發";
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
      else if ([404, 410].includes(reply.status))
        await db
          .prepare(
            "DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=? AND auth=?",
          )
          .bind(user, endpoint, auth)
          .run();
    } catch {
      if (status !== "sent") status = "unconfirmed";
    }
  }
  return status;
}
