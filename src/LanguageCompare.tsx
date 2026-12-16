import { LanguageSwitch } from "./LanguageSwitch";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Globe, Check } from "lucide-react";
import { WelcomeView } from "./Welcome";

export function LanguageCompare() {
  const [en, set] = useState(false),
    [open, toggle] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!picker.current?.contains(e.target as Node)) toggle(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  const dropdown = (
    <div
      className="lang-picker"
      ref={picker}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          toggle(false);
          picker.current?.querySelector("button")?.focus();
        }
      }}
    >
      <button aria-expanded={open} onClick={() => toggle(!open)}>
        <Globe size={16} />
        {en ? "English" : "繁體中文"}
        <ChevronDown size={14} />
      </button>
      {open && (
        <div>
          {["繁體中文", "English"].map((label, i) => (
            <button
              key={label}
              aria-pressed={en === !!i}
              onClick={() => {
                set(!!i);
                toggle(false);
                picker.current?.querySelector("button")?.focus();
              }}
            >
              <Check
                size={15}
                style={{ visibility: en === !!i ? "visible" : "hidden" }}
              />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  const segment = <LanguageSwitch en={en} set={set} />;
  return (
    <div className="compare">
      {[dropdown, segment].map((control, i) => (
        <section key={i}>
          <h2>{i ? "C　雙語切換" : "B　下拉選單"}</h2>
          <WelcomeView en={en} control={control} preview />
        </section>
      ))}
      <p>試點右上角切換語言，兩款會同步更新，不會變更你的設定。</p>
    </div>
  );
}
