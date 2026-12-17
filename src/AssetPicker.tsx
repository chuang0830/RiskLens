import { useMemo, useEffect, useId, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import {
  assetCatalog,
  type CatalogAsset,
  type MarketCatalog,
  type AssetMarket,
} from "../shared/asset-catalog";

const codes: Record<number, AssetMarket> = { 1: "US", 2: "CRYPTO", 3: "TW" };
const placeholders = {
  US: ["搜尋美股代號或名稱", "Search US stocks by symbol or name"],
  CRYPTO: ["搜尋加密貨幣代號或名稱", "Search crypto by symbol or name"],
  TW: ["搜尋台股代號或名稱", "Search Taiwan stocks by symbol or name"],
};
const normalize = (s: string) => s.trim().toUpperCase().replaceAll("臺", "台");
const ticker = (a: CatalogAsset, market: AssetMarket) =>
  market === "CRYPTO" ? a.symbol + "/USDT" : a.symbol;

function search(
  items: CatalogAsset[],
  market: AssetMarket,
  query: string,
  exists: (symbol: string) => boolean,
) {
  const exact: CatalogAsset[] = [],
    names: CatalogAsset[] = [],
    partial: CatalogAsset[] = [];
  for (const a of items) {
    const code = normalize(ticker(a, market)),
      name = normalize(a.name),
      alias = normalize(a.alias ?? "");
    if (exists(a.symbol)) continue;
    if (normalize(a.symbol) === query || code === query) exact.push(a);
    else if (name === query || alias === query) names.push(a);
    else if (
      code.includes(query) ||
      name.includes(query) ||
      alias.includes(query)
    )
      partial.push(a);
  }
  return [...exact, ...names, ...partial];
}

export function AssetPicker({
  market,
  en,
  exists,
  select,
}: {
  market: number;
  en: boolean;
  exists: (symbol: string) => boolean;
  select: (symbol: string) => void;
}) {
  const code = codes[market],
    uid = useId(),
    input = useRef<HTMLInputElement>(null),
    list = useRef<HTMLUListElement>(null);
  const [text, setText] = useState(""),
    [term, setTerm] = useState(""),
    [open, setOpen] = useState(false),
    [active, highlight] = useState(-1),
    [limit, setLimit] = useState(60),
    [composing, compose] = useState(false),
    [catalog, setCatalog] = useState<MarketCatalog>();
  const query = normalize(text);
  useEffect(() => {
    if (!open || !query || composing) return;
    const timer = setTimeout(() => setTerm(query), 300);
    return () => clearTimeout(timer);
  }, [open, query, composing, text]);
  const started = !!term;
  useEffect(() => {
    if (!started || catalog) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(
          "/api/v1/trade-plans/asset-catalog?market=" + code,
          { signal: controller.signal },
        );
        if (!response.ok) throw Error();
        const { data } = await response.json();
        if (!Array.isArray(data?.assets)) throw Error();
        if (!controller.signal.aborted) setCatalog(data);
      } catch {
        if (!controller.signal.aborted)
          setCatalog({
            partial: true,
            assets: Object.entries(assetCatalog[code].symbols).map(
              ([symbol, name]) => ({ symbol, name, venue: code }),
            ),
          });
      }
    }
    void load();
    return () => controller.abort();
  }, [code, started, catalog]);
  const expanded = open && !!query && !composing;
  const ready = expanded && term === query && catalog;
  const matches = useMemo(
    () => (ready ? search(ready.assets, code, term, exists) : []),
    [ready, code, term, exists],
  );
  const shown = matches.slice(0, limit);
  useEffect(() => {
    if (active >= 0)
      list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);
  function close() {
    setOpen(false);
    highlight(-1);
  }
  function change(value: string) {
    setText(value);
    select(value.trim().toUpperCase());
    setTerm("");
    setOpen(true);
    highlight(-1);
    setLimit(60);
  }
  function pick(a: CatalogAsset) {
    select(a.symbol);
    setText(a.symbol);
    setTerm("");
    close();
  }
  const status = !ready
    ? en
      ? "Searching…"
      : "搜尋中…"
    : ready.partial
      ? en
        ? "Some results may be outdated or missing."
        : "部分資料可能有延遲或缺漏。"
      : !matches.length
        ? en
          ? "No new matches. You can enter a symbol manually."
          : "查無可新增的標的，可手動輸入代號。"
        : "";
  return (
    <div className="asset-picker">
      <label htmlFor={uid}>{en ? "Symbol" : "代號"}</label>
      <div className="ticker-input">
        <Search size={17} aria-hidden />
        <input
          id={uid}
          ref={input}
          required
          role="combobox"
          aria-expanded={expanded}
          aria-controls={uid + "-options"}
          aria-autocomplete="list"
          aria-activedescendant={shown[active] ? uid + "-" + active : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={90}
          placeholder={placeholders[code][en ? 1 : 0]}
          value={text}
          onChange={(e) => change(e.target.value)}
          onCompositionStart={() => compose(true)}
          onCompositionEnd={(e) => {
            compose(false);
            change(e.currentTarget.value);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={close}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || composing) return;
            if (e.key === "Escape" && expanded) {
              e.preventDefault();
              close();
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              if (!matches.length) return;
              const next = Math.max(
                0,
                Math.min(
                  matches.length - 1,
                  active + (e.key === "ArrowDown" ? 1 : -1),
                ),
              );
              if (next >= limit) setLimit(limit + 60);
              highlight(next);
            }
            if (e.key === "Enter" && expanded) {
              e.preventDefault();
              const item = shown[active < 0 ? 0 : active];
              if (item) pick(item);
            }
          }}
        />
        {text && (
          <button
            type="button"
            aria-label={en ? "Clear search" : "清除搜尋"}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              change("");
              input.current?.focus();
            }}
          >
            <X size={16} />
          </button>
        )}
      </div>
      {expanded && (
        <div className="ticker-menu">
          <ul
            key={term}
            id={uid + "-options"}
            ref={list}
            role="listbox"
            aria-label={en ? "Results" : "搜尋結果"}
            onScroll={(e) => {
              const el = e.currentTarget;
              if (
                limit < matches.length &&
                el.scrollHeight - el.scrollTop - el.clientHeight < 80
              )
                setLimit(limit + 60);
            }}
          >
            {shown.map((a, i) => (
              <li
                role="option"
                key={a.symbol}
                id={uid + "-" + i}
                aria-selected={active === i}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(a)}
              >
                <b>{ticker(a, code)}</b>
                <span>{a.alias ?? a.name}</span>
              </li>
            ))}
          </ul>
          {status && <small role="status">{status}</small>}
        </div>
      )}
    </div>
  );
}
