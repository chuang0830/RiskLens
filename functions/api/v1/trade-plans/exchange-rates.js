import { readPortfolioRates } from "../../../../server/portfolio-rates.ts";
export async function onRequest({ request }) {
  if (request.method !== "GET") return new Response(null, { status: 405 });
  const data = await readPortfolioRates();
  return Response.json(
    { data },
    {
      headers: {
        "Cache-Control":
          "public, max-age=" + (data.USD && data.USDT ? 900 : 60),
      },
    },
  );
}
