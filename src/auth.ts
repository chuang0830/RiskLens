export type Account = { id: string; email: string; expires: number };
export let account: Account | null = null;
export function accountKey(field: string) {
  return "risklens.google." + account?.id + "." + field;
}
export async function auth(method = "GET", body?: string) {
  const result = await fetch("/api/auth", {
    method,
    body,
    headers: { "X-RiskLens": "1" },
    cache: "no-store",
  });
  if (result.status === 401 && method === "GET") return null;
  if (!result.ok) throw Error("Authentication unavailable");
  const user: Account | null = await result.json();
  if (method === "POST" && !user?.id) throw Error("Authentication failed");
  account = user;
  return user;
}
