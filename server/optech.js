import { XMLParser } from "fast-xml-parser";
import { cachedFeed } from "./news-cache.js";

const endpoint = "https://bitcoinops.org/feed.xml";
export function parseOptech(xml, time) {
  if (
    xml.length > 2000000 ||
    /<!DOCTYPE|<!ENTITY/i.test(xml) ||
    !xml.trimEnd().endsWith("</feed>")
  )
    throw Error("Invalid Optech feed");
  const { feed } = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    isArray: (key) => key === "entry" || key === "link",
  }).parse(xml);
  if (feed?.id !== "https://bitcoinops.org/") throw Error("Unexpected feed");
  const rows = new Map();
  for (const entry of feed.entry ?? []) {
    const url = entry.link?.find((link) => link["@_rel"] === "alternate")?.[
      "@_href"
    ];
    // Podcasts have different licensing. Only use the English newsletter metadata.
    if (
      !/^https:\/\/bitcoinops\.org\/en\/newsletters\/\d{4}\/\d{2}\/\d{2}\/$/.test(
        url,
      )
    )
      continue;
    const published = Date.parse(entry.published);
    const heading = entry.title?.["#text"] ?? entry.title;
    const summary = entry.summary?.["#text"] ?? entry.summary;
    if (
      !Number.isFinite(published) ||
      typeof heading !== "string" ||
      !heading.trim()
    )
      continue;
    const excerpt =
      typeof summary === "string"
        ? summary
            .replace(/<[^>]*>/g, " ")
            .replace(/\s+/g, " ")
            .trim()
        : "";
    rows.set(url, {
      url,
      published,
      title: [heading, excerpt].filter(Boolean).join(" — ").slice(0, 350),
      source: "Bitcoin Optech · BTC 技術週報 / Technical newsletter",
    });
  }
  if (!rows.size) throw Error("Missing newsletter metadata");
  return [...rows.values()]
    .filter((a) => a.published <= time && time - a.published <= 86400000)
    .sort((a, b) => b.published - a.published)
    .slice(0, 3);
}

export function optech(env, time) {
  return cachedFeed(env, 2, "BTC", endpoint, time, async () => {
    const response = await fetch(endpoint, {
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error("Optech unavailable");
    return parseOptech(await response.text(), time);
  });
}
