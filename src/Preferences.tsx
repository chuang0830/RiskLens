import { lanPair, Pairing } from "./Pairing";
import { articleLanguage } from "../shared/news-language";
import { NewsRefresh } from "./NewsRefresh";
import { Subscriptions, type SubscriptionProps } from "./Subscriptions";
import { pushApi, type NewsRecord, type PriceEvent } from "./push";
import { portfolio, savePrefs, logout } from "./storage";
import { account, accountKey } from "./auth";
import { PushGuide } from "./PushGuide";
import { ZonePicker } from "./ZonePicker";
import { Digest, local, zoneName, schedule } from "./Digest";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  ArrowLeft,
  Bell,
  UserRound,
  SlidersHorizontal,
  Globe,
  ShieldCheck,
  Check,
} from "lucide-react";
import { markets } from "./demo";
const defaults = {
  en: false,
  base: "TWD",
  visible: [1, 2, 3],
  theme: "dark",
  green: false,
  hidden: false,
  news: true,
  followDevice: false,
  zone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Taipei",
  crypto: "tw",
  daily: "08:30",
  risk: "5",
  ratio: "3",
};
export type Prefs = typeof defaults;
const demoKey = "risklens.preview.preferences.v1";

export function usePreferences() {
  const key = account ? accountKey("preferences") : demoKey;
  const [prefs, set] = useState<Prefs>(() => {
    try {
      if (account && portfolio?.prefs)
        return { ...defaults, ...portfolio.prefs };
      const saved = JSON.parse(localStorage.getItem(key) || "{}");
      if (account && !localStorage.getItem(key))
        saved.en =
          JSON.parse(localStorage.getItem(demoKey) || "{}").en ?? defaults.en;
      return { ...defaults, ...saved };
    } catch {
      return defaults;
    }
  });
  const detect = () =>
    Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Taipei";
  const [device, setDevice] = useState(detect);
  useEffect(() => {
    const root = document.documentElement;
    root.lang = prefs.en ? "en" : "zh-Hant";
    root.dataset.theme = prefs.theme;
    root.classList.toggle("green", prefs.green);
    if (account && portfolio) {
      savePrefs(
        prefs.followDevice ? { ...prefs, zone: device } : prefs,
        portfolio.completed ||
          (!portfolio.prefs &&
            localStorage.getItem(accountKey("completed")) === "yes"),
      );
      return;
    }
    try {
      localStorage.setItem(key, JSON.stringify(prefs));
    } catch {
      /* In-memory preferences still work without storage. */
    }
  }, [prefs, device]);
  useEffect(() => {
    const sync = () => setDevice(detect());
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  return {
    prefs: prefs.followDevice ? { ...prefs, zone: device } : prefs,
    patch: (v: Partial<Prefs>) => set((old) => ({ ...old, ...v })),
  };
}
export const language = (en: boolean) => (zh: string, english: string) =>
  en ? english : zh;
export const labels = ["All", "US", "Crypto", "TW"];
function Top({
  children,
  title,
  back,
  en,
}: {
  children?: ReactNode;
  title: string;
  back: () => void;
  en: boolean;
}) {
  return (
    <header className="subhead">
      <button className="pill" onClick={back}>
        <ArrowLeft size={17} />
        {en ? "Back" : "返回"}
      </button>
      <h1>{title}</h1>
      {children}
    </header>
  );
}
function Row({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="pref">
      <b>{title}</b>
      {children}
    </div>
  );
}
function Switch({
  title,
  on,
  change,
}: {
  title: string;
  on: boolean;
  change: () => void;
}) {
  return (
    <Row title={title}>
      <button
        role="switch"
        aria-checked={on}
        aria-label={title}
        className="switch"
        onClick={change}
      />
    </Row>
  );
}
export function Preferences({
  prefs: p,
  patch,
  back,
  test,
}: { back: () => void; test: () => void } & ReturnType<typeof usePreferences>) {
  const t = language(p.en);
  const [risk, setRisk] = useState(p.risk),
    [ratio, setRatio] = useState(p.ratio),
    [sent, send] = useState("");
  async function testDevice() {
    if (!account) {
      test();
      send("preview");
      return;
    }
    send("busy");
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      if (
        !sub ||
        Notification.permission !== "granted" ||
        localStorage.getItem("risklens.pushOwner") !== account.id
      ) {
        send("expired");
        return;
      }
      const result = await pushApi("POST", sub, p.en);
      send(result.status || "unknown");
      if (result.status === "sent") test();
    } catch {
      send("unknown");
    }
  }
  const messages: Record<string, string> = {
    busy: t("正在發送…", "Sending…"),
    sent: t(
      "推播服務已接受，請查看這台裝置的通知。",
      "Push service accepted the request. Check this device’s notifications.",
    ),
    expired: t(
      "請先在上方開啟這台裝置的手機推播。若已開啟，請關閉後重新開啟。",
      "Enable push above. If already enabled, turn it off and back on.",
    ),
    limited: t(
      "每 30 秒可測試一次，請稍後再試。",
      "Please wait 30 seconds between tests.",
    ),
    rejected: t(
      "推播服務拒絕了請求，請重新開啟推播後再試。",
      "Push request rejected. Re-enable notifications and retry.",
    ),
    preview: t(
      "已加入通知中心，未發送手機推播。",
      "Added to inbox. No device push sent.",
    ),
  };
  const valid =
    +risk > 0 &&
    +risk < 100 &&
    +ratio > 0 &&
    [risk, ratio].every((n) => /^\d{1,24}(\.\d{1,16})?$/.test(n));
  return (
    <main className="settings">
      <Top title={t("設定", "Settings")} en={p.en} back={back} />
      <div className="profile">
        <UserRound size={24} />
        <div>
          <h2>{account ? "Google" : t("預覽帳號", "Preview account")}</h2>
          <small>
            {account?.email ??
              t("尚未連結 Google 帳號", "Google account not connected")}
          </small>
          {account && <button onClick={logout}>{t("登出", "Sign out")}</button>}
        </div>
      </div>
      {import.meta.env.DEV && account && !lanPair && (
        <article style={{ marginTop: "24px" }}>
          <Pairing en={p.en} />
        </article>
      )}
      <h3>
        <Globe />
        {t("一般", "General")}
      </h3>
      <article>
        <Basics prefs={p} patch={patch} />
      </article>
      <h3>
        <SlidersHorizontal />
        {t("顯示偏好", "Display")}
      </h3>
      <article>
        <Row title={t("外觀", "Theme")}>
          <select
            aria-label={t("外觀", "Theme")}
            value={p.theme}
            onChange={(e) => patch({ theme: e.target.value })}
          >
            <option value="dark">{t("深色", "Dark")}</option>
            <option value="light">{t("淺色", "Light")}</option>
            <option value="auto">{t("跟隨系統", "System")}</option>
          </select>
        </Row>
        <Colors prefs={p} patch={patch} />
        <Switch
          title={t("隱藏資產金額", "Hide amounts")}
          on={p.hidden}
          change={() => patch({ hidden: !p.hidden })}
        />
      </article>
      <h3>
        <Bell />
        {t("通知設定", "Notifications")}
      </h3>
      <article>
        <PushGuide en={p.en} />
        <News prefs={p} patch={patch} />
        <Zone prefs={p} patch={patch} />
        {p.news && (
          <div className="schedule">
            <b>
              {t("盤前新聞 · ", "Pre-market · ")}
              {zoneName(p.zone, p.en)}
            </b>
            <Row title={t("台股", "Taiwan")}>
              <time>
                {local("2026-07-15T00:30Z", p.zone).time !==
                  local("2026-12-16T00:30Z", p.zone).time &&
                  local("2026-07-15T00:30Z", p.zone).time + " ／ "}
                {local("2026-12-16T00:30Z", p.zone).time}
              </time>
            </Row>
            <Row title={t("美股", "US")}>
              <time>
                {t("夏令", "DST")} {schedule(p.zone, true)} ／{" "}
                {t("冬令", "Standard")} {schedule(p.zone, false)}
              </time>
            </Row>
            <small>
              {t(
                "各市場交易日開盤前 30 分鐘。以上為所選時區的 7 月與 12 月範例。",
                "30 minutes before each trading session. July and December examples in your time zone.",
              )}
            </small>
            <Row title={t("加密貨幣", "Crypto")}>
              <select
                aria-label={t("加密貨幣排程", "Crypto schedule")}
                value={p.crypto}
                onChange={(e) => patch({ crypto: e.target.value })}
              >
                <option value="tw">{t("跟台股一起", "With Taiwan")}</option>
                <option value="us">{t("跟美股一起", "With US")}</option>
                <option value="daily">{t("每日固定時間", "Daily")}</option>
              </select>
            </Row>
            {p.crypto === "daily" ? (
              <>
                <Row title={t("每日時間", "Daily time")}>
                  <input
                    type="time"
                    aria-label={t("每日時間", "Daily time")}
                    value={p.daily}
                    onChange={(e) => {
                      if (e.target.value) patch({ daily: e.target.value });
                    }}
                  />
                </Row>
                <small className="daily-preview">
                  {p.en
                    ? "Every day at " + p.daily + " · " + zoneName(p.zone, true)
                    : "每天依" +
                      zoneName(p.zone, false) +
                      " " +
                      p.daily +
                      " 發送加密摘要，含週末及休市日。"}
                </small>
              </>
            ) : (
              <small>
                {t(
                  "依所選市場的交易日和時間另發一則加密摘要。",
                  "A separate crypto digest follows the selected market’s trading days and time.",
                )}
              </small>
            )}
          </div>
        )}
        {import.meta.env.DEV && p.news && (
          <NewsRefresh en={p.en} received={test} />
        )}
        <Row title={t("測試通知", "Test notification")}>
          <button
            className="pill"
            disabled={sent === "busy"}
            onClick={testDevice}
          >
            {account
              ? t("發送測試推播", "Send test push")
              : t("送到通知中心", "Send to inbox")}
          </button>
        </Row>
        <small role="status">
          {sent
            ? (messages[sent] ??
              t(
                "無法確認發送結果，請稍後再試。",
                "Unable to confirm. Try again later.",
              ))
            : account
              ? t(
                  "僅發送到這台裝置，不會變更持倉提醒。",
                  "Only this device will be notified. Price alerts stay unchanged.",
                )
              : t(
                  "僅供本機預覽，既有通知紀錄會保留。",
                  "Local preview only. Existing records are retained.",
                )}
        </small>
      </article>
      <h3>
        <ShieldCheck />
        {t("風險管理", "Risk management")}
      </h3>
      <article>
        <Row title={t("預設風險百分比 (%)", "Default risk (%)")}>
          <input
            aria-label="Risk %"
            inputMode="decimal"
            value={risk}
            onChange={(e) => {
              setRisk(e.target.value);
            }}
          />
        </Row>
        <Row title={t("預設風險報酬比 1：", "Reward per unit of risk")}>
          <input
            aria-label="Reward ratio"
            inputMode="decimal"
            value={ratio}
            onChange={(e) => setRatio(e.target.value)}
          />
        </Row>
        <small>
          {valid
            ? t(
                "每次打開風險報酬管理開關時，會重新帶入這兩個預設值。",
                "These defaults are applied each time you turn on risk management.",
              )
            : t(
                "風險須介於 0 和 100 之間，報酬比須大於 0。",
                "Risk must be between 0 and 100. Ratio must be positive.",
              )}
        </small>
        <button
          className="primary"
          disabled={!valid || (risk === p.risk && ratio === p.ratio)}
          onClick={() => patch({ risk, ratio })}
        >
          {risk === p.risk && ratio === p.ratio
            ? t("已儲存", "Saved")
            : t("儲存預設值", "Save defaults")}
        </button>
      </article>
      <p>
        RiskLens v{import.meta.env.APP_VERSION} ·{" "}
        {account
          ? t("登入有效期為 30 天", "Signed in for 30 days")
          : t("偏好設定儲存於此瀏覽器", "Preferences saved in this browser")}
      </p>
    </main>
  );
}
export function Inbox({
  subscriptions,
  demo = true,
  zone,
  back,
  en,
  hidden,
  tests,
  eventId,
  refreshInbox,
  mark,
}: {
  back: () => void;
  en: boolean;
  hidden: boolean;
  zone: string;
  subscriptions: SubscriptionProps;
  demo?: boolean;
  tests: string[];
  eventId: string | null;
  refreshInbox: number;
  mark: (read: boolean) => void;
}) {
  const [filter, choose] = useState(0),
    t = language(en);
  const names = [
    t("全部", "All"),
    t("系統訊息", "System"),
    t("個股訊息", "Markets"),
  ];
  function triggered(
    symbol: string,
    kind: "target" | "stop",
    price: string,
    iso: string,
    id?: string,
    observed?: string,
  ) {
    const target = kind === "target";
    const side = target ? t("停利", "take-profit") : t("停損", "stop-loss");
    const other = target ? t("停損", "stop-loss") : t("停利", "take-profit");
    const amount = hidden ? "" : " " + price;
    return {
      iso,
      id,
      observed,
      kind,
      type: 1,
      symbol,
      side,
      other,
      price,
      title: t(
        symbol + " " + side + "通知已觸發・已自動關閉",
        symbol + " " + side + " alert triggered · Automatically disabled",
      ),
      body: t(
        symbol +
          " 已達" +
          side +
          "點" +
          amount +
          "，" +
          side +
          "通知已自動關閉，" +
          other +
          "通知不受影響。",
        symbol +
          " reached its " +
          side +
          " level" +
          amount +
          ". The " +
          side +
          " alert is now off. Your " +
          other +
          " alert is unchanged.",
      ),
    };
  }
  const [digests, setDigests] = useState<NewsRecord[]>([]);
  const [testTime, setTestTime] = useState<number>();
  const [events, setEvents] = useState<PriceEvent[]>([]);
  const [error, setError] = useState(false);
  const [missing, setMissing] = useState(false);
  const opened = useRef(false);
  useEffect(() => {
    if (demo) return;
    let active = true;
    let timer: number | undefined;
    const loadInbox = (retry: boolean) =>
      pushApi()
        .then(async (data) => {
          if (!active) return;
          const absent =
            !!eventId &&
            !opened.current &&
            ![...data.events, ...(data.digests ?? [])].some(
              (item) => item.id === eventId,
            ) &&
            "test-" + data.testTime !== eventId;
          if (absent && retry) {
            timer = window.setTimeout(() => loadInbox(false), 750);
            return;
          }
          setMissing(absent);
          setError(false);
          setEvents(data.events);
          setTestTime(data.testTime);
          setDigests(data.digests ?? []);
          const ids = [...data.events, ...(data.digests ?? [])]
            .filter((e) => e.id && e.readAt === null)
            .map((e) => e.id);
          for (
            let i = 0;
            i < ids.length || (i === 0 && data.testUnread);
            i += 100
          ) {
            await pushApi("PATCH", undefined, undefined, {
              ids: ids.slice(i, i + 100),
              testTime: i === 0 && data.testUnread ? data.testTime : undefined,
            });
          }
          if (active) mark(true);
        })
        .catch(() => {
          if (active) setError(true);
        });
    void loadInbox(true);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [demo, refreshInbox, mark, eventId]);
  const feed = [
    ...(demo ? tests : testTime ? [new Date(testTime).toISOString()] : []).map(
      (time) => ({
        iso: time,
        id: "test-" + Date.parse(time),
        kind: "test" as const,
        type: 1,
        title: t("測試通知", "Test notification"),
        body: !demo
          ? t(
              "推播服務已接受測試通知。",
              "Push service accepted the test notification.",
            )
          : t(
              "這是本機測試訊息，未發送手機推播。",
              "Local test only. No push sent.",
            ),
      }),
    ),
    ...(demo
      ? [3, 2, 1].map((market) => ({
          market,
          id: "demo-" + market,
          batch: null,
          time: Date.parse(
            market === 1 ? "2026-12-15T14:00Z" : "2026-12-16T00:30Z",
          ),
          preview: "",
        }))
      : digests
    ).map(({ market, id, time, preview, batch }) => ({
      batch,
      id,
      market,
      iso: new Date(time).toISOString(),
      kind: "news" as const,
      type: 2,
      title: batch
        ? (en
            ? ["", "US stock news", "Crypto news", "Taiwan stock news"]
            : ["", "美股訂閱新聞", "加密貨幣訂閱新聞", "台股訂閱新聞"])[market]
        : [
            "",
            t("美股開盤前個股訊息", "US premarket news"),
            t("加密貨幣每日訊息", "Daily crypto news"),
            t("台股開盤前個股訊息", "Taiwan premarket news"),
          ][market],
      body: !demo
        ? articleLanguage({ title: preview }) === (en ? "en" : "zh")
          ? preview
          : t("查看新聞紀錄", "View news digest")
        : [
            "",
            t(
              "MSFT 雲端業務成長，AAPL 即將公布財報。",
              "MSFT cloud growth and upcoming AAPL results.",
            ),
            t(
              "BTC 現貨 ETF 資金淨流出。",
              "BTC spot ETFs recorded net outflows.",
            ),
            t(
              "2330 擴充先進製程產能，2886 暫無重大新聞。",
              "2330 expands capacity. No major news for 2886.",
            ),
          ][market],
    })),
    triggered("AAPL", "target", "US$222.00", "2026-12-15T15:13Z"),
    triggered("AAPL", "stop", "US$195.00", "2026-12-15T14:54Z"),
  ]
    .filter((r) => demo || r.kind === "test" || r.kind === "news")
    .concat(
      events.map((e) =>
        triggered(
          e.symbol,
          e.side,
          (e.currency === "TWD" ? "NT$" : "US$") + e.level,
          new Date(e.time).toISOString(),
          e.id,
          e.observed
            ? (e.currency === "TWD" ? "NT$" : "US$") + e.observed
            : undefined,
        ),
      ),
    )
    .map((r) => ({ ...r, ...local(r.iso, zone) }))
    .sort((a, b) => Date.parse(b.iso) - Date.parse(a.iso));
  const [editing, setEditing] = useState(false);
  const [active, setActive] = useState<(typeof feed)[number]>();
  useEffect(() => {
    if (!eventId || opened.current) return;
    const found = feed.find((item) => "id" in item && item.id === eventId);
    if (found) {
      opened.current = true;
      setActive(found);
    }
  }, [eventId, feed]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [active, editing]);
  const now = new Date(),
    today = local(now.toISOString(), zone).date;
  const prior = new Date(today + "T00:00Z");
  prior.setUTCDate(prior.getUTCDate() - 1);
  const label = (day: string) =>
    day === today
      ? t("今天", "Today")
      : day === prior.toISOString().slice(0, 10)
        ? t("昨天", "Yesterday")
        : day;
  if (editing)
    return (
      <main className="inbox">
        <Top
          title={t("個股訂閱", "Subscriptions")}
          en={en}
          back={() => setEditing(false)}
        />
        <Subscriptions {...subscriptions} demo={demo} en={en} />
      </main>
    );
  if (active) {
    const a = active;
    return (
      <main className="inbox detail">
        <Top
          title={t("推播內容", "Notification details")}
          back={() => setActive(undefined)}
          en={en}
        />
        {a.kind === "news" && (
          <nav>
            {[3, 2, 1]
              .map((m) =>
                m === a.market
                  ? a
                  : feed.find(
                      (row) =>
                        row.kind === "news" &&
                        (demo ||
                          (a.batch
                            ? row.batch === a.batch
                            : !row.batch && row.date === a.date)) &&
                        row.market === m,
                    ),
              )
              .map(
                (item) =>
                  item?.kind === "news" && (
                    <button
                      key={item.market}
                      aria-pressed={a.market === item.market}
                      onClick={() => setActive(item)}
                    >
                      {en
                        ? labels[item.market]
                        : item.market === 2
                          ? "加密"
                          : markets[item.market]}
                    </button>
                  ),
              )}
          </nav>
        )}
        <div className={"meta kind" + a.type}>
          <b>{names[a.type]}</b>
          <time>
            {label(a.date)} {a.time}
          </time>
          （{zoneName(zone, en)}）
        </div>
        <h1>{a.title}</h1>
        {a.kind === "news" ? (
          <Digest
            key={a.id}
            digestId={demo ? undefined : a.id}
            market={a.market}
            iso={a.iso}
            zone={zone}
            en={en}
            hidden={hidden}
          />
        ) : (
          <article>
            {!("side" in a) ? (
              a.body
            ) : (
              <>
                {t("標的：", "Symbol · ")}
                {a.symbol}
                <br />
                {t(
                  a.side + "通知：已觸發（已自動關閉）",
                  "Triggered · " + a.side + " alert automatically disabled",
                )}
                <br />
                {a.side}
                {t("點 ", " level ")}
                {hidden ? "••••" : a.price}
                {a.observed && (
                  <>
                    <br />
                    {t("觸發價 ", "Trigger price ")}
                    {hidden ? "••••" : a.observed}
                  </>
                )}
                <br />
                {t("時間：", "Time ")}
                <time>
                  {a.date} {a.time}
                </time>
                （{zoneName(zone, en)}）<br />
                {t(
                  a.side +
                    "通知已自動關閉，不會重複提醒，" +
                    a.other +
                    "通知不受影響。若要再啟用，請手動打開" +
                    a.side +
                    "開關或調整點位。",
                  "Your " +
                    a.other +
                    " alert is unchanged. Turn the " +
                    a.side +
                    " alert back on or edit its level to enable it again.",
                )}
              </>
            )}
          </article>
        )}
      </main>
    );
  }
  return (
    <main className="inbox">
      <Top title={t("推播紀錄", "Notifications")} back={back} en={en}>
        <button className="pill subscribe" onClick={() => setEditing(true)}>
          {t("個股訂閱", "Subscribe")}
        </button>
      </Top>
      <nav>
        {names.map((name, i) => (
          <button
            key={name}
            aria-pressed={i === filter}
            onClick={() => choose(i)}
          >
            {name}
          </button>
        ))}
      </nav>
      {eventId && !opened.current && !error ? (
        <p role="status">
          {missing
            ? t(
                "找不到這則通知，請查看其他紀錄。",
                "This notification is no longer available.",
              )
            : t("載入通知中…", "Loading notification…")}
        </p>
      ) : (
        !feed.some((r) => !filter || r.type === filter) && (
          <p>
            {error
              ? t("無法載入通知紀錄", "Unable to load notifications")
              : t("目前沒有通知", "No notifications yet")}
          </p>
        )
      )}
      {Array.from(new Set(feed.map((r) => r.date))).map((day) => {
        const rows = feed.filter(
          (r) => r.date === day && (!filter || r.type === filter),
        );
        return rows.length ? (
          <section key={day}>
            <div className="stamp">{label(day)}</div>
            {rows.map((r, j) => (
              <div className={"notice kind" + r.type} key={j}>
                <b>{names[r.type][0]}</b>
                <article className="message">
                  <header>
                    <b>{names[r.type]}</b>
                    <time>{r.time}</time>
                  </header>
                  <h2>
                    <button onClick={() => setActive(r)}>{r.title}</button>
                  </h2>
                  {r.body}
                </article>
              </div>
            ))}
          </section>
        ) : null;
      })}
    </main>
  );
}

export function Basics({ prefs: p, patch }: ReturnType<typeof usePreferences>) {
  const t = language(p.en);
  return (
    <>
      {" "}
      <Row title={t("語言", "Language")}>
        <select
          aria-label={t("語言", "Language")}
          value={p.en ? "en" : "zh"}
          onChange={(e) => patch({ en: e.target.value === "en" })}
        >
          <option value="zh">繁體中文</option>
          <option value="en">English</option>
        </select>
      </Row>
      <Row title={t("主要貨幣", "Currency")}>
        <select
          aria-label={t("主要貨幣", "Currency")}
          value={p.base}
          onChange={(e) => patch({ base: e.target.value })}
        >
          <option>TWD</option>
          <option>USD</option>
        </select>
      </Row>
      <div className="choices">
        <b>{t("投資市場", "Markets")}</b>
        <div>
          {p.visible.length === 0
            ? null
            : markets.slice(1).map((name, i) => {
                const m = i + 1,
                  on = p.visible.includes(m);
                return (
                  <button
                    key={m}
                    aria-pressed={on}
                    disabled={on && p.visible.length === 1}
                    onClick={() =>
                      patch({
                        visible: on
                          ? p.visible.filter((n) => n !== m)
                          : [...p.visible, m].sort(),
                      })
                    }
                  >
                    {on && <Check size={14} />}
                    {p.en ? labels[m] : name}
                  </button>
                );
              })}
        </div>
        <small>
          {t(
            "至少保留一個市場。隱藏市場不會刪除持倉，總資產仍包含所有市場。",
            "Keep at least one tab. Hidden markets still count toward total assets.",
          )}
        </small>
      </div>
    </>
  );
}

export function Colors({ prefs: p, patch }: ReturnType<typeof usePreferences>) {
  const t = language(p.en);
  return (
    <>
      {" "}
      <Row title={t("漲跌顏色", "Price colors")}>
        <button className="colors" onClick={() => patch({ green: !p.green })}>
          <span className="up">▲ {t("漲", "Up")}</span>
          <span className="down">▼ {t("跌", "Down")}</span> ⇄
        </button>
      </Row>
    </>
  );
}

export function Zone({ prefs: p, patch }: ReturnType<typeof usePreferences>) {
  const t = language(p.en);
  return (
    <>
      {" "}
      <Row title={t("時區模式", "Time zone mode")}>
        <select
          aria-label={t("時區模式", "Time zone mode")}
          value={p.followDevice ? "device" : "fixed"}
          onChange={(e) => patch({ followDevice: e.target.value === "device" })}
        >
          <option value="fixed">{t("固定時區", "Fixed")}</option>
          <option value="device">{t("跟隨裝置", "Follow device")}</option>
        </select>
      </Row>
      <Row title={t("通知時區", "Time zone")}>
        <ZonePicker
          value={p.zone}
          en={p.en}
          disabled={p.followDevice}
          change={(zone) => patch({ zone })}
        />
      </Row>
      <small>
        {p.followDevice
          ? t(
              "回到 App 時會更新裝置時區，每日摘要隨當地時間調整。",
              "Daily digests follow the device time zone when you return to the app.",
            )
          : t(
              "旅行時仍依所選時區顯示通知紀錄與安排每日摘要。",
              "Travel does not change the selected time zone for history or daily digests.",
            )}
      </small>
    </>
  );
}

export function News({ prefs: p, patch }: ReturnType<typeof usePreferences>) {
  const t = language(p.en);
  return (
    <>
      {" "}
      <Switch
        title={t("個股訊息", "Market updates")}
        on={p.news}
        change={() => patch({ news: !p.news })}
      />
    </>
  );
}
