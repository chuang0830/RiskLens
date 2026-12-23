import { applyPositionTrade } from "../shared/domain/position.ts";
import { calculateAlertLevels } from "../shared/asset-alerts.ts";

const markets = ["", "US", "CRYPTO", "TW"];
const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
export class InvalidInput extends Error {}
function requireValid(value) {
  if (!value) throw new InvalidInput();
}
const positive = (v) =>
  typeof v === "string" && /^\d{1,24}(\.\d{1,16})?$/.test(v) && Number(v) > 0;

export async function ownerId(db, subject) {
  const identity = "google:" + subject;
  const read = () =>
    db
      .prepare("SELECT id,status FROM users WHERE identity_subject=?")
      .bind(identity)
      .first();
  let user = await read();
  if (!user) {
    await db.batch([
      db
        .prepare(
          "INSERT INTO users(id,identity_subject,status,role,created_at) VALUES(?,?,'ACTIVE','USER',?) ON CONFLICT(identity_subject) DO NOTHING",
        )
        .bind(uuid(), identity, now()),
      db
        .prepare(
          "INSERT OR IGNORE INTO user_preferences(user_id) SELECT id FROM users WHERE identity_subject=?",
        )
        .bind(identity),
    ]);
    user = await read();
  }
  return user?.status === "ACTIVE" ? user.id : null;
}

function settings(p) {
  requireValid(
    p &&
      ["en", "green", "hidden", "news", "followDevice"].every(
        (k) => typeof p[k] === "boolean",
      ) &&
      ["USD", "TWD"].includes(p.base) &&
      ["dark", "light", "auto"].includes(p.theme) &&
      Array.isArray(p.visible) &&
      p.visible.length > 0 &&
      p.visible.length <= 3 &&
      p.visible.every((n) => [1, 2, 3].includes(n)) &&
      new Set(p.visible).size === p.visible.length &&
      ["tw", "us", "daily"].includes(p.crypto) &&
      typeof p.daily === "string" &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(p.daily) &&
      positive(p.risk) &&
      +p.risk < 100 &&
      positive(p.ratio) &&
      typeof p.zone === "string" &&
      p.zone.length < 100,
  );
  try {
    new Intl.DateTimeFormat("en", { timeZone: p.zone });
  } catch {
    throw new InvalidInput();
  }
  return JSON.stringify(
    Object.fromEntries(
      "en base visible theme green hidden news followDevice zone crypto daily risk ratio"
        .split(" ")
        .map((k) => [k, p[k]]),
    ),
  );
}

// Limit unread indicators to the same recent events that the inbox can display.
const summary = `revision, (EXISTS (
 SELECT 1 FROM (SELECT read_at FROM asset_alert_events WHERE user_id=user_preferences.user_id
 AND level IS NOT NULL ORDER BY observed_at DESC,id DESC LIMIT 100) WHERE read_at IS NULL
) OR EXISTS (SELECT 1 FROM (SELECT read_at FROM news_digests WHERE user_id=user_preferences.user_id ORDER BY published_at DESC,id DESC LIMIT 30) WHERE read_at IS NULL) OR EXISTS (SELECT 1 FROM push_tests WHERE user_id=user_preferences.user_id AND accepted_at>coalesce(read_at,0))) AS unread`;
export async function loadPortfolio(db, user, knownRevision = null) {
  if (knownRevision !== null) {
    const current = await db
      .prepare(`SELECT ${summary} FROM user_preferences WHERE user_id=?`)
      .bind(user)
      .first();
    if (String(current.revision) === knownRevision)
      return { ...current, unread: Boolean(current.unread) };
  }
  // Both reads share one D1 transaction, including the revision used for edits.
  const [profile, ledger] = await db.batch([
    db
      .prepare(
        `SELECT settings,completed,${summary} FROM user_preferences WHERE user_id=?`,
      )
      .bind(user),
    db
      .prepare(
        `SELECT a.market,a.symbol,p.entry,s.risk_percent,s.reward_ratio,s.stop,s.target,s.stop_status,s.target_status,t.request_json,t.result_json
 FROM user_assets u JOIN assets a ON a.id=u.asset_id
 JOIN trade_plans p ON p.user_id=u.user_id AND p.asset_id=u.asset_id
 JOIN asset_alert_settings s ON s.user_id=u.user_id AND s.asset_id=u.asset_id
 LEFT JOIN transactions t ON t.plan_id=p.id AND t.user_id=u.user_id
 WHERE u.user_id=? AND u.removed_at IS NULL ORDER BY p.created_at,p.id,t.expected_version`,
      )
      .bind(user),
  ]);
  const row = profile.results[0],
    map = new Map();
  for (const r of ledger.results) {
    const m = markets.indexOf(r.market),
      key = m + ":" + r.symbol;
    const rule = (price, status) => ({
      price: price ?? "",
      on: status === "armed",
      triggered: status === "triggered",
    });
    if (!map.has(key))
      map.set(key, {
        id: r.symbol,
        m,
        price: r.entry,
        entries: [],
        risk: r.risk_percent ?? "",
        ratio: r.reward_ratio,
        rules: {
          停損: rule(r.stop, r.stop_status),
          停利: rule(r.target, r.target_status),
        },
      });
    if (r.request_json) {
      const trade = JSON.parse(r.request_json);
      map.get(key).entries.push({
        date: trade.executedAt.startsWith("0000")
          ? ""
          : trade.executedAt.slice(0, 10),
        side: JSON.parse(r.result_json).initial
          ? "初始"
          : trade.side === "BUY"
            ? "買入"
            : "賣出",
        quantity: trade.quantity,
        price: trade.price,
      });
    }
  }
  return {
    revision: row.revision,
    unread: Boolean(row.unread),
    completed: !!row.completed,
    prefs: JSON.parse(row.settings),
    holdings: [...map.values()],
  };
}

function tradesFor(entries, planId) {
  requireValid(Array.isArray(entries));
  let position = null;
  const records = entries.map((e, i) => {
    requireValid(
      e &&
        positive(e.quantity) &&
        positive(e.price) &&
        ["初始", "買入", "賣出"].includes(e.side) &&
        (!i || e.side !== "初始") &&
        typeof e.date === "string" &&
        (!i || entries[i - 1].date <= e.date),
    );
    const initial = e.side === "初始";
    if (e.date || !initial)
      requireValid(
        /^[1-9]\d{3}-\d\d-\d\d$/.test(e.date) &&
          Number.isFinite(Date.parse(e.date)) &&
          new Date(e.date).toISOString().startsWith(e.date),
      );
    const executedAt = (e.date || "0000-01-01") + "T00:00:00.000Z";
    const trade = {
      quantity: e.quantity,
      price: e.price,
      side: e.side === "賣出" ? "SELL" : "BUY",
    };
    const result = applyPositionTrade(position, trade);
    requireValid(result.ok);
    position = result.position;
    const id = uuid();
    return {
      id,
      request: { ...trade, planId, expectedVersion: i, executedAt },
      result: { ...result, id, version: i + 1, initial },
    };
  });
  return { records, position };
}

export async function savePortfolio(db, user, body) {
  requireValid(Number.isSafeInteger(body?.revision) && body.revision >= 0);
  const sql = (query, ...args) => db.prepare(query).bind(...args);
  // A failed revision CHECK rolls back every statement in this batch.
  const batch = [
    sql(
      `UPDATE user_preferences SET revision=CASE WHEN revision=? THEN revision+1 ELSE -1 END
 WHERE user_id=?`,
      body.revision,
      user,
    ),
  ];
  if (body.kind === "settings") {
    batch.push(
      sql(
        "UPDATE user_preferences SET settings=?,completed=max(completed,?) WHERE user_id=?",
        settings(body.prefs),
        body.completed === true ? 1 : 0,
        user,
      ),
    );
  } else {
    const h = body.asset;
    requireValid(
      ["remove", "save"].includes(body.kind) &&
        h &&
        [1, 2, 3].includes(h.m) &&
        typeof h.id === "string" &&
        /^[A-Z0-9][A-Z0-9.-]{0,39}$/.test(h.id),
    );
    const market = markets[h.m],
      venue = h.m === 3 ? "TWSE" : market,
      currency = h.m === 3 ? "TWD" : "USD";
    const asset = market + ":" + venue + ":" + h.id,
      plan = user + ":" + asset,
      portfolio = user + ":" + currency,
      account = user + ":" + venue,
      date = now();
    const remove = body.kind === "remove";
    if (!remove) {
      requireValid(
        positive(h.price) &&
          positive(h.ratio) &&
          (h.risk === "" || positive(h.risk)),
      );
      const { records, position } = tradesFor(h.entries, plan);
      const levels = h.risk
        ? calculateAlertLevels(position?.averageCost || "0", h.risk, h.ratio)
        : null;
      requireValid(!h.risk || levels);
      function rule(side, calculated) {
        const value = h.rules?.[side],
          price = calculated ?? value?.price;
        requireValid(
          value &&
            (price === "" || positive(price)) &&
            typeof value.on === "boolean" &&
            (!value.on || price),
        );
        return [
          price || null,
          !price
            ? "off"
            : value.on
              ? "armed"
              : value.triggered
                ? "triggered"
                : "off",
        ];
      }
      const [stop, ss] = rule("停損", levels?.stop),
        [target, ts] = rule("停利", levels?.target);
      requireValid(!stop || !target || +stop < +target);
      batch.push(
        sql(
          "INSERT OR IGNORE INTO assets(id,market,venue,symbol,quote_currency,created_at,is_catalog) VALUES(?,?,?,?,?,?,0)",
          asset,
          market,
          venue,
          h.id,
          currency,
          date,
        ),
        sql(
          "INSERT OR IGNORE INTO portfolios(id,user_id,name,base_currency,created_at) VALUES(?,?,?,?,?)",
          portfolio,
          user,
          currency,
          currency,
          date,
        ),
        sql(
          "INSERT OR IGNORE INTO accounts(id,user_id,portfolio_id,name,venue,currency,created_at) VALUES(?,?,?,?,?,?,?)",
          account,
          user,
          portfolio,
          market,
          venue,
          currency,
          date,
        ),
        sql(
          "INSERT INTO user_assets(user_id,asset_id) VALUES(?,?) ON CONFLICT(user_id,asset_id) DO UPDATE SET removed_at=NULL",
          user,
          asset,
        ),
        sql(
          `INSERT INTO trade_plans(id,user_id,account_id,asset_id,entry,stop,target,ratio,created_at)
 VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status='DRAFT',entry=excluded.entry,stop=excluded.stop,target=excluded.target,ratio=excluded.ratio`,
          plan,
          user,
          account,
          asset,
          h.price,
          stop || "0",
          target || "0",
          h.ratio,
          date,
        ),
        sql(
          `INSERT INTO asset_alert_settings(user_id,asset_id,quantity,cost,risk_percent,reward_ratio,stop,target,stop_status,target_status,stop_arm,target_arm,updated_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,asset_id) DO UPDATE SET
 quantity=excluded.quantity,cost=excluded.cost,risk_percent=excluded.risk_percent,reward_ratio=excluded.reward_ratio,
 stop_arm=CASE WHEN stop IS excluded.stop AND stop_status=excluded.stop_status THEN stop_arm ELSE excluded.stop_arm END,
 target_arm=CASE WHEN target IS excluded.target AND target_status=excluded.target_status THEN target_arm ELSE excluded.target_arm END,
 stop=excluded.stop,target=excluded.target,stop_status=excluded.stop_status,target_status=excluded.target_status,updated_at=excluded.updated_at`,
          user,
          asset,
          position?.quantity ?? "0",
          position?.averageCost ?? null,
          h.risk || null,
          h.ratio,
          stop,
          target,
          ss,
          ts,
          uuid(),
          uuid(),
          Date.now(),
        ),
      );
      // Rebuild only a changed ledger. The original v1 trigger applies ordered fills.
      const old = await sql(
        "SELECT request_json,json_extract(result_json,'$.initial') AS opening FROM transactions WHERE user_id=? AND plan_id=? ORDER BY expected_version",
        user,
        plan,
      ).all();
      const same =
        old.results.length === records.length &&
        records.every(
          (r, i) =>
            JSON.stringify(r.request) === old.results[i].request_json &&
            r.result.initial === !!old.results[i].opening,
        );
      if (!same) {
        batch.push(
          sql(
            "DELETE FROM transactions WHERE user_id=? AND plan_id=?",
            user,
            plan,
          ),
          sql(
            "DELETE FROM positions WHERE user_id=? AND plan_id=?",
            user,
            plan,
          ),
        );
        if (records.length)
          batch.push(
            sql(
              `INSERT INTO transactions(id,user_id,plan_id,idempotency_key,request_json,result_json,expected_version,executed_at,created_at)
 SELECT value->>'id',?,?,value->>'id',value->'request',value->'result',key,value->>'$.request.executedAt',? FROM json_each(?) ORDER BY key`,
              user,
              plan,
              date,
              JSON.stringify(records),
            ),
          );
      } else if (position)
        batch.push(
          sql(
            "UPDATE trade_plans SET status=? WHERE id=? AND user_id=?",
            +position.quantity ? "ACTIVE" : "CLOSED",
            plan,
            user,
          ),
        );
    } else {
      batch.push(
        sql(
          "UPDATE user_assets SET removed_at=? WHERE user_id=? AND asset_id=?",
          date,
          user,
          asset,
        ),
        sql(
          "DELETE FROM asset_alert_settings WHERE user_id=? AND asset_id=?",
          user,
          asset,
        ),
        sql(
          "DELETE FROM transactions WHERE user_id=? AND plan_id=?",
          user,
          plan,
        ),
        sql("DELETE FROM positions WHERE user_id=? AND plan_id=?", user, plan),
        sql("DELETE FROM trade_plans WHERE user_id=? AND id=?", user, plan),
      );
    }
  }
  await db.batch(batch);
  return { revision: body.revision + 1 };
}
