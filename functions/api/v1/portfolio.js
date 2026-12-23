import { onRequest as session } from "../auth.js";
import {
  ownerId,
  loadPortfolio,
  savePortfolio,
  InvalidInput,
} from "../../../server/portfolio.js";

export async function onRequest({ request, env }) {
  const reply = (data, status = 200) =>
    Response.json(data, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  const { method, headers } = request;
  if (!["GET", "PUT"].includes(method)) return reply(null, 405);
  if (
    method === "PUT" &&
    (headers.get("Origin") !== new URL(request.url).origin ||
      headers.get("X-RiskLens") !== "1")
  )
    return reply(null, 403);
  const check = await session({
    request: new Request(request.url, { headers }),
    env,
  });
  if (!check.ok) return check;
  const identity = await check.json();
  if (!identity) return reply(null, 401);
  if (headers.get("X-RiskLens-Account") !== identity.id)
    return reply(null, 409);
  if (!env.DB) return reply(null, 503);
  try {
    const user = await ownerId(env.DB, identity.id);
    if (!user) return reply(null, 403);
    if (method === "GET")
      return reply(
        await loadPortfolio(env.DB, user, headers.get("X-RiskLens-Revision")),
      );
    if (Number(headers.get("Content-Length")) > 250000) return reply(null, 413);
    const raw = await request.text();
    if (raw.length > 250000) return reply(null, 413);
    return reply(await savePortfolio(env.DB, user, JSON.parse(raw)));
  } catch (e) {
    if (e instanceof SyntaxError || e instanceof InvalidInput)
      return reply(null, 400);
    if (e.message?.includes("current_revision")) return reply(null, 409);
    return reply(null, 503);
  }
}
