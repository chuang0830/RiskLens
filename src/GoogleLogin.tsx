import { useEffect, useRef, useState } from "react";
import { auth } from "./auth";
type GoogleId = {
  initialize(config: {
    client_id: string;
    callback: (data: { credential: string }) => void;
  }): void;
  renderButton(
    node: HTMLElement,
    options: Record<string, string | number>,
  ): void;
};
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}
export function GoogleLogin({ en }: { en: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [status, set] = useState("loading");
  useEffect(() => {
    let active = true;
    let observer: ResizeObserver | undefined;
    const fail = () => {
      if (active) set("error");
    };
    const timer = setTimeout(fail, 12000);
    function ready() {
      if (!active || !ref.current) return;
      clearTimeout(timer);
      const id = window.google?.accounts.id;
      if (!id) return fail();
      id.initialize({
        client_id: import.meta.env.GOOGLE_CLIENT_ID,
        callback: async ({ credential }) => {
          if (!active) return;
          set("pending");
          try {
            await auth("POST", credential);
            if (!(await auth())) return fail();
            location.replace(
              new URLSearchParams(location.search).has("inbox")
                ? "?inbox=" +
                    encodeURIComponent(
                      new URLSearchParams(location.search).get("inbox") ?? "",
                    )
                : "?setup",
            );
          } catch {
            fail();
          }
        },
      });
      const host = ref.current;
      let width = 0;
      function render() {
        if (!active || !host || !host.clientWidth || width === host.clientWidth)
          return;
        width = host.clientWidth;
        host.replaceChildren();
        id?.renderButton(host, {
          theme: "outline",
          shape: "pill",
          size: "large",
          locale: en ? "en" : "zh_TW",
          width,
        });
      }
      render();
      observer = new ResizeObserver(render);
      observer.observe(host);
      set("ready");
    }
    const script = document.createElement("script");
    if (window.google) ready();
    else {
      script.src = "https://accounts.google.com/gsi/client";
      script.onload = ready;
      script.onerror = fail;
      document.head.append(script);
    }
    return () => {
      active = false;
      observer?.disconnect();
      clearTimeout(timer);
      script.remove();
    };
  }, [en]);
  return (
    <>
      <div ref={ref} className="google-login" />
      <small role="status">
        {status === "error" ? (
          <button onClick={() => location.reload()}>
            {en ? "Sign-in unavailable · Retry" : "無法登入，點此重試"}
          </button>
        ) : status === "loading" ? (
          en ? (
            "Loading Google sign-in…"
          ) : (
            "載入 Google 登入中…"
          )
        ) : status === "pending" ? (
          en ? (
            "Signing in…"
          ) : (
            "登入中…"
          )
        ) : en ? (
          "Settings and trades sync with your account."
        ) : (
          "設定與交易紀錄會同步到你的帳號。"
        )}
      </small>
    </>
  );
}
