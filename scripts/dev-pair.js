import { randomInt, randomBytes, createHash } from "node:crypto";

const hash = (value) => createHash("sha256").update(value).digest("base64");
export function devPair(clock = Date.now) {
  let pending;
  return async ({ request, env }) => {
    const url = new URL(request.url);
    const headers = new Headers({ "Cache-Control": "no-store" });
    const reply = (data = null, status = 403) =>
      Response.json(data, { status, headers });
    if (
      request.method !== "POST" ||
      request.headers.get("origin") !== url.origin ||
      request.headers.get("x-risklens") !== "1"
    )
      return reply();
    const now = Math.floor(clock() / 1000);
    // Vite validates both socket addresses and the Host before dispatch.
    if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
      const token = request.headers
        .get("cookie")
        ?.match(/(?:^|;\s*)risklens_local=([a-f0-9]{64})(?:;|$)/)?.[1];
      if (!token) return reply();
      const parent = hash(token);
      const session = await env.DB.prepare(
        "SELECT expires FROM login_sessions WHERE token_hash=? AND expires>?",
      )
        .bind(parent, now)
        .first();
      if (!session) return reply();
      const code = String(randomInt(10000000, 100000000));
      pending = { code, parent, until: now + 120, attempts: 5 };
      return reply({ code }, 200);
    }
    if (request.headers.get("content-length") !== "8") return reply();
    const input = await request.text();
    const ticket = pending;
    if (!ticket || ticket.until <= Math.floor(clock() / 1000)) return reply();
    if (ticket.code !== input) {
      if (--ticket.attempts === 0) pending = undefined;
      return reply();
    }
    pending = undefined;
    const token = randomBytes(32).toString("hex");
    const result = await env.DB.prepare(
      "INSERT INTO login_sessions(token_hash,subject,email,expires) SELECT ?,subject,email,min(expires,?) FROM login_sessions WHERE token_hash=? AND expires>?",
    )
      .bind(hash(token), now + 3600, ticket.parent, now)
      .run();
    if (!result.meta.changes) return reply();
    headers.set(
      "Set-Cookie",
      "risklens_local=" +
        token +
        "; Path=/; HttpOnly; SameSite=Strict; Max-Age=3600",
    );
    return reply({ ok: true }, 200);
  };
}
