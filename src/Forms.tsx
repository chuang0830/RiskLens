import { AssetPicker } from "./AssetPicker";
import { useState } from "react";
import Decimal from "decimal.js";
import { ChevronRight, Plus } from "lucide-react";
import { language, labels } from "./Preferences";
import { markets } from "./demo";
import { calculateAlertLevels } from "../shared/asset-alerts";
import {
  blank,
  validLevel,
  clean,
  fmt,
  replay,
  sides,
  type Asset,
  type Entry,
} from "./ledger";

export type Action = {
  title: string;
  h?: Asset;
  index?: number;
  remove?: boolean;
};
const currency = (m: number) => (m === 3 ? "TWD" : "USD");
function Toggle({
  name,
  disabled = false,
  on,
  change,
}: {
  name: string;
  disabled?: boolean;
  on: boolean;
  change: () => void;
}) {
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-label={name}
      disabled={disabled}
      aria-checked={on}
      onClick={change}
    />
  );
}
function Field({
  label,
  value,
  set,
  placeholder,
  required = false,
}: {
  label: string;
  value: string;
  set?: (v: string) => void;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        inputMode="decimal"
        maxLength={41}
        required={required}
        readOnly={!set}
        value={value}
        placeholder={placeholder}
        pattern="[0-9]+([.][0-9]{1,16})?"
        onChange={(e) => set?.(e.target.value)}
      />
    </label>
  );
}
type AssetFormProps = {
  h?: Asset;
  prefs: { en: boolean; risk: string; ratio: string; visible: number[] };
  market: number;
  save: (h: Asset) => void;
  exists: (market: number, s: string) => boolean;
};

export function AssetForm(props: AssetFormProps) {
  const [market, choose] = useState(props.h?.m || props.market || 1);
  return <AssetDraft key={market} {...props} market={market} choose={choose} />;
}

function AssetDraft({
  prefs,
  h,
  market: m,
  save,
  exists,
  choose,
}: AssetFormProps & { choose: (market: number) => void }) {
  const [id, symbol] = useState(h?.id || ""),
    [q, quantity] = useState(clean(h?.q || "")),
    [cost, average] = useState(clean(h?.cost || "")),
    [auto, enable] = useState(!!h?.risk),
    [risk, percent] = useState(h?.risk || prefs.risk),
    [ratio, reward] = useState(h?.risk && h.ratio ? h.ratio : prefs.ratio),
    [rules, set] = useState(h?.rules || blank()),
    [error, warn] = useState("");
  const { en } = prefs,
    tr = language(en);
  const sideLabel = (side: string) =>
    en ? (side === "停損" ? "Stop-loss" : "Take-profit") : side;
  const notification = (side: string) => sideLabel(side) + tr("通知", " alert");
  const levels = auto ? calculateAlertLevels(cost, risk, ratio) : null;
  const prices = {
    停損: auto ? levels?.stop || "" : rules.停損.price,
    停利: auto ? levels?.target || "" : rules.停利.price,
  };
  function submit() {
    try {
      if (!h && !/^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(id))
        throw Error(
          tr(
            "請選擇搜尋結果或輸入有效代號。",
            "Choose a result or enter a valid symbol.",
          ),
        );
      if (!h && exists(m, id))
        throw Error(
          tr(
            "已有此代號，請從交易紀錄新增買入。",
            "You already hold this symbol. Add a buy in Transactions.",
          ),
        );
      if (auto && !levels)
        throw Error(
          tr(
            "請確認均價、風險百分比（大於 0 且小於 100）及風險報酬比。",
            "Check your average cost and reward ratio. Risk must be greater than 0% and less than 100%.",
          ),
        );
      const next = blank();
      for (const t of sides) {
        const price = prices[t],
          rule = rules[t];

        if (price && !validLevel(price))
          throw Error(
            tr("點位必須大於 0。", "Alert prices must be greater than zero."),
          );
        next[t] = {
          price,
          on: rule.on && validLevel(price),
          triggered: rule.triggered && price === rule.price,
        };
      }
      if (
        prices.停損 &&
        prices.停利 &&
        new Decimal(prices.停損).gte(prices.停利)
      )
        throw Error(
          tr(
            "停損須低於停利。",
            "The stop-loss price must be below the take-profit price.",
          ),
        );
      const asset =
        h ||
        replay(
          {
            id,
            m,
            name: "模擬報價取初始均價",
            synthetic: true,
            price: cost,
            day: 0,
            q,
            cost,
            gain: 0,
            pct: 0,
            value: 0,
            entries: [],
            rules: blank(),
            basis: "0",
            risk: "",
            ratio,
          },
          [{ side: "初始", quantity: q, price: cost, date: "" }],
          en,
        );
      save({
        ...asset,
        rules: next,
        risk: auto ? risk : "",
        ratio: auto ? ratio : prefs.ratio,
      });
    } catch (e) {
      warn((e as Error).message);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {h ? (
        <div className="badge">
          {en ? labels[m] : markets[m]} ・ {id}
        </div>
      ) : (
        <>
          <nav>
            {markets.slice(1).map(
              (name, i) =>
                prefs.visible.includes(i + 1) && (
                  <button
                    type="button"
                    key={name}
                    aria-pressed={m === i + 1}
                    onClick={() => choose(i + 1)}
                  >
                    {en ? labels[i + 1] : name}
                  </button>
                ),
            )}
          </nav>
          <AssetPicker
            market={m}
            en={en}
            exists={(id) => exists(m, id)}
            select={symbol}
          />
        </>
      )}
      <div className="pair">
        <Field
          required
          label={
            en
              ? m === 2
                ? "Quantity (coins)"
                : "Quantity (shares)"
              : "數量（" + (m === 2 ? "顆" : "股") + "）"
          }
          value={q}
          set={h ? undefined : quantity}
        />
        <Field
          required
          label={
            en
              ? "Avg. cost (" + currency(m) + ")"
              : "平均成本（" + currency(m) + "）"
          }
          value={cost}
          set={h ? undefined : average}
        />
      </div>
      {h && (
        <small>
          {tr(
            "數量與平均成本由交易紀錄計算，請在持倉下方展開「交易紀錄」調整。",
            "Edit transactions to change your quantity or average cost.",
          )}
        </small>
      )}
      <fieldset>
        <header>
          <div>
            <h2>{tr("風險報酬管理", "Risk / reward")}</h2>
            <small>
              {tr(
                "依平均成本與風險百分比自動計算停損／停利，關閉時可手動填寫點位。",
                "Calculate both prices from your average cost and risk percentage. Turn off to enter prices manually.",
              )}
            </small>
          </div>
          <Toggle
            name={tr("風險報酬管理", "Risk / reward")}
            on={auto}
            change={() => {
              if (!auto) {
                percent(prefs.risk);
                reward(prefs.ratio);
              }
              enable(!auto);
            }}
          />
        </header>
        {auto && (
          <>
            <div className="pair">
              <Field
                required
                label={tr("風險百分比（%）", "Risk (%)")}
                value={risk}
                set={percent}
                placeholder={tr("例如 5", "e.g. 5")}
              />
              <Field
                required
                label={tr("風險報酬比 1：", "Reward (1 : x)")}
                value={ratio}
                set={reward}
              />
            </div>
            <small>
              {tr(
                "調整交易後，點位會隨新均價重新計算。",
                "Prices update when your average cost changes.",
              )}
            </small>
          </>
        )}
      </fieldset>
      <div className="pair">
        {sides.map((t, i) => (
          <Field
            key={t}
            label={
              en
                ? sideLabel(t) + " (" + currency(m) + ")"
                : t + "點（" + currency(m) + "）"
            }
            value={prices[t]}
            placeholder={
              auto
                ? tr("自動計算", "Automatic")
                : i
                  ? tr("漲到通知我", "Above")
                  : tr("跌到通知我", "Below")
            }
            set={
              auto
                ? undefined
                : (v) =>
                    set({
                      ...rules,
                      [t]: { price: v, on: validLevel(v) && rules[t].on },
                    })
            }
          />
        ))}
      </div>
      <fieldset>
        <h2>{tr("觸及點位時通知我", "Price alerts")}</h2>
        <small>
          {tr(
            "填入有效的停損或停利點位後，才能開啟該項通知。觸發後將自動關閉該項通知。",
            "Enter a valid price to enable each alert. Each alert switches off after it triggers.",
          )}
        </small>
        {sides.map((t) => (
          <header key={t}>
            <b>
              {notification(t)}
              {en ? ": " : "："}
              <span>
                {!validLevel(prices[t])
                  ? tr("未設定", "Not set")
                  : rules[t].on
                    ? tr("開啟", "On")
                    : rules[t].triggered
                      ? tr("已觸發", "Triggered")
                      : tr("關閉", "Off")}
              </span>
            </b>
            <Toggle
              name={notification(t)}
              disabled={!validLevel(prices[t])}
              on={validLevel(prices[t]) && rules[t].on}
              change={() =>
                set({ ...rules, [t]: { price: prices[t], on: !rules[t].on } })
              }
            />
          </header>
        ))}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <button className="primary">{tr("儲存", "Save")}</button>
    </form>
  );
}
const entryName = (side: Entry["side"], en: boolean) =>
  en ? { 初始: "Initial", 買入: "Buy", 賣出: "Sell" }[side] : side;
export function History({
  en,
  h,
  edit,
  show,
}: {
  en: boolean;
  h: Asset;
  edit: (a: Action) => void;
  show: (s: string) => string;
}) {
  const last = h.entries.at(-1);
  return (
    <details>
      <summary>
        <b>
          {en
            ? "Transactions (" + h.entries.length + ")"
            : "交易紀錄（" + h.entries.length + " 筆）"}
        </b>
        <small>
          {last
            ? (en ? "Latest: " : "最近：") +
              entryName(last.side, en) +
              " " +
              show(last.quantity + " @ " + last.price)
            : en
              ? "No transactions"
              : "尚無交易"}
        </small>
        <ChevronRight size={16} />
      </summary>
      <div className="ledger">
        <table>
          <thead>
            <tr>
              {(en
                ? [
                    "Date",
                    "Type",
                    "Qty",
                    "Price",
                    "Total (" + currency(h.m) + ")",
                  ]
                : [
                    "日期",
                    "類型",
                    "數量",
                    "價格",
                    "金額 (" + currency(h.m) + ")",
                  ]
              ).map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          {h.entries.map((e, index) => (
            <tbody key={index}>
              <tr>
                <td>{e.date || (en ? "No date" : "日期未提供")}</td>
                <td className={e.side === "賣出" ? "down" : "up"}>
                  {entryName(e.side, en)}
                </td>
                <td>{show(e.quantity)}</td>
                <td>{show(e.price)}</td>
                <td>
                  {show(fmt(new Decimal(e.quantity).mul(e.price).toFixed()))}
                </td>
              </tr>
              <tr>
                <td colSpan={5}>
                  <header>
                    <small>
                      {e.side === "初始"
                        ? en
                          ? "Initial position"
                          : "初始持倉（可補填日期）"
                        : ""}
                    </small>
                    <button
                      onClick={() =>
                        edit({
                          title:
                            e.side === "初始"
                              ? en
                                ? "Edit initial position"
                                : "編輯初始持倉"
                              : en
                                ? "Edit transaction"
                                : "編輯交易",
                          h,
                          index,
                        })
                      }
                    >
                      {en ? "Edit" : "編輯"}
                    </button>
                    <button
                      onClick={() =>
                        edit({
                          title: en ? "Delete transaction" : "刪除交易",
                          h,
                          index,
                          remove: true,
                        })
                      }
                    >
                      {en ? "Delete" : "刪除"}
                    </button>
                  </header>
                </td>
              </tr>
            </tbody>
          ))}
        </table>
        <footer>
          {(en
            ? ["Quantity", "Total cost", "Avg. cost"]
            : ["合計數量", "總成本", "平均成本"]
          ).map((label, i) => (
            <small key={label}>
              {label}
              <b>{show([h.q, fmt(h.basis), h.cost][i])}</b>
            </small>
          ))}
        </footer>
        <button
          className="pill"
          onClick={() =>
            edit({
              title: en ? "Add transaction" : "新增交易",
              h,
              index: h.entries.length,
            })
          }
        >
          <Plus size={16} />
          {en ? "Add transaction" : "新增交易"}
        </button>
      </div>
    </details>
  );
}
export function Trade({
  en,
  h,
  index,
  remove,
  save,
  close,
}: {
  en: boolean;
  h: Asset;
  index?: number;
  remove?: boolean;
  save: (h: Asset | null) => void;
  close: () => void;
}) {
  const original = index === undefined ? undefined : h.entries[index];
  const [entry, set] = useState<Entry>(
      original || {
        side: "買入",
        date: new Date().toLocaleDateString("sv-SE"),
        quantity: "",
        price: "",
      },
    ),
    [error, warn] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        try {
          if (index === undefined) return save(null);
          const entries = h.entries.slice();
          if (remove) entries.splice(index, 1);
          else entries[index] = entry;
          save(replay(h, entries, en));
        } catch (e) {
          warn((e as Error).message);
        }
      }}
    >
      <div className="badge">
        {en ? labels[h.m] : markets[h.m]} ・ {h.id}
      </div>
      {remove ? (
        <>
          <p>
            {en
              ? original
                ? "Delete this transaction and recalculate your position and cost?"
                : "Delete " + h.id + ", its transactions and alerts?"
              : original
                ? "確定刪除這筆" +
                  original.side +
                  "紀錄？將重新計算持倉及成本。"
                : "確定刪除 " + h.id + " 的持倉、交易紀錄與通知設定？"}
          </p>
          <button type="button" className="pill" onClick={close}>
            {en ? "Cancel" : "取消"}
          </button>
        </>
      ) : (
        <>
          {entry.side !== "初始" && (
            <nav>
              {(["買入", "賣出"] as const).map((side) => (
                <button
                  type="button"
                  key={entryName(side, en)}
                  aria-pressed={entry.side === side}
                  onClick={() => set({ ...entry, side })}
                >
                  {entryName(side, en)}
                </button>
              ))}
            </nav>
          )}
          <label>
            {en ? "Trade date" : "交易日期"}
            <input
              type="date"
              required={entry.side !== "初始"}
              value={entry.date}
              onChange={(e) => set({ ...entry, date: e.target.value })}
            />
          </label>
          <div className="pair">
            <Field
              required
              label={en ? "Quantity" : "交易數量"}
              value={entry.quantity}
              set={(quantity) => set({ ...entry, quantity })}
            />
            <Field
              required
              label={
                en
                  ? "Price (" + currency(h.m) + ")"
                  : "價格（" + currency(h.m) + "）"
              }
              value={entry.price}
              set={(price) => set({ ...entry, price })}
            />
          </div>
          <small>
            {en ? "Quantity" : "現有數量"} {h.q} ・{" "}
            {en ? "Avg. cost" : "平均成本"} {h.cost}
          </small>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className={"primary " + (remove ? "danger" : "")}>
        {en
          ? remove
            ? "Confirm deletion"
            : "Save transaction"
          : remove
            ? "確認刪除"
            : "儲存交易"}
      </button>
    </form>
  );
}
