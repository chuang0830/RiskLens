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
  function previewLogin() {
    sessionStorage.setItem("risklens.preview.session", "yes");
    location.assign(
      localStorage.getItem("risklens.preview.completed") === "yes"
        ? "?portfolio"
        : "?setup",
    );
  }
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
        <button onClick={previewLogin}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.5 12.3q0-1.2-.2-2.3H12v4.5h6.45q-.52 2.1-2.4 3.4v3h3.9q3.55-3.3 3.55-8.6"
            />
            <path
              fill="#34A853"
              d="M12 24q4.9 0 7.95-3.1l-3.9-3Q14.5 19 12 19.2a7.3 7.3 0 0 1-6.8-5H1.1v3.1A12 12 0 0 0 12 24"
            />
            <path
              fill="#FBBC05"
              d="M5.2 14.2a7 7 0 0 1 0-4.4v-3H1.1a12 12 0 0 0 0 10.5Z"
            />
            <path
              fill="#EA4335"
              d="M5.2 9.8A7.25 7.25 0 0 1 12 4.8q2.9 0 4.95 1.9l3.5-3.4A12 12 0 0 0 1.1 6.8Z"
            />
          </svg>
          {t("使用 Google 登入（模擬）", "Sign in with Google (demo)")}
        </button>
        <small>
          {t(
            "僅供體驗，不會連結你的 Google 帳號。",
            "Preview only. No Google account will be connected.",
          )}
        </small>
        <a href="?demo">
          {t("體驗持倉首頁", "Explore demo portfolio")} <ArrowRight size={16} />
        </a>
      </footer>
    </main>
  );
}
