import { readCurrents } from "./currents.js";
import { manualNews, publishNews } from "./news.js";
import Decimal from "decimal.js";
import {
  createWindowReader,
  extreme,
  shouldCheckMarket,
} from "./market-window.ts";

import { deliver, testPush } from "./push.js";

async function fire(env, row, side, tick) {
  const db = env.DB,
    id = crypto.randomUUID();
  const arm = row[side + "_arm"],
    level = row[side];
  const [claim] = await db.batch([
    db
      .prepare(
        `INSERT INTO asset_alert_events(id,user_id,asset_id,side,armed_id,observed_at,delivery,level,observed_price)
 SELECT ?,user_id,asset_id,?,?,?,'pending',?,? FROM asset_alert_settings
 WHERE user_id=? AND asset_id=? AND ${side}_status='armed' AND ${side}_arm=? AND ${side}=? AND ${side}_since<=?
 ON CONFLICT DO NOTHING RETURNING id`,
      )
      .bind(
        id,
        side,
        arm,
        tick.time,
        level,
        String(tick.price),
        row.user_id,
        row.asset_id,
        arm,
        level,
        tick.time,
      ),
    db
      .prepare(
        `UPDATE asset_alert_settings SET ${side}_status='triggered' WHERE user_id=? AND asset_id=? AND EXISTS (SELECT 1 FROM asset_alert_events WHERE id=?)`,
      )
      .bind(row.user_id, row.asset_id, id),
    db
      .prepare(
        "UPDATE user_preferences SET revision=revision+1 WHERE user_id=? AND EXISTS (SELECT 1 FROM asset_alert_events WHERE id=?)",
      )
      .bind(row.user_id, id),
  ]);
  if (!claim.results.length) return;
  const status = await deliver(env, row.user_id, id, side, row.en, {
    symbol: row.symbol,
    currency: row.currency,
    level,
    observed: tick.price,
  });
  await db
    .prepare("UPDATE asset_alert_events SET delivery=? WHERE id=?")
    .bind(status, id)
    .run();
}

export async function monitor(env, time, read = createWindowReader(env)) {
  const { results } = await env.DB.prepare(
    `SELECT s.*,a.market,a.symbol,a.quote_currency AS currency,a.venue,json_extract(p.settings,'$.en') AS en
 FROM asset_alert_settings s JOIN assets a ON a.id=s.asset_id
 JOIN users u ON u.id=s.user_id AND u.status='ACTIVE'
 JOIN user_preferences p ON p.user_id=s.user_id
 JOIN user_assets ua ON ua.user_id=s.user_id AND ua.asset_id=s.asset_id AND ua.removed_at IS NULL
 WHERE (s.stop_status='armed' OR s.target_status='armed') AND CAST(s.quantity AS REAL)>0`,
  ).all();
  const groups = new Map();
  for (const row of results) {
    if (!shouldCheckMarket(row.market, time)) continue;
    const key = row.market + ":" + row.symbol;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  let failures = 0;
  for (const rows of groups.values()) {
    const samples = await read(rows[0], time).catch(() => null);
    if (!samples?.length) {
      failures++;
      continue;
    }
    for (const row of rows) {
      for (const side of ["stop", "target"]) {
        if (row[side + "_status"] !== "armed" || !row[side]) continue;
        const tick = extreme(
          samples,
          row.market,
          time,
          row[side + "_since"],
          side,
        );
        if (!tick) continue;
        const price = new Decimal(tick.price);
        if (
          price.gt(0) &&
          (side === "stop" ? price.lte(row.stop) : price.gte(row.target))
        )
          await fire(env, row, side, tick);
      }
    }
  }
  if (failures) console.warn("Unavailable alert windows", failures);
}
export default {
  fetch(request, env) {
    if (
      request.method === "POST" &&
      request.url === "https://monitor.internal/currents"
    )
      return readCurrents(request, env);
    return request.url === "https://monitor.internal/news"
      ? manualNews(request, env)
      : testPush(request, env);
  },
  async scheduled(event, env) {
    // Give time-sensitive price alerts first use of the Worker request budget.
    await monitor(env, event.scheduledTime);
    if (env.NEWS_ENABLED === "true")
      await publishNews(env, event.scheduledTime);
  },
};
