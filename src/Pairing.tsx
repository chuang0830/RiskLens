import { useEffect, useState } from "react";
import { auth } from "./auth";
export const lanPair =
  import.meta.env.DEV &&
  /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(location.hostname);
export function Pairing({ en }: { en: boolean }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (lanPair || !code) return;
    const timer = setTimeout(() => setCode(""), 120000);
    return () => clearTimeout(timer);
  }, [code]);
  return (
    <form
      style={{ padding: 12, textAlign: "center" }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError(false);
        try {
          const response = await fetch("/api/dev-pair", {
            method: "POST",
            headers: { "X-RiskLens": "1" },
            body: lanPair ? code : undefined,
          });
          if (!response.ok) throw Error();
          if (lanPair) {
            if (!(await auth())) throw Error();
            location.reload();
          } else setCode((await response.json()).code);
        } catch {
          setError(true);
          setCode("");
        } finally {
          setBusy(false);
        }
      }}
    >
      {lanPair ? (
        <input
          aria-label={en ? "Pairing code" : "配對碼"}
          style={{
            width: "100%",
            textAlign: "center",
            fontSize: 18,
            marginBottom: 10,
            padding: 12,
          }}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder={en ? "8-digit pairing code" : "輸入 8 位數配對碼"}
          value={code}
          maxLength={8}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        />
      ) : (
        <div style={{ fontSize: 24, letterSpacing: 4 }}>{code}</div>
      )}
      <button
        className="pill"
        disabled={busy || (lanPair && code.length !== 8)}
      >
        {lanPair
          ? en
            ? "Pair and sign in"
            : "配對登入"
          : en
            ? "Generate phone pairing code"
            : "產生手機配對碼"}
      </button>
      <small style={{ display: "block", marginTop: 10 }}>
        {lanPair
          ? en
            ? "On your computer, open Settings to generate a code."
            : "請在電腦版的「設定」產生配對碼。"
          : en
            ? "One use within 2 minutes."
            : "限兩分鐘內使用一次。"}{" "}
        {en
          ? "Trusted Wi-Fi only · 1 hour"
          : "僅限可信任的 Wi-Fi，登入有效一小時。"}
      </small>
      {error && (
        <p role="alert">
          {en ? "Generate a new code and try again." : "請重新產生配對碼再試。"}
        </p>
      )}
    </form>
  );
}
