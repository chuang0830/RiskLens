import { useState, useRef } from "react";
import { Check, X } from "lucide-react";
import { zones, zoneName } from "./Digest";
const aliases: Record<string, string> = {
  "Asia/Taipei": "台灣 臺灣 臺北 Taiwan",
  "Asia/Tokyo": "日本 Japan",
  "Asia/Shanghai": "上海 北京 中國 Beijing China",
  "Asia/Hong_Kong": "香港",
  "Asia/Singapore": "新加坡",
  "Asia/Seoul": "首爾 韓國",
  "Asia/Bangkok": "曼谷 泰國",
  "Asia/Kuala_Lumpur": "吉隆坡 馬來西亞",
  "Asia/Manila": "馬尼拉 菲律賓",
  "Asia/Dubai": "杜拜 迪拜",
  "Asia/Calcutta": "加爾各答 印度 新德里 Kolkata",
  "Asia/Kolkata": "加爾各答 印度 新德里 Calcutta",
  "Asia/Saigon": "越南 胡志明市 Ho Chi Minh",
  "Asia/Ho_Chi_Minh": "越南 胡志明市 Saigon",
  "Europe/Paris": "巴黎 法國",
  "Europe/London": "倫敦 英國",
  "Europe/Berlin": "柏林 德國",
  "Europe/Madrid": "馬德里 西班牙",
  "Europe/Rome": "羅馬 義大利",
  "Europe/Amsterdam": "阿姆斯特丹 荷蘭",
  "America/Chicago": "芝加哥 美國",
  "America/New_York": "紐約 美國",
  "America/Los_Angeles": "洛杉磯 美國 舊金山 西雅圖",
  "America/Toronto": "多倫多 加拿大",
  "America/Vancouver": "溫哥華 加拿大",
  "Australia/Sydney": "雪梨 悉尼 澳洲",
  "Pacific/Auckland": "奧克蘭 紐西蘭",
};
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\s_]/g, "")
    .replace(/gmt/g, "utc")
    .replace(/:00/g, "")
    .replace(/([+-])0(\d)/g, "$1$2");
function options(value: string, en: boolean) {
  const now = new Date();
  const ids = Array.from(
    new Set([value, ...zones, ...(Intl.supportedValuesOf?.("timeZone") ?? [])]),
  );
  return ids.map((id) => {
    const offset = new Intl.DateTimeFormat("en", {
      timeZone: id,
      timeZoneName: "shortOffset",
    })
      .formatToParts(now)
      .find((p) => p.type === "timeZoneName")!
      .value.replace("GMT", "UTC");
    const zh = new Intl.DateTimeFormat("zh-TW", {
      timeZone: id,
      timeZoneName: "shortGeneric",
    })
      .formatToParts(now)
      .find((p) => p.type === "timeZoneName")!.value;
    const label = zoneName(id, en);
    return {
      id,
      label,
      offset,
      search: normalize(
        [
          id,
          label,
          zoneName(id, false),
          zh,
          aliases[id],
          offset === "UTC" ? "UTC+0" : offset,
        ].join("|"),
      ),
    };
  });
}
export function ZonePicker({
  value,
  disabled,
  en,
  change,
}: {
  value: string;
  disabled: boolean;
  en: boolean;
  change: (zone: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, set] = useState<ReturnType<typeof options>>([]),
    [query, search] = useState("");
  const results = items.filter((r) => r.search.includes(normalize(query)));
  const title = en ? "Time zone" : "通知時區";
  return (
    <>
      <button
        className="zoneButton"
        disabled={disabled}
        aria-label={title}
        aria-haspopup="dialog"
        onClick={() => {
          search("");
          set(options(value, en));
          dialog.current?.showModal();
          dialog.current?.querySelector("input")?.focus();
        }}
      >
        {zoneName(value, en)} {disabled ? "" : "⌄"}
      </button>
      <dialog className="zones" ref={dialog} aria-label={title}>
        <article>
          <header>
            <h2>{title}</h2>
            <button
              aria-label={en ? "Close" : "關閉"}
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </header>
          <input
            type="search"
            aria-label={en ? "Search time zones" : "搜尋時區"}
            placeholder={
              en ? "City, region or UTC+8" : "搜尋城市、地區或 UTC+8"
            }
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <small>
            {results.length}{" "}
            {en ? "zones · current UTC offsets" : "個時區 · 顯示目前 UTC 時差"}
          </small>
          <div key={query}>
            {results.map((r) => (
              <button
                key={r.id}
                aria-label={r.id}
                aria-pressed={r.id === value}
                onClick={() => {
                  change(r.id);
                  dialog.current?.close();
                }}
              >
                <div>
                  {r.label}
                  {r.label !== r.id.replaceAll("_", " ") && (
                    <small>{r.id}</small>
                  )}
                </div>
                <span>{r.offset}</span>
                {r.id === value && <Check size={16} />}
              </button>
            ))}
            {!results.length && (
              <p>
                {en
                  ? "Try an English city name or UTC offset."
                  : "請試試英文城市名或 UTC 時差。"}
              </p>
            )}
          </div>
        </article>
      </dialog>
    </>
  );
}
