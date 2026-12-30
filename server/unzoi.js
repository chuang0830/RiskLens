export class UnzoiUnavailable extends Error {}
export class UnzoiNetworkError extends UnzoiUnavailable {}
const stamp = (ms) =>
  new Date(ms).toISOString().replace(/\D/g, "").slice(0, 14);
const day = 86400000;

export async function searchUnzoi(
  apiKey,
  query,
  time,
  match,
  en,
  timeoutMs = 10000,
) {
  const params = new URLSearchParams({
    q: query,
    // Small keyword requests avoid upstream index errors. Enforce both time bounds below.
    limit: "10",
    ...(en ? { language: "eng" } : {}),
    from: stamp(time - day),
  });
  const response = await fetch("https://api.unzoi.com/search?" + params, {
    headers: { "x-api-key": apiKey },
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  }).catch(() => {
    throw new UnzoiNetworkError("Unzoi network error");
  });
  if (
    response.status === 408 ||
    response.status === 429 ||
    response.status >= 500
  )
    throw new UnzoiUnavailable("Unzoi HTTP " + response.status);
  if (!response.ok) throw Error("Unzoi HTTP " + response.status);
  const data = await response.json().catch((error) => {
    if (
      error.name === "TimeoutError" ||
      error.name === "AbortError" ||
      error instanceof TypeError
    )
      throw new UnzoiNetworkError("Unzoi response interrupted");
    throw error;
  });
  if (
    !Array.isArray(data?.results) ||
    data.partial ||
    data.from_clamped ||
    (data.coverage && data.coverage !== "complete")
  )
    throw new UnzoiUnavailable("Incomplete Unzoi results");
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
