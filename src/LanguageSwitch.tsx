export function LanguageSwitch({
  en,
  set,
}: {
  en: boolean;
  set: (en: boolean) => void;
}) {
  return (
    <div
      className="lang-segment"
      role="group"
      aria-label={en ? "Language" : "語言"}
    >
      {["繁中", "EN"].map((label, i) => (
        <button key={label} aria-pressed={en === !!i} onClick={() => set(!!i)}>
          {label}
        </button>
      ))}
    </div>
  );
}
