import { account } from "./auth";
import { connectPush, disconnectPush, pushApi } from "./push";
import { finishSetup } from "./storage";
import { useState, useEffect } from "react";
import { Bell } from "lucide-react";

export const appleDevice =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const androidDevice = /Android/i.test(navigator.userAgent);

export function PushGuide({
  en,
  setup = false,
}: {
  en: boolean;
  setup?: boolean;
}) {
  return (
    <>
      <Permission en={en} />
      {account && (
        <small>
          {en
            ? "Lock screen previews may show the symbol, trigger price and set price."
            : "鎖定畫面可能顯示標的代號、觸發價和設定價。"}
        </small>
      )}
      {setup && (
        <a
          href="?portfolio"
          onClick={(e) => {
            e.preventDefault();
            void finishSetup();
          }}
        >
          {en ? "Continue to portfolio" : "進入持倉首頁"}
        </a>
      )}
    </>
  );
}
function status():
  NotificationPermission | "install" | "insecure" | "unsupported" {
  if (!window.isSecureContext) return "insecure";
  if (
    appleDevice &&
    !matchMedia("(display-mode: standalone)").matches &&
    !(navigator as Navigator & { standalone?: boolean }).standalone
  )
    return "install";
  if (
    typeof Notification === "undefined" ||
    typeof Notification.requestPermission !== "function"
  )
    return "unsupported";
  return Notification.permission;
}
function Permission({ en }: { en: boolean }) {
  const [key, setKey] = useState<string | null>();
  const [connected, connect] = useState(false);
  useEffect(() => {
    if (!account) return;
    let active = true;
    pushApi()
      .then(async ({ publicKey }) => {
        if (!active) return;
        setKey(publicKey);
        if (publicKey && status() === "granted" && "PushManager" in window) {
          const registration = await navigator.serviceWorker.getRegistration();
          const existing = await registration?.pushManager.getSubscription();
          if (
            existing &&
            active &&
            localStorage.getItem("risklens.pushOwner") === account?.id
          ) {
            const ok = await connectPush(publicKey, false);
            if (active) connect(ok);
          }
        }
      })
      .catch(() => {
        if (active) setKey(null);
      });
    return () => {
      active = false;
    };
  }, []);
  const [state, setState] = useState(status);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const t = (zh: string, english: string) => (en ? english : zh);
  useEffect(() => {
    const sync = () => setState(status());
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  async function request() {
    const current = status();
    setState(current);
    if (busy || !["default", "granted"].includes(current)) return;
    setBusy(true);
    try {
      if (connected && account && current === "granted") {
        await disconnectPush();
        connect(false);
        setRetry(false);
        return;
      }
      const result =
        current === "granted"
          ? "granted"
          : await Notification.requestPermission();
      setState(result);
      setRetry(result === "default");
      if (account && result === "granted" && key) {
        await connectPush(key, true);
        localStorage.setItem("risklens.pushOwner", account.id);
        connect(true);
      }
    } catch {
      setState(status());
      setRetry(true);
    } finally {
      setBusy(false);
    }
  }
  const unsupported =
    account && !("PushManager" in window || state === "install");
  const message = {
    insecure: t(
      "此區網預覽網址使用 HTTP，無法要求通知權限。請改用 HTTPS 網址，再回到這裡允許推播。",
      "This HTTP preview cannot request notification permission. Open RiskLens over HTTPS and try again.",
    ),
    install: t(
      "請用 Safari 點選「分享」→「加入主畫面」，從主畫面開啟 RiskLens，再到設定點選「允許推播」。",
      "In Safari, tap Share → Add to Home Screen. Launch RiskLens from the Home Screen and select Allow notifications in Settings.",
    ),
    unsupported: t(
      "此瀏覽器不支援通知權限。請使用支援通知的瀏覽器或更新裝置。",
      "This browser does not support notifications. Try a supported browser or update your device.",
    ),
    default: retry
      ? t(
          "尚未取得通知權限。請再試一次，並在系統提示中選擇「允許」。",
          "Permission not granted yet. Try again and choose Allow.",
        )
      : t(
          "點選下方按鈕，再於系統提示中選擇「允許」。",
          "Tap below and choose Allow when prompted.",
        ),
    denied: appleDevice
      ? t(
          "通知已封鎖。請到「設定」→「通知」→「RiskLens」，開啟「允許通知」後返回。",
          "Notifications blocked. Go to Settings → Notifications → RiskLens and enable Allow Notifications.",
        )
      : t(
          "通知已封鎖。請在瀏覽器的網站設定中，將 RiskLens 的通知改為「允許」，再回來檢查。",
          "Notifications blocked. Allow notifications for RiskLens in your browser’s site settings, then return here.",
        ),
    granted: t(
      "此裝置已允許通知。",
      "Notification permission granted on this device.",
    ),
  };
  return (
    <div className="push-guide">
      <h2>
        <Bell size={17} />
        {t("手機推播", "Mobile push")}
      </h2>
      <p role="status">
        {!account ||
        ["install", "insecure", "unsupported", "denied"].includes(state)
          ? message[state]
          : unsupported
            ? t("此瀏覽器不支援手機推播。", "Web Push is unsupported.")
            : key === undefined
              ? t("檢查推播設定中…", "Checking push settings…")
              : !key
                ? t(
                    "推播服務暫時無法使用，可先在通知中心查看紀錄。",
                    "Push unavailable. Check the notification center.",
                  )
                : retry
                  ? t(
                      "設定未完成，請再試一次。",
                      "Setup incomplete. Try again.",
                    )
                  : connected && state === "granted"
                    ? t("此裝置已開啟推播。", "Push enabled on this device.")
                    : state === "granted"
                      ? t(
                          "通知權限已允許，請啟用此裝置的推播。",
                          "Permission granted. Enable push for this device.",
                        )
                      : message[state]}
      </p>
      {(!!account || state !== "granted") && (
        <button
          className="primary"
          disabled={
            busy ||
            !!(account && (!key || unsupported)) ||
            ["insecure", "install", "unsupported"].includes(state)
          }
          onClick={request}
        >
          {busy
            ? t("等待允許…", "Waiting…")
            : connected && state === "granted"
              ? t("關閉此裝置推播", "Disable push on this device")
              : state === "denied"
                ? t("重新檢查權限", "Check permission again")
                : t("允許推播", "Allow notifications")}
        </button>
      )}
      {!account && (
        <small>
          {t(
            "目前僅設定通知權限，預覽版不會發送手機推播。",
            "Permission only. This preview does not deliver push notifications.",
          )}
        </small>
      )}
    </div>
  );
}
