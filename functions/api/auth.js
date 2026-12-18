import { createRemoteJWKSet, jwtVerify } from "jose";
const keys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);
const lifetime = 30 * 86400;
async function hash(value) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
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
  const current = r.headers
    .get("Cookie")
    ?.split(/; */)
    .find((c) => c.startsWith(name + "="))
    ?.slice(name.length + 1);
  const sessionHash =
    current && /^[a-f0-9]{64}$/.test(current) ? await hash(current) : null;
  const now = Math.floor(Date.now() / 1000);
  if (r.method === "DELETE") {
    if (sessionHash)
      await env.DB.prepare("DELETE FROM login_sessions WHERE token_hash=?")
        .bind(sessionHash)
        .run();
    cookie("", 0);
    return reply(null);
  }
  if (!["GET", "POST"].includes(r.method)) return reply(null, 405);
  const login = r.method === "POST";
  if (!login && sessionHash) {
    const session = await env.DB.prepare(
      "SELECT subject AS id,email,expires FROM login_sessions WHERE token_hash=? AND expires>?",
    )
      .bind(sessionHash, now)
      .first();
    if (!session) cookie("", 0);
    return reply(session);
  }
  // Previously issued Google ID cookies remain valid only until their original expiry.
  const token = login ? await r.text() : current;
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
    if (!login)
      return reply({
        id: p.sub,
        email: p.email,
        expires: Math.min(p.exp, p.iat + 3600),
      });
    const value = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    const expires = now + lifetime;
    await env.DB.batch([
      env.DB.prepare(
        "DELETE FROM login_sessions WHERE expires<=? OR token_hash=?",
      ).bind(now, sessionHash),
      env.DB.prepare(
        "INSERT INTO login_sessions(token_hash,subject,email,expires) VALUES(?,?,?,?)",
      ).bind(await hash(value), p.sub, p.email, expires),
    ]);
    cookie(value, lifetime);
    return reply({ id: p.sub, email: p.email, expires });
  } catch (error) {
    if (
      error.message?.includes("D1_ERROR") ||
      error instanceof TypeError ||
      error.code === "ERR_JWKS_TIMEOUT"
    )
      return reply(null, 503);
    return reply(null, 401);
  }
}
