import { lanPair } from "./Pairing";
import type { Choice } from "./Subscriptions";
import { usePortfolioSync } from "./usePortfolioSync";
import { UpdatePrompt } from "./UpdatePrompt";
import { HistoryChart, useCloses } from "./HistoryChart";
import { useQuotes, assetKey } from "./quotes";
import { useRates } from "./rates";
import { load, restored, saveHolding, logout, flushed } from "./storage";
import { auth } from "./auth";
import { LanguageCompare } from "./LanguageCompare";
import { Install, mobileBrowser } from "./Install";
import { Setup } from "./Setup";
import { Welcome } from "./Welcome";
import { useState, useRef, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ArrowLeft, Settings, Bell, Eye, EyeOff, Plus, X } from "lucide-react";
import { AssetForm, History, Trade, type Action } from "./Forms";
import {
  convert,
  checkLevels,
  markToMarket,
  validLevel,
  initial,
  summary,
  sides,
  clean,
  type Asset,
} from "./ledger";
import { markets, colors, demoRate, trend } from "./demo";
import "./style.css";
import {
  Inbox,
  Preferences,
  usePreferences,
  language,
  labels,
} from "./Preferences";
const amount = (n: number, usd = false) =>
  (usd ? "US$" : "NT$") +
  n.toLocaleString("en-US", {
    minimumFractionDigits: usd ? 2 : 0,
    maximumFractionDigits: usd ? 2 : 0,
  });
const sign = (n: number) => (n < 0 ? "−" : "+");
const percent = (n: number) => sign(n) + Math.abs(n).toFixed(2) + "%";
function Chart({
  data,
  en,
  market,
  hidden,
  usd,
}: {
  en: boolean;
  data: number[];
  market: number;
  hidden: boolean;
  usd: boolean;
}) {
  const low = Math.floor(Math.min(...data)) - 2,
    high = Math.ceil(Math.max(...data)) + 2;
  const ticks = [high, (2 * high + low) / 3, (high + 2 * low) / 3, low];
  const y = (v: number) => 9 + (169 * (high - v)) / (high - low);
  const line = data.map((v, i) => [44 + (i * 306) / (data.length - 1), y(v)]);
  const path = line.slice(1).reduce(
    (d, [x, b], i) => {
      const [a, c] = line[i],
        mid = (x + a) / 2;
      return d + " C" + mid + " " + c + " " + mid + " " + b + " " + x + " " + b;
    },
    "M" + line[0].join(" "),
  );
  return (
    <section>
      <h2>{en ? "Portfolio value" : "資產變化"}</h2>
      <small>
        {en ? (
          "Daily close based on current holdings · Sep 17 – Dec 16, 2026"
        ) : (
          <>
            以{market ? markets[market] : "全部"}目前持倉數量
            {market ? "" : "與最新匯率"}回算每日收盤市值（2026-09-17 至
            2026-12-16）
          </>
        )}
      </small>
      <svg
        className="chart"
        viewBox="0 0 358 200"
        role="img"
        aria-label="近 90 天回算市值走勢"
      >
        {ticks.map((v) => (
          <g key={v}>
            <text x="36" y={y(v) + 4} textAnchor="end">
              {hidden
                ? "•••"
                : usd
                  ? Math.round((v * 1000) / demoRate).toLocaleString("en-US")
                  : Math.round(v) + "k"}
            </text>
            <path
              d={"M44 " + y(v) + " H350"}
              stroke="#283440"
              strokeDasharray={v === low ? "" : "3 3"}
            />
          </g>
        ))}
        <path d={path} fill="none" stroke="#e8eef4" strokeWidth="2" />
        {["09/23", "10/13", "11/04", "11/24", "12/16"].map((s, i) => (
          <text key={s} x={65 + i * 69} y="194" textAnchor="middle">
            {s}
          </text>
        ))}
      </svg>
    </section>
  );
}
function Sheet({
  suspended,
  en,
  title,
  close,
  children,
}: {
  suspended: boolean;
  en: boolean;
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (suspended) ref.current?.close();
    else ref.current?.showModal();
  }, [suspended]);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <article>
        <header>
          <h2>{title}</h2>
          <button aria-label={en ? "Close" : "關閉"} onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </article>
    </dialog>
  );
}

function App({ fresh = false }: { fresh?: boolean }) {
  const [m, select] = useState(0),
    [panel, open] = useState(fresh && params.has("inbox") ? "通知中心" : ""),
    [eventId, selectEvent] = useState(params.get("inbox")),
    [click, newClick] = useState(0),
    [choices, changeChoices] = useState<Choice[]>([]),
    [tests, record] = useState<string[]>([]),
    [updated, refresh] = useState("2026年12月16日 下午5:34");
  const { prefs, patch } = usePreferences();
  useEffect(() => {
    if (!fresh) return;
    const sw = navigator.serviceWorker;
    if (!sw?.addEventListener) return;
    let lastToken: string | undefined;
    const ready = () => {
      if (!document.hidden)
        sw.controller?.postMessage({ type: "risklens-inbox-ready" });
    };
    const onClick = (event: MessageEvent) => {
      const { type, id, token } = event.data ?? {};
      if (type !== "risklens-open-inbox" || typeof id !== "string" || !id)
        return;
      if (token && document.hidden) return;
      if (token && lastToken === token) {
        event.ports[0]?.postMessage(id);
        return;
      }
      lastToken = token;
      params.set("inbox", id);
      history.replaceState(null, "", "/?inbox=" + encodeURIComponent(id));
      selectEvent(id);
      newClick((n) => n + 1);
      open("通知中心");
      event.ports[0]?.postMessage(id);
    };
    sw.addEventListener("message", onClick);
    document.addEventListener("visibilitychange", ready);
    window.addEventListener("focus", ready);
    window.addEventListener("pageshow", ready);
    ready();
    return () => {
      sw.removeEventListener("message", onClick);
      document.removeEventListener("visibilitychange", ready);
      window.removeEventListener("focus", ready);
      window.removeEventListener("pageshow", ready);
    };
  }, [fresh]);
  const { en, hidden, base, visible } = prefs,
    t = language(en);
  const hide = (hidden: boolean) => patch({ hidden });
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [panel]);
  const [holdings, setHoldings] = useState<Asset[]>(() =>
      fresh ? restored() : initial(),
    ),
    [action, edit] = useState<Action>(),
    [changed, change] = useState(fresh);
  const { read, mark, refreshInbox } = usePortfolioSync(
    fresh,
    !!action || panel === "設定",
    (assets, settings) => {
      setHoldings(assets);
      if (settings) {
        if (m && !settings.visible.includes(m)) select(0);
        patch(settings);
      }
    },
  );
  const { rate, date, loading, reload, attempt } = useRates(fresh);
  const { quotes, pending } = useQuotes(holdings, fresh, attempt);
  const series = useCloses(holdings, fresh, attempt);
  const check = (asset: Asset) =>
    checkLevels(
      asset,
      fresh ? (quotes[assetKey(asset)]?.price.toString() ?? null) : asset.price,
    );
  const dismiss = () => edit(undefined);
  const [confirmation, confirmAlert] =
    useState<{ dots: (typeof sides)[number][]; text: string }[]>();
  const latestChange = useRef(0);
  useEffect(() => {
    if (!confirmation) return;
    const timer = window.setTimeout(() => confirmAlert(undefined), 2800);
    return () => window.clearTimeout(timer);
  }, [confirmation]);
  function update(next: Asset[]) {
    const changed = next.find((item) => !holdings.includes(item));
    const removed = holdings.find((item) => !next.includes(item));
    const revision = ++latestChange.current;
    confirmAlert(undefined);
    if (fresh) {
      if (changed) saveHolding(changed);
      else if (removed) saveHolding(removed, true);
    }
    setHoldings(next);
    if (!changed) return;
    const previous = holdings.find((h) => assetKey(h) === assetKey(changed));
    const editing = action?.h && action.index === undefined && !action.remove;
    const dots = sides.filter((side) => {
      const rule = changed.rules[side];
      if (rule.triggered) return false;
      return (
        rule.on !== Boolean(previous?.rules[side].on) ||
        (editing && validLevel(rule.price))
      );
    });
    if (!dots.length) return;
    const describe = (side: (typeof sides)[number]) => {
      const on = changed.rules[side].on;
      const name = side === "停損" ? "stop-loss" : "take-profit";
      return en
        ? name + " alert " + (on ? "enabled" : "disabled")
        : side + "通知已" + (on ? "開啟" : "關閉");
    };
    const prefix = changed.id + (en ? " " : "");
    const messages = editing
      ? [
          {
            dots,
            text:
              prefix +
              (dots.length === 2 &&
              changed.rules.停損.on === changed.rules.停利.on
                ? t(
                    "停損、停利通知已" +
                      (changed.rules.停損.on ? "開啟" : "關閉"),
                    "stop-loss and take-profit alerts " +
                      (changed.rules.停損.on ? "enabled" : "disabled"),
                  )
                : dots.map(describe).join(en ? ", " : "，")),
          },
        ]
      : dots.map((side) => ({ dots: [side], text: prefix + describe(side) }));
    if (!fresh) confirmAlert(messages);
    else
      void flushed().then((ok) => {
        if (ok && latestChange.current === revision) confirmAlert(messages);
      });
  }
  function save(asset: Asset | null) {
    const previous = action?.h;
    const next = holdings.filter(
      (h) => !previous || assetKey(h) !== assetKey(previous),
    );
    if (asset) next.push(check(asset));
    if (!action?.h && asset && m) select(asset.m);
    if (!asset || asset.entries !== action?.h?.entries) change(true);
    update(
      next.sort(
        (a, b) =>
          a.m - b.m ||
          holdings.findIndex((h) => assetKey(h) === assetKey(a)) -
            holdings.findIndex((h) => assetKey(h) === assetKey(b)),
      ),
    );
    dismiss();
  }

  const list = holdings.filter((h) => !m || m === h.m);
  const usd = m === 0 ? base === "USD" : m !== 3;
  const pricesReady =
    !fresh || list.every((h) => !Number(h.q) || quotes[assetKey(h)]);
  const marked = new Map(
    holdings.map((h) => {
      const q = quotes[assetKey(h)];
      return [h, !fresh ? h : q ? markToMarket(h, q) : null] as const;
    }),
  );
  const available =
    pricesReady &&
    list.every((h) => rate || (h.m !== 3) === usd || !Number(h.q));
  const valued = [...marked.values()]
    .filter((h): h is Asset => !!h)
    .map((h) => convert(h, usd, rate))
    .filter((h): h is Asset => h !== null);
  const summaries = markets.map((_, i) => summary(valued, i));
  const [total, day, dp, gain, gp] = summaries[m];
  const show = (s: string) => (hidden ? "••••" : s);
  const money = (n: number) => show(amount(n, usd));
  const profit = (n: number, p?: number) => (
    <span className={n >= 0 ? "up" : "down"}>
      {show(sign(n) + amount(Math.abs(n), usd))}
      {p !== undefined && "（" + percent(p) + "）"}
    </span>
  );
  const rows = m
    ? valued
        .filter((h) => h.m === m)
        .map((h, i) => ({
          name: h.id,
          value: h.value,
          gain: h.gain,
          color: [colors[m], "#887adc", "#cf8c4b", "#65b99f"][i % 4],
        }))
    : markets.slice(1).map((name, i) => ({
        name: en ? labels[i + 1] : name,
        value: summaries[i + 1][0],
        gain: summaries[i + 1][3],
        color: colors[i + 1],
      }));

  const close = () => {
    if (eventId !== null) {
      selectEvent(null);
      params.delete("inbox");
      history.replaceState(null, "", location.pathname);
    }
    open("");
  };
  const inbox = panel === "通知中心" && (
    <Inbox
      key={click}
      subscriptions={{
        choices,
        change: changeChoices,
        held: holdings
          .filter((h) => Number(h.q.replaceAll(",", "")) > 0)
          .map((h) => ({
            m: h.m,
            id: h.id,
            name: quotes[assetKey(h)]?.name || (h.synthetic ? h.id : h.name),
          })),
      }}
      demo={!fresh}
      zone={prefs.zone}
      back={close}
      en={en}
      hidden={hidden}
      tests={tests}
      eventId={eventId}
      refreshInbox={refreshInbox}
      mark={mark}
    />
  );
  if (panel === "設定")
    return (
      <Preferences
        back={close}
        prefs={prefs}
        patch={(v) => {
          if (m && v.visible && !v.visible.includes(m)) select(0);
          patch(v);
        }}
        test={() => {
          record((old) => [new Date().toISOString(), ...old]);
          mark(false);
        }}
      />
    );
  // Keep an unfinished trade or holding form mounted behind a notification.
  const home = (!inbox || action) && (
    <main hidden={!!inbox}>
      <UpdatePrompt en={en} editing={!!action} />
      <header>
        <button
          className="circle"
          aria-label={t("設定", "Settings")}
          onClick={() => open("設定")}
        >
          <Settings />
        </button>
        <h1>RiskLens</h1>
        <button
          className={"circle " + (read ? "" : "dot")}
          aria-label={t("通知中心", "Notifications")}
          onClick={() => {
            if (!fresh) mark(true);
            open("通知中心");
          }}
        >
          <Bell />
        </button>
      </header>
      <nav>
        {markets.map(
          (name, i) =>
            (!i || visible.includes(i)) && (
              <button
                key={name}
                aria-pressed={m === i}
                onClick={() => select(i)}
              >
                {en ? labels[i] : i === 2 ? "加密" : name}{" "}
                <small>{holdings.filter((h) => !i || h.m === i).length}</small>
              </button>
            ),
        )}
      </nav>
      <div className="summary">
        <header>
          <button
            className="eye"
            onClick={() => hide(!hidden)}
            aria-label={hidden ? "顯示金額" : "隱藏金額"}
          >
            {en
              ? m
                ? labels[m] + " value"
                : "Total assets"
              : m
                ? markets[m] + "市值"
                : "總資產"}
            {hidden ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
          {!!list.length && (
            <button
              className="pill"
              disabled={fresh && (loading || pending)}
              onClick={() =>
                fresh
                  ? reload()
                  : refresh(
                      "模擬更新 " + new Date().toLocaleTimeString("zh-TW"),
                    )
              }
            >
              {t("更新報價", "Refresh quotes")}
            </button>
          )}
        </header>
        <strong>{available ? money(total) : "—"}</strong>
        {!!list.length && (
          <>
            {" "}
            <div>
              {t("今日", "Today")}
              {"　"}
              {available ? profit(day, dp) : "—"}
            </div>
            <header className="wrap">
              <div>
                {t("累積損益", "Total P&L")}{" "}
                {available ? profit(gain, gp) : "—"}
              </div>
              {available && rate && (!m || usd !== (base === "USD")) && (
                <span>
                  ≈ {show(amount(usd ? total * rate : total / rate, !usd))}
                </span>
              )}
            </header>
            <small>
              {fresh
                ? pending || loading
                  ? t("讀取報價中…", "Loading quotes…")
                  : !pricesReady
                    ? t(
                        "部分報價無法取得，請重試",
                        "Some quotes unavailable. Try again.",
                      )
                    : rate
                      ? t("匯率日期", "FX date") + " · " + (date ?? "")
                      : t("匯率暫時無法取得", "FX unavailable")
                : en
                  ? "Updated " +
                    (updated.startsWith("2026")
                      ? "Dec 16, 2026 17:34"
                      : updated.slice(5))
                  : "報價更新於 " + updated}
              {rate && (
                <span>
                  {"　"}USD/TWD {rate.toFixed(3)}
                </span>
              )}
            </small>
          </>
        )}{" "}
      </div>
      {!list.length ? (
        <section className="empty">
          <div>
            <img src="/risklens.svg" width="70" height="70" alt="" />
          </div>
          <h2>{t("尚未新增持倉", "No holdings yet")}</h2>
          <p>
            {t(
              "新增持倉後，即可追蹤市值與設定提醒。",
              "Add your first position to track its value and set price alerts.",
            )}
          </p>
          <button
            className="primary"
            onClick={() => edit({ title: t("新增持倉", "Add position") })}
          >
            <Plus size={18} />
            {t("新增第一筆持倉", "Add your first position")}
          </button>
        </section>
      ) : (
        <>
          {fresh ? (
            <HistoryChart
              holdings={holdings}
              market={m}
              rate={rate}
              usd={usd}
              hidden={hidden}
              en={en}
              series={series}
            />
          ) : changed ? (
            <section>
              <h2>{en ? "Portfolio value" : "資產變化"}</h2>
              <small>
                {t(
                  "模擬持倉已變更，暫無對應歷史報價。",
                  "No history for the edited portfolio.",
                )}
              </small>
            </section>
          ) : (
            <Chart
              data={trend(
                m,
                markets.map((_, i) =>
                  summary(
                    holdings.map((h) => convert(h, false, demoRate)!),
                    i,
                  ),
                ),
              )}
              en={en}
              market={m}
              hidden={hidden}
              usd={usd}
            />
          )}
          {available && (
            <section>
              <h2>
                {en
                  ? m
                    ? "Holdings mix"
                    : "Market allocation"
                  : m
                    ? m === 2
                      ? "幣種占比"
                      : "個股占比"
                    : "市場占比"}
              </h2>
              <div className="bar">
                {rows.map((r) => (
                  <i
                    key={r.name}
                    style={{ background: r.color, flex: r.value }}
                  />
                ))}
              </div>
              {rows.map((r) => (
                <div className="row" key={r.name}>
                  <div>
                    <i style={{ background: r.color }} />
                    {r.name}{" "}
                    <span>{((100 * r.value) / (total || 1)).toFixed(1)}%</span>
                  </div>
                  <div>{money(r.value)}</div>
                  {profit(r.gain)}
                </div>
              ))}
            </section>
          )}
          <section>
            <header>
              <h2>
                {t("持倉", "Holdings")}{" "}
                <small>
                  {list.length} {t("檔", "")}
                </small>
              </h2>
              <button
                className="primary"
                onClick={() => edit({ title: t("新增持倉", "Add position") })}
              >
                <Plus size={17} />
                {t("新增持倉", "Add position")}
              </button>
            </header>

            {list.map((h, i) => {
              const priced = marked.get(h);
              const quote = quotes[assetKey(h)];
              const display = priced && convert(priced, usd, rate);
              return (
                <div key={assetKey(h)}>
                  {h.m !== list[i - 1]?.m && (
                    <h3>
                      <i style={{ background: colors[h.m] }} />
                      {en ? labels[h.m] : markets[h.m]}
                    </h3>
                  )}
                  <div className="holding">
                    <header>
                      <b>{h.id}</b>
                      <small>
                        {priced
                          ? en && priced.synthetic
                            ? "Price based on initial cost"
                            : priced.name
                          : pending
                            ? t("讀取中…", "Loading…")
                            : t("無報價", "Unavailable")}
                      </small>
                      <b>
                        {display
                          ? money(display.value)
                          : priced
                            ? show(amount(priced.value, h.m !== 3))
                            : "—"}
                      </b>
                    </header>
                    <div className="wrap">
                      {priced
                        ? show(priced.price + " " + (h.m === 3 ? "TWD" : "USD"))
                        : "—"}{" "}
                      <span className={(priced?.day ?? 0) > 0 ? "up" : "down"}>
                        {priced ? percent(priced.day) : ""}
                      </span>
                      <span>
                        {show(
                          h.q +
                            (en
                              ? " × Cost "
                              : (h.m === 2 ? " 顆" : " 股") + " × 成本 ") +
                            h.cost,
                        )}
                      </span>
                    </div>
                    {quote && (
                      <small>
                        {quote.source} ·{" "}
                        {new Date(quote.time).toLocaleString(
                          en ? "en-GB" : "zh-TW",
                          {
                            timeZone: prefs.zone,
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: false,
                            timeZoneName: "short",
                          },
                        )}
                      </small>
                    )}
                    <div className="right">
                      {display ? profit(display.gain, display.pct) : "—"}
                    </div>
                    {sides.map((t) => {
                      const key = h.id + t,
                        a = validLevel(h.rules[t].price)
                          ? h.rules[t]
                          : undefined;
                      return (
                        <div className="alert" key={t}>
                          <button
                            onClick={() =>
                              edit({
                                title: (en ? "Edit " : "編輯 ") + h.id,
                                h,
                              })
                            }
                          >
                            <b>
                              {en ? (t === "停損" ? "Stop" : "Target") : t}{" "}
                              {a ? (
                                show((h.m === 3 ? "NT$" : "US$") + a.price)
                              ) : (
                                <span>{en ? "Not set" : "未設定"}</span>
                              )}
                            </b>
                            <small>
                              {a?.triggered ? (
                                <em>
                                  {en
                                    ? "Triggered · Off"
                                    : "已觸發・已自動關閉"}
                                </em>
                              ) : en ? (
                                a?.on ? (
                                  "Alert on"
                                ) : (
                                  "Alert off"
                                )
                              ) : (
                                "通知：" + (a?.on ? "開啟" : "關閉")
                              )}
                              {a && priced
                                ? (en ? " · " : "・距現價 ") +
                                  percent(
                                    (Number(clean(priced.price)) /
                                      Number(a.price) -
                                      1) *
                                      100,
                                  )
                                : ""}
                            </small>
                          </button>
                          <button
                            className="switch"
                            role="switch"
                            aria-label={
                              en
                                ? h.id +
                                  (t === "停損"
                                    ? " stop-loss alert"
                                    : " take-profit alert")
                                : key
                            }
                            disabled={!a}
                            aria-checked={!!a?.on}
                            onClick={() =>
                              a &&
                              update(
                                holdings.map((item) =>
                                  item !== h
                                    ? item
                                    : check({
                                        ...h,
                                        rules: {
                                          ...h.rules,
                                          [t]: { price: a.price, on: !a.on },
                                        },
                                      }),
                                ),
                              )
                            }
                          />
                        </div>
                      );
                    })}
                    <div className="actions">
                      <button
                        onClick={() =>
                          edit({ title: (en ? "Edit " : "編輯 ") + h.id, h })
                        }
                      >
                        {t("編輯", "Edit")}
                      </button>
                      <button
                        onClick={() =>
                          edit({
                            title: t("刪除持倉", "Delete position"),
                            h,
                            remove: true,
                          })
                        }
                      >
                        {t("刪除", "Delete")}
                      </button>
                    </div>
                    <History en={en} h={h} edit={edit} show={show} />
                  </div>
                </div>
              );
            })}
          </section>
        </>
      )}
      <p>
        {fresh
          ? t(
              "報價可能延遲，休市時顯示最近成交價。",
              "Prices may be delayed. Closed markets show the last trade.",
            )
          : t(
              "畫面預覽 · 模擬持倉重新整理後重設",
              "Preview · Positions reset on reload",
            )}
      </p>
      {fresh ? (
        <button className="pill return-login" onClick={logout}>
          {t("登出", "Sign out")}
        </button>
      ) : (
        <a className="pill return-login" href="?welcome">
          <ArrowLeft size={17} />
          {t("返回登入頁", "Back to sign-in")}
        </a>
      )}
      <div role="status" className="alert-confirmation">
        {confirmation?.map(({ dots, text }) => (
          <div key={dots.join()}>
            <span
              aria-hidden="true"
              className={
                dots.length > 1
                  ? "combined"
                  : dots[0] === "停利"
                    ? "up"
                    : "down"
              }
            />
            {text}
          </div>
        ))}
      </div>
      {action && (
        <Sheet suspended={!!inbox} en={en} title={action.title} close={dismiss}>
          {hidden && action.h ? (
            <p>
              {t(
                "請先在首頁顯示金額再操作。",
                "Show amounts on the home screen first.",
              )}
            </p>
          ) : action.h && (action.remove || action.index !== undefined) ? (
            <Trade
              en={en}
              h={action.h}
              index={action.index}
              remove={action.remove}
              save={save}
              close={dismiss}
            />
          ) : (
            <AssetForm
              h={action.h}
              market={m || visible[0]}
              prefs={prefs}
              exists={(market, id) =>
                holdings.some((h) => h.m === market && h.id === id)
              }
              save={save}
            />
          )}
        </Sheet>
      )}
    </main>
  );
  return (
    <>
      {home}
      {inbox}
    </>
  );
}
const params = new URLSearchParams(location.search);
async function entry() {
  if (params.has("languages")) return <LanguageCompare />;
  if (params.has("demo")) return <App />;
  if (params.has("install")) return <Install />;
  const user = await auth().catch(() => null);
  if (user) {
    // Browser timers overflow at about 24.8 days. Recheck in daily increments.
    let timer: number;
    const checkExpiry = () => {
      clearTimeout(timer);
      const remaining = user.expires * 1000 - Date.now();
      if (remaining <= 0)
        location.replace(
          params.has("inbox")
            ? "?welcome&inbox=" + encodeURIComponent(params.get("inbox") ?? "")
            : "?welcome",
        );
      else
        timer = window.setTimeout(checkExpiry, Math.min(remaining, 86400000));
    };
    window.addEventListener("pageshow", async (event) => {
      checkExpiry();
      if (!event.persisted) return;
      const restoredUser = await auth().catch(() => null);
      if (restoredUser?.id !== user.id) location.reload();
    });
    document.addEventListener("visibilitychange", checkExpiry);
    checkExpiry();
    return (await load()) ? <App fresh /> : <Setup />;
  }
  if (
    !params.has("welcome") &&
    !lanPair &&
    mobileBrowser &&
    localStorage.getItem("risklens.preview.web") !== "yes"
  )
    return <Install />;
  return <Welcome />;
}
const root = createRoot(document.getElementById("root")!);
entry()
  .then((view) => root.render(view))
  .catch(() =>
    root.render(
      <main className="settings">
        <p>無法讀取雲端資料，請重試。 Unable to load your portfolio.</p>
        <button className="primary" onClick={() => location.reload()}>
          重新載入 · Retry
        </button>
        <button onClick={logout}>登出 · Sign out</button>
      </main>,
    ),
  );
