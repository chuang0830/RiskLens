// Keep the existing minimum history for quiet accounts. Never select snapshots
// while listing notifications or checking the unread indicator.
function windowQuery(table, timestamp, limit, filter = "") {
  return (user, fields = "id,read_at") => {
    const base = `SELECT ${fields} FROM ${table} WHERE user_id=${user} ${filter}`;
    return `SELECT * FROM (${base} ORDER BY ${timestamp} DESC,id DESC LIMIT ${limit})
      UNION ${base} AND ${timestamp} >= (unixepoch()-604800)*1000`;
  };
}
export const recentNews = windowQuery("news_digests", "published_at", 30);
export const recentAlerts = windowQuery(
  "asset_alert_events",
  "observed_at",
  100,
  "AND level IS NOT NULL",
);
