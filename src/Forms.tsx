import { useState } from "react";
import Decimal from "decimal.js";
import { ChevronRight, Plus } from "lucide-react";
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
export function AssetForm({
  prefs,
  h,
  market,
  save,
  exists,
}: {
  h?: Asset;
  prefs: { risk: string; ratio: string; visible: number[] };
  market: number;
  save: (h: Asset) => void;
  exists: (s: string) => boolean;
}) {
  const [m, choose] = useState(h?.m || market || 1),
    [id, symbol] = useState(h?.id || ""),
    [q, quantity] = useState(clean(h?.q || "")),
    [cost, average] = useState(clean(h?.cost || "")),
    [auto, enable] = useState(!!h?.risk),
    [risk, percent] = useState(h?.risk || prefs.risk),
    [ratio, reward] = useState(h?.risk && h.ratio ? h.ratio : prefs.ratio),
    [rules, set] = useState(h?.rules || blank()),
    [error, warn] = useState("");
  const levels = auto ? calculateAlertLevels(cost, risk, ratio) : null;
  const prices = {
    停損: auto ? levels?.stop || "" : rules.停損.price,
    停利: auto ? levels?.target || "" : rules.停利.price,
  };
  function submit() {
    try {
      if (!h && exists(id)) throw Error("已有此代號，請從交易紀錄新增買入。");
      if (auto && !levels)
        throw Error(
          "請確認均價、風險百分比（大於 0 且小於 100）及風險報酬比。",
        );
      const next = blank();
      for (const t of sides) {
        const price = prices[t],
          rule = rules[t];

        if (price && !validLevel(price)) throw Error("點位必須大於 0。");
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
        throw Error("停損須低於停利。");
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
          {markets[m]} ・ {id}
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
                    {name}
                  </button>
                ),
            )}
          </nav>
          <label>
            代號（例如 {["", "MSFT、AAPL、NVDA", "BTC、ETH", "2330、2886"][m]}）
            <input
              required
              pattern="[A-Z0-9][A-Z0-9.\-]*"
              maxLength={15}
              value={id}
              onChange={(e) => symbol(e.target.value.trim().toUpperCase())}
            />
          </label>
        </>
      )}
      <div className="pair">
        <Field
          required
          label={"數量（" + (m === 2 ? "顆" : "股") + "）"}
          value={q}
          set={h ? undefined : quantity}
        />
        <Field
          required
          label={"平均成本（" + currency(m) + "）"}
          value={cost}
          set={h ? undefined : average}
        />
      </div>
      {h && (
        <small>
          數量與平均成本由交易紀錄計算，請在持倉下方展開「交易紀錄」調整。
        </small>
      )}
      <fieldset>
        <header>
          <div>
            <h2>風險報酬管理</h2>
            <small>
              依平均成本與風險百分比自動計算停損／停利，關閉時可手動填寫點位。
            </small>
          </div>
          <Toggle
            name="風險報酬管理"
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
                label="風險百分比（%）"
                value={risk}
                set={percent}
                placeholder="例如 5"
              />
              <Field
                required
                label="風險報酬比 1："
                value={ratio}
                set={reward}
              />
            </div>
            <small>調整交易後，點位會隨新均價重新計算。</small>
          </>
        )}
      </fieldset>
      <div className="pair">
        {sides.map((t, i) => (
          <Field
            key={t}
            label={t + "點（" + currency(m) + "）"}
            value={prices[t]}
            placeholder={auto ? "自動計算" : i ? "漲到通知我" : "跌到通知我"}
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
        <h2>觸及點位時通知我</h2>
        <small>
          填入有效的停損或停利點位後，才能開啟該項通知。此為本機預覽，不會發送推播。
        </small>
        {sides.map((t) => (
          <header key={t}>
            <b>
              {t}通知：
              <span>
                {!validLevel(prices[t])
                  ? "未設定"
                  : rules[t].on
                    ? "開啟"
                    : rules[t].triggered
                      ? "已觸發"
                      : "關閉"}
              </span>
            </b>
            <Toggle
              name={t + "通知"}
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
      <button className="primary">儲存</button>
    </form>
  );
}
export function History({
  h,
  edit,
  show,
}: {
  h: Asset;
  edit: (a: Action) => void;
  show: (s: string) => string;
}) {
  const last = h.entries.at(-1);
  return (
    <details>
      <summary>
        <b>交易紀錄（{h.entries.length} 筆）</b>
        <small>
          {last
            ? "最近：" +
              last.side +
              " " +
              show(last.quantity + " @ " + last.price)
            : "尚無交易"}
        </small>
        <ChevronRight size={16} />
      </summary>
      <div className="ledger">
        <table>
          <thead>
            <tr>
              {[
                "日期",
                "類型",
                "數量",
                "價格",
                "金額 (" + currency(h.m) + ")",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          {h.entries.map((e, index) => (
            <tbody key={index}>
              <tr>
                <td>{e.date || "日期未提供"}</td>
                <td className={e.side === "賣出" ? "down" : "up"}>{e.side}</td>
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
                      {e.side === "初始" ? "初始持倉（可補填日期）" : ""}
                    </small>
                    <button
                      onClick={() =>
                        edit({
                          title:
                            e.side === "初始" ? "編輯初始持倉" : "編輯交易",
                          h,
                          index,
                        })
                      }
                    >
                      編輯
                    </button>
                    <button
                      onClick={() =>
                        edit({ title: "刪除交易", h, index, remove: true })
                      }
                    >
                      刪除
                    </button>
                  </header>
                </td>
              </tr>
            </tbody>
          ))}
        </table>
        <footer>
          {["合計數量", "總成本", "平均成本"].map((label, i) => (
            <small key={label}>
              {label}
              <b>{show([h.q, fmt(h.basis), h.cost][i])}</b>
            </small>
          ))}
        </footer>
        <button
          className="pill"
          onClick={() =>
            edit({ title: "新增交易", h, index: h.entries.length })
          }
        >
          <Plus size={16} />
          新增交易
        </button>
      </div>
    </details>
  );
}
export function Trade({
  h,
  index,
  remove,
  save,
  close,
}: {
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
          save(replay(h, entries));
        } catch (e) {
          warn((e as Error).message);
        }
      }}
    >
      <div className="badge">
        {markets[h.m]} ・ {h.id}
      </div>
      {remove ? (
        <>
          <p>
            {original
              ? "確定刪除這筆" + original.side + "紀錄？將重新計算持倉及成本。"
              : "確定刪除 " + h.id + " 的持倉、交易紀錄與通知設定？"}
          </p>
          <button type="button" className="pill" onClick={close}>
            取消
          </button>
        </>
      ) : (
        <>
          {entry.side !== "初始" && (
            <nav>
              {(["買入", "賣出"] as const).map((side) => (
                <button
                  type="button"
                  key={side}
                  aria-pressed={entry.side === side}
                  onClick={() => set({ ...entry, side })}
                >
                  {side}
                </button>
              ))}
            </nav>
          )}
          <label>
            交易日期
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
              label="交易數量"
              value={entry.quantity}
              set={(quantity) => set({ ...entry, quantity })}
            />
            <Field
              required
              label={"價格（" + currency(h.m) + "）"}
              value={entry.price}
              set={(price) => set({ ...entry, price })}
            />
          </div>
          <small>
            現有數量 {h.q} ・ 平均成本 {h.cost}
          </small>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className={"primary " + (remove ? "danger" : "")}>
        {remove ? "確認刪除" : "儲存交易"}
      </button>
    </form>
  );
}
