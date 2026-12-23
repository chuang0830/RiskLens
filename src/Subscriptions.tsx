import { useEffect, useState } from "react";
import { codes, normalize, search, getCatalog } from "./catalog";
import { subscriptionRequest } from "./storage";
import { colors } from "./demo";
import type { MarketCatalog } from "../shared/asset-catalog";
type Row = { m: number; id: string; name: string };
export type Choice = Row & { enabled: boolean };
export type SubscriptionProps = {
  held: Row[];
  choices: Choice[];
  change: (next: Choice[]) => void;
};
const key = (r: Row) => r.m + ":" + r.id;
export function Subscriptions({
  demo,
  en,
  held,
  choices,
  change,
}: SubscriptionProps & { demo: boolean; en: boolean }) {
  const t = (zh: string, english: string) => (en ? english : zh);
  const markets = en
    ? ["All", "US", "Crypto", "TW"]
    : ["全部", "美股", "加密", "台股"];
  const [market, setMarket] = useState(0),
    [text, setText] = useState(""),
    [only, setOnly] = useState(false),
    [rows, setRows] = useState<Row[]>([]),
    [busy, setBusy] = useState(!demo),
    [error, setError] = useState(false),
    [catalog, setCatalog] = useState<Record<number, MarketCatalog>>({}),
    [query, setQuery] = useState("");
  const [notice, notify] = useState<Choice>();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(undefined), 2200);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (demo) return;
    let live = true;
    subscriptionRequest()
      .then((data) => {
        if (live) setRows(data);
      })
      .catch(() => {
        if (live) setError(true);
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [demo]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(normalize(text)), 300);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => {
    if (!query || only) return;
    const controller = new AbortController();
    for (const m of market ? [market] : [1, 2, 3]) {
      if (catalog[m]) continue;
      void getCatalog(codes[m], controller.signal).then((data) => {
        if (!controller.signal.aborted)
          setCatalog((old) => ({ ...old, [m]: data }));
      });
    }
    return () => controller.abort();
  }, [market, !!query, only]);
  const heldKeys = new Set(held.map(key));
  const selected = new Map((demo ? held : rows).map((r) => [key(r), r]));
  if (demo)
    for (const r of choices) {
      if (r.enabled) selected.set(key(r), r);
      else selected.delete(key(r));
    }
  const visible = new Map(
    [...selected.values(), ...held]
      .filter(
        (r) =>
          (!market || r.m === market) &&
          (!only || selected.has(key(r))) &&
          (!query || normalize(r.id + " " + r.name).includes(query)),
      )
      .map((r) => [key(r), r]),
  );
  if (query)
    for (const m of market ? [market] : [3, 2, 1]) {
      for (const a of search(
        catalog[m]?.assets ?? [],
        codes[m],
        query,
        () => false,
      ).slice(0, 40)) {
        const row = { m, id: a.symbol, name: a.name };
        if (!only || selected.has(key(row))) visible.set(key(row), row);
      }
    }
  const list = [...visible.values()].sort(
    (a, b) => Number(b.id === query) - Number(a.id === query),
  );
  async function toggle(r: Row) {
    const next = { ...r, enabled: !selected.has(key(r)) };
    notify(undefined);
    if (demo) {
      change([...choices.filter((a) => key(a) !== key(r)), next]);
      notify(next);
      return;
    }
    setBusy(true);
    try {
      setRows(await subscriptionRequest(next));
      notify(next);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const sw = (
    label: string,
    on: boolean,
    click: () => void,
    disabled = false,
  ) => (
    <button
      role="switch"
      aria-label={label}
      aria-checked={on}
      disabled={disabled}
      className="switch"
      onClick={click}
    />
  );
  return (
    <div className="subscriptions">
      <div className="alert-confirmation" role="status" aria-atomic="true">
        {notice && (
          <div>
            <span aria-hidden="true" style={{ color: colors[notice.m] }} />
            {notice.id}
            {notice.enabled
              ? t("已訂閱", " subscribed")
              : t("關閉訂閱", " unsubscribed")}
          </div>
        )}
      </div>
      <header>
        <b>{t("訂閱新聞", "News")}</b>
        <span>
          {en
            ? selected.size + " subscribed"
            : "已訂閱 " + selected.size + " 檔"}
        </span>
      </header>
      <p>
        {t(
          "新增持倉會自動訂閱，也可搜尋未持有的標的。",
          "New holdings are subscribed automatically. Search for other symbols below.",
        )}
      </p>
      <input
        type="search"
        aria-label={t("搜尋標的", "Search symbols")}
        placeholder={t("搜尋代號或名稱", "Search symbol or name")}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <nav>
        {[0, 3, 2, 1].map((m) => (
          <button
            key={m}
            aria-pressed={m === market}
            onClick={() => setMarket(m)}
          >
            {markets[m]}
          </button>
        ))}
      </nav>
      <header>
        {t("只看已訂閱", "Subscribed only")}
        {sw(t("只看已訂閱", "Subscribed only"), only, () => setOnly(!only))}
      </header>
      {error && (
        <p role="alert">
          {t(
            "訂閱同步失敗，請返回後重新開啟。",
            "Sync failed. Go back and reopen subscriptions.",
          )}
        </p>
      )}
      {!list.length && !busy && <p>{t("沒有符合的標的", "No matches")}</p>}
      {(query ? [null] : [true, false]).map((group) => {
        const items = list.filter(
          (r) => group === null || heldKeys.has(key(r)) === group,
        );
        return items.length ? (
          <section key={String(group)}>
            <h3>
              {group === null
                ? t("搜尋結果", "Results")
                : group
                  ? t("我的持倉", "My holdings")
                  : t("未持有", "Not held")}
            </h3>
            {items.map((r) => (
              <header key={key(r)}>
                <div>
                  <b>{r.id}</b>{" "}
                  <small style={{ color: colors[r.m] }}>{markets[r.m]}</small>
                  <div>{r.name}</div>
                </div>
                {sw(r.id, selected.has(key(r)), () => toggle(r), busy || error)}
              </header>
            ))}
          </section>
        ) : null;
      })}
    </div>
  );
}
