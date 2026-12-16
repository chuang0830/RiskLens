import { LanguageSwitch } from "./LanguageSwitch";
import { useState, useEffect } from "react";
import {
  Share,
  MoreVertical,
  PlusSquare,
  Smartphone,
  ArrowRight,
} from "lucide-react";
import { appleDevice, androidDevice } from "./PushGuide";
import { usePreferences, language } from "./Preferences";

const standalone =
  matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone;
export const mobileBrowser = (appleDevice || androidDevice) && !standalone;
type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};

export function Install() {
  const { prefs, patch } = usePreferences(),
    t = language(prefs.en);
  const [ios, choose] = useState(!androidDevice);
  const [request, setRequest] = useState<InstallEvent>();
  const [result, notify] = useState("");
  useEffect(() => {
    function ready(event: Event) {
      event.preventDefault();
      setRequest(event as InstallEvent);
    }
    function installed() {
      setRequest(undefined);
      notify("installed");
    }
    window.addEventListener("beforeinstallprompt", ready);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("beforeinstallprompt", ready);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  async function install() {
    if (!request) return;
    setRequest(undefined);
    try {
      await request.prompt();
      const choice = await request.userChoice;
      if (choice.outcome === "accepted")
        notify((current) => current || "accepted");
    } catch {
      notify("manual");
    }
  }
  return (
    <main className="settings setup install">
      <header>
        <b>RiskLens</b>
        <LanguageSwitch en={prefs.en} set={(en) => patch({ en })} />
      </header>
      <div className="phone">
        <img src="/apple-touch-icon.png?v=2" alt="" width="88" height="88" />
      </div>
      <h1>{t("將 RiskLens 加入主畫面", "Add RiskLens to your home screen")}</h1>
      <p>
        {t(
          "一鍵查看資產，隨時掌握持倉提醒。",
          "Open your portfolio and alerts in one tap.",
        )}
      </p>
      {!appleDevice && !androidDevice && (
        <nav>
          {["iPhone · Safari", "Android · Chrome"].map((label, i) => (
            <button
              key={label}
              aria-pressed={ios === (i === 0)}
              onClick={() => choose(i === 0)}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {result === "installed" || result === "accepted" ? (
        <article>
          <p role="status">
            {t(
              "安裝完成後，請從主畫面開啟 RiskLens 並登入。",
              "After installation, open RiskLens from your home screen to sign in.",
            )}
          </p>
        </article>
      ) : (
        <>
          <article>
            <div className="pref">
              {ios ? <Share /> : <MoreVertical />}
              {ios
                ? t(
                    "在 Safari 開啟網站，點選「分享」。",
                    "In Safari, tap Share.",
                  )
                : t("在 Chrome 點選右上角選單。", "Open the menu in Chrome.")}
            </div>
            <div className="pref">
              <PlusSquare />
              {ios
                ? t(
                    "選擇「加入主畫面」，再點「加入」。",
                    "Choose Add to Home Screen, then Add.",
                  )
                : t(
                    "點選「安裝應用程式」或「加到主畫面」，依提示完成。",
                    "Choose Install app or Add to Home screen and follow the prompts.",
                  )}
            </div>
            <div className="pref">
              <Smartphone />
              {t(
                "從主畫面開啟 RiskLens 並登入。",
                "Launch RiskLens from your home screen and sign in.",
              )}
            </div>
          </article>
          {result === "manual" && (
            <small role="status">
              {t(
                "請依上方步驟手動安裝。",
                "Follow the steps above to install manually.",
              )}
            </small>
          )}
          {!ios && request && (
            <button className="primary" onClick={install}>
              {t("安裝 RiskLens", "Install RiskLens")}
            </button>
          )}
        </>
      )}
      <footer>
        <a
          className="primary"
          href="?welcome"
          onClick={() => localStorage.setItem("risklens.preview.web", "yes")}
        >
          {t("繼續使用網頁版", "Continue in browser")}
          <ArrowRight size={17} />
        </a>
        <a href="?demo">{t("體驗持倉首頁", "Explore demo portfolio")}</a>
      </footer>
    </main>
  );
}
