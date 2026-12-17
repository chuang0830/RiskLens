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
  return setup ? <Preview en={en} /> : <Permission en={en} />;
}
function Preview({ en }: { en: boolean }) {
  const [preview, setPreview] = useState(false);
  const t = (zh: string, english: string) => (en ? english : zh);
  return (
    <div className="push-guide">
      <h2>
        <Bell size={17} />
        {t("手機推播", "Mobile push")}
      </h2>
      <p>
        {t(
          "開啟後，即使沒開著 RiskLens，也能收到停損、停利與持倉新聞通知。",
          "Get price alerts and portfolio news even when RiskLens is closed.",
        )}
      </p>
      {!preview ? (
        <button className="primary" onClick={() => setPreview(true)}>
          {t("開啟手機推播", "Enable mobile push")}
        </button>
      ) : (
        <div className="push-example" role="status">
          <b>{t("通知權限提示範例", "Sample permission prompt")}</b>
          <p>
            {t(
              "系統詢問是否允許 RiskLens 傳送通知時，請選擇「允許」。本次體驗不會變更手機權限或傳送推播。",
              "Choose Allow when asked if RiskLens can send notifications. This preview does not change permissions or send notifications.",
            )}
          </p>
        </div>
      )}

      <a
        href="?portfolio"
        onClick={(e) => {
          e.preventDefault();
          void finishSetup();
        }}
      >
        {preview ? t("開始使用", "Get started") : t("稍後再說", "Maybe later")}
      </a>
    </div>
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
    if (current !== "default" || busy) return;
    setBusy(true);
    try {
      const result = await Notification.requestPermission();
      setState(result);
      setRetry(result === "default");
    } catch {
      setState(status());
      setRetry(true);
    } finally {
      setBusy(false);
    }
  }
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
      <p role="status">{message[state]}</p>
      {state !== "granted" && (
        <button
          className="primary"
          disabled={
            busy || ["insecure", "install", "unsupported"].includes(state)
          }
          onClick={request}
        >
          {busy
            ? t("等待允許…", "Waiting…")
            : state === "denied"
              ? t("重新檢查權限", "Check permission again")
              : t("允許推播", "Allow notifications")}
        </button>
      )}
      <small>
        {t(
          "目前僅設定通知權限，預覽版不會發送手機推播。",
          "Permission only. This preview does not deliver push notifications.",
        )}
      </small>
    </div>
  );
}
