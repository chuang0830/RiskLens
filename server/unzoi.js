const stamp = (ms) =>
  new Date(ms).toISOString().replace(/\D/g, "").slice(0, 14);
const day = 86400000;

export async function searchUnzoi(apiKey, query, time, match) {
  const params = new URLSearchParams({
    q: query,
    mode: "keyword",
    hint_language: "zho,eng",
    view: "compact",
    limit: "100",
    from: stamp(time - day),
    to: stamp(time),
  });
  const response = await fetch("https://api.unzoi.com/search?" + params, {
    headers: { "x-api-key": apiKey },
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error("Unzoi HTTP " + response.status);
  const data = await response.json();
  if (
    !Array.isArray(data?.results) ||
    data.partial ||
    data.from_clamped ||
    (data.coverage && data.coverage !== "complete")
  )
    throw Error("Incomplete Unzoi results");
  const stories = [];
  let valid = 0;
  for (const row of data.results) {
    if (
      typeof row?.title !== "string" ||
      !row.title.trim() ||
      typeof row.source !== "string" ||
      !row.source.trim() ||
      typeof row.url !== "string" ||
      row.url.length > 2048 ||
      !URL.canParse(row.url)
    )
      continue;
    const url = new URL(row.url);
    if (url.protocol !== "https:" || url.username || url.password) continue;
    const date = row.published_at;
    if (typeof date !== "string" || !/^\d{14}$/.test(date)) continue;
    const published = Date.parse(
      date.replace(/^(....)(..)(..)(..)(..)(..)$/, "$1-$2-$3T$4:$5:$6Z"),
    );
    if (!Number.isFinite(published) || stamp(published) !== date) continue;
    valid++;
    const title = row.title.trim().slice(0, 350);
    if (published > time || time - published > day || !match(title)) continue;
    stories.push({
      title,
      published,
      source: row.source.trim().slice(0, 120),
      url: url.href,
      provider: "unzoi",
      language:
        typeof row.language === "string"
          ? row.language.slice(0, 16)
          : undefined,
      storyId: typeof row.story_id === "string" ? row.story_id : undefined,
    });
  }
  if (data.results.length && !valid) throw Error("Unrecognized Unzoi records");
  return stories;
}
