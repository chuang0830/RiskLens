export function articleLanguage({
  language,
  title,
}: {
  language?: string | null;
  title: string;
}) {
  const code = language?.toLowerCase().split(/[-_]/)[0];
  if (
    /[\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Cyrillic}\p{Script=Arabic}]/u.test(
      title,
    )
  )
    return "other";
  if (
    code &&
    ![
      "und",
      "zh",
      "zho",
      "chi",
      "cmn",
      "yue",
      "en",
      "eng",
      "english",
      "chinese",
    ].includes(code)
  )
    return "other";
  if (/\p{Script=Han}/u.test(title)) return "zh";
  if (["zh", "zho", "chi", "cmn", "yue", "chinese"].includes(code ?? ""))
    return "other";
  return /[a-zA-Z]/.test(title) ? "en" : "other";
}
