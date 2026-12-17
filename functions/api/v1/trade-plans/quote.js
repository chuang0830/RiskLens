import { readQuote } from "../../../../server/quotes.ts";
export async function onRequest({ request }) {
  if (request.method !== "GET") return new Response(null, { status: 405 });
  const params = new URL(request.url).searchParams;
  const market = params.get("market"),
    symbol = params.get("symbol") || "";
  if (
    !["TW", "CRYPTO", "US"].includes(market) ||
    !/^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(symbol) ||
    (market === "TW" && !/^\d{4,6}[A-Z]?$/.test(symbol))
  )
    return Response.json({ error: "INVALID_ASSET" }, { status: 400 });
  try {
    const data = await readQuote(market, symbol);
    return Response.json(
      { data },
      { headers: { "Cache-Control": "public, max-age=30" } },
    );
  } catch {
    return Response.json(
      { error: "QUOTE_UNAVAILABLE" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
