import { lanPair, Pairing } from "./Pairing";
import { GoogleLogin } from "./GoogleLogin";
import { LanguageSwitch } from "./LanguageSwitch";
import { ArrowRight } from "lucide-react";
import { usePreferences, language } from "./Preferences";
import type { ReactNode } from "react";
export function Welcome() {
  const { prefs, patch } = usePreferences();

  return (
    <WelcomeView
      en={prefs.en}
      control={<LanguageSwitch en={prefs.en} set={(en) => patch({ en })} />}
    />
  );
}
export function WelcomeView({
  en,
  control,
  preview = false,
}: {
  en: boolean;
  control: ReactNode;
  preview?: boolean;
}) {
  const t = language(en);
  return (
    <main className="welcome">
      {control}
      <div className="identity">
        <img src="/risklens.svg" alt="" width="144" height="144" />
        <h1>RiskLens</h1>
        <p>
          {t(
            "掌握資產，管理每一筆風險。",
            "Track your assets. Manage your risk.",
          )}
        </p>
      </div>
      <footer inert={preview}>
        {preview ? (
          <button>{t("使用 Google 登入", "Sign in with Google")}</button>
        ) : lanPair ? (
          <Pairing en={en} />
        ) : (
          <GoogleLogin en={en} />
        )}
        <a href="?demo">
          {t("體驗持倉首頁", "Explore demo portfolio")} <ArrowRight size={16} />
        </a>
      </footer>
    </main>
  );
}
