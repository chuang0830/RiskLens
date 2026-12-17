import { onRequest as session } from "../../../../auth.js";
import { readDailyCloses } from "../../../../../../server/portfolio-history.ts";
export async function onRequest({ request, params, env }) {
  const reply = (data, status = 200) =>
    Response.json(data, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  if (request.method !== "GET") return reply(null, 405);
  const auth = await session({ request, env });
  if (!auth.ok) return auth;
  const identity = await auth.json();
  if (!identity) return reply(null, 401);
  if (request.headers.get("X-RiskLens-Account") !== identity.id)
    return reply(null, 409);
  const asset = await env.DB.prepare(
    `SELECT a.market,a.symbol,a.venue,a.quote_currency AS currency FROM assets a
 JOIN user_assets ua ON ua.asset_id=a.id JOIN users u ON u.id=ua.user_id
 WHERE a.id=? AND u.identity_subject=? AND u.status='ACTIVE' AND ua.removed_at IS NULL`,
  )
    .bind(params.assetId, "google:" + identity.id)
    .first();
  if (!asset) return reply({ error: "ASSET_NOT_FOUND" }, 404);
  const data = await readDailyCloses(asset).catch(() => null);
  return data?.length
    ? reply({ data })
    : reply({ error: "DAILY_CLOSE_UNAVAILABLE" }, 503);
}
