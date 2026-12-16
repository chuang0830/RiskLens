import { PushGuide } from "./PushGuide";
import { useState, useEffect } from "react";
import { ArrowLeft, ArrowRight, Bell } from "lucide-react";
import {
  Basics,
  Colors,
  Zone,
  News,
  usePreferences,
  language,
} from "./Preferences";
export function Setup() {
  const settings = usePreferences();
  const { prefs } = settings,
    t = language(prefs.en);
  const [step, setStep] = useState(1);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);
  return (
    <main className="settings setup">
      <header>
        <button
          className="circle"
          aria-label={t("返回", "Back")}
          onClick={() =>
            step === 1 ? location.assign("?welcome") : setStep(step - 1)
          }
        >
          <ArrowLeft size={20} />
        </button>
        <b>RiskLens</b>
        <small>{step} / 2</small>
      </header>
      <div className="progress">
        {[1, 2].map((i) => (
          <i key={i} className={step >= i ? "done" : ""} />
        ))}
      </div>
      {step === 1 ? (
        <>
          <h1>{t("設定你的 RiskLens", "Set up RiskLens")}</h1>
          <p>
            {t(
              "選擇常用的市場和顯示方式，之後可隨時調整。",
              "Choose your markets and display preferences. Change them anytime.",
            )}
          </p>
          <article>
            <Basics {...settings} />
          </article>
          <article>
            <Colors {...settings} />
            <Zone {...settings} />
          </article>
        </>
      ) : (
        <>
          <h1>{t("設定通知", "Set up notifications")}</h1>
          <p>
            {t(
              "停損與停利提醒可在每一筆持倉中分別開啟。",
              "Enable stop and target alerts separately on each position.",
            )}
          </p>
          <article className="sample">
            <header>
              <Bell size={17} /> RiskLens{" "}
              <small>{t("通知範例", "Example")}</small>
            </header>
            <h2>
              {t("AAPL 停利通知已觸發", "AAPL take-profit alert triggered")}
            </h2>
            <small>
              {t(
                "已達停利點 US$222.00，停利通知已自動關閉。",
                "Target of US$222.00 reached. The alert is now off.",
              )}
            </small>
          </article>
          <article>
            <News {...settings} />
            <small>
              {t(
                "接收持倉相關的盤前摘要。可在設定中調整加密貨幣摘要時間。",
                "Receive pre-market summaries. Adjust your crypto schedule in Settings.",
              )}
            </small>
          </article>
          <article>
            <PushGuide en={prefs.en} setup />
          </article>
        </>
      )}
      {step < 2 && (
        <footer>
          <button className="primary" onClick={() => setStep(step + 1)}>
            {t("下一步", "Continue")}
            <ArrowRight size={17} />
          </button>
        </footer>
      )}
    </main>
  );
}
