import { readAssetCatalog } from "../../../../server/asset-catalog.ts";
import { assetCatalog } from "../../../../shared/asset-catalog.ts";

// Only public exchange directory data. No user-specific holdings are returned.
export async function onRequest({ request }) {
  if (request.method !== "GET") return new Response(null, { status: 405 });
  const market = new URL(request.url).searchParams.get("market");
  if (!Object.hasOwn(assetCatalog, market))
    return Response.json({ error: "INVALID_ASSET" }, { status: 400 });
  const data = await readAssetCatalog(market);
  return Response.json(
    { data },
    {
      headers: {
        "Cache-Control": "public, max-age=" + (data.partial ? 60 : 3600),
      },
    },
  );
}
