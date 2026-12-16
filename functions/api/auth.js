import { createRemoteJWKSet, jwtVerify } from "jose";
const keys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);
export async function onRequest({ request: r, env }) {
  const url = new URL(r.url),
    secure = url.protocol === "https:",
    name = secure ? "__Host-risklens" : "risklens_local";
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  const reply = (data, status = 200) =>
    Response.json(data, { status, headers });
  const cookie = (value, ttl) =>
    headers.set(
      "Set-Cookie",
      name +
        "=" +
        value +
        "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
        ttl +
        (secure ? "; Secure" : ""),
    );
  if (
    r.method !== "GET" &&
    (r.headers.get("Origin") !== url.origin ||
      r.headers.get("X-RiskLens") !== "1")
  )
    return reply(null, 403);
  if (r.method === "DELETE") {
    cookie("", 0);
    return reply(null);
  }
  if (!["GET", "POST"].includes(r.method)) return reply(null, 405);
  const login = r.method === "POST";
  const token = login
    ? await r.text()
    : r.headers
        .get("Cookie")
        ?.split(/; */)
        .find((c) => c.startsWith(name + "="))
        ?.slice(name.length + 1);
  if (!token && !login) return reply(null);
  if (!token || token.length > 3800 || token.split(".").length !== 3)
    return reply(null, 401);
  const clientId = env?.GOOGLE_CLIENT_ID;
  if (!clientId) return reply(null, 503);
  try {
    const { payload: p } = await jwtVerify(token, keys, {
      issuer: ["accounts.google.com", "https://accounts.google.com"],
      audience: clientId,
      algorithms: ["RS256"],
      requiredClaims: ["sub", "exp", "iat"],
      maxTokenAge: "1h",
    });
    if (
      !p.sub ||
      !p.email ||
      p.email_verified !== true ||
      (p.azp && p.azp !== clientId)
    )
      return reply(null, 401);
    const expires = Math.min(p.exp, p.iat + 3600);
    if (login) cookie(token, expires - Math.floor(Date.now() / 1000));
    return reply({ id: p.sub, email: p.email, expires });
  } catch (error) {
    if (error instanceof TypeError || error.code === "ERR_JWKS_TIMEOUT")
      return reply(null, 503);
    return reply(null, 401);
  }
}
