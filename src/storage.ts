import { disconnectPush } from "./push";
import { auth, account, accountKey } from "./auth";
import { replay, type Asset } from "./ledger";
import type { Prefs } from "./Preferences";
type Holding = Pick<
  Asset,
  "id" | "m" | "price" | "risk" | "ratio" | "rules" | "entries"
>;
type Portfolio = {
  unread: boolean;
  revision: number;
  completed: boolean;
  prefs: Prefs | null;
  holdings: Holding[];
};
export let portfolio: Portfolio;
let queue = Promise.resolve();
let blocked = false;
let pending = 0;
export async function subscriptionRequest(body?: object) {
  if (!(await flushed())) throw Error();
  return request(body, undefined, "?subscriptions");
}
async function request(body?: object, revision?: number, suffix = "") {
  if (!account) throw Error("No session");
  const payload = body && JSON.stringify(body);
  const res = await fetch("/api/v1/portfolio" + suffix, {
    method: body ? "PUT" : "GET",
    headers: {
      "X-RiskLens": "1",
      ...(revision === undefined
        ? {}
        : { "X-RiskLens-Revision": String(revision) }),
      "X-RiskLens-Account": account.id,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    body: payload,
    keepalive: !!payload && payload.length < 15000,
  });
  if (!res.ok) throw Error(String(res.status));
  return res.json();
}
export async function syncPortfolio(cancelled: () => boolean) {
  if (!(await flushed()) || pending || cancelled()) return;
  const revision = portfolio.revision;
  const result = await request(undefined, revision);
  if (
    cancelled() ||
    blocked ||
    pending ||
    revision !== portfolio.revision ||
    !Number.isSafeInteger(result?.revision) ||
    result.revision < revision
  )
    return;
  const changed = result.revision !== revision;
  if (changed) {
    if (!Array.isArray(result.holdings)) return;
    portfolio = result;
  }
  return { changed, unread: !!result.unread };
}
export async function load() {
  portfolio = await request();
  if (!Number.isSafeInteger(portfolio?.revision))
    throw Error("Invalid response");
  window.addEventListener("beforeunload", (e) => {
    if (pending) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  return (
    portfolio.completed ||
    (!portfolio.prefs &&
      localStorage.getItem(accountKey("completed")) === "yes")
  );
}
export function restored() {
  return portfolio.holdings.map((h) =>
    replay(
      {
        ...h,
        name: "模擬報價取初始均價",
        day: 0,
        synthetic: true,
        q: "0",
        cost: "0",
        basis: "0",
        value: 0,
        gain: 0,
        pct: 0,
      },
      h.entries,
    ),
  );
}
function write(data: object) {
  if (blocked) return;
  pending++;
  queue = queue
    .then(async () => {
      if (blocked) return;
      const result = await request({ ...data, revision: portfolio.revision });
      if (result.revision !== portfolio.revision + 1)
        throw Error("Invalid revision");
      portfolio.revision = result.revision;
    })
    .catch((error) => {
      blocked = true;
      const en = document.documentElement.lang === "en";
      const conflict = error.message === "409";
      const banner = document.createElement("button");
      banner.className = "sync-error";
      banner.textContent = conflict
        ? en
          ? "Account or data changed. Unsaved · Reload"
          : "帳號或資料已變更，修改未儲存。點此重新載入"
        : en
          ? "Changes not saved · Reload saved data"
          : "修改未儲存。點此重新載入雲端資料";
      banner.onclick = () => location.reload();
      document.body.append(banner);
    })
    .finally(() => {
      pending--;
    });
}
export function savePrefs(prefs: Prefs, completed = portfolio.completed) {
  if (
    JSON.stringify(prefs) === JSON.stringify(portfolio.prefs) &&
    completed === portfolio.completed
  )
    return;
  portfolio.prefs = prefs;
  portfolio.completed = completed;
  write({ kind: "settings", prefs, completed });
}
export async function finishSetup() {
  if (!portfolio.prefs) return;
  savePrefs(portfolio.prefs, true);
  if (await flushed()) location.replace("?portfolio");
}
export function saveHolding(h: Asset, remove = false) {
  const { id, m, price, risk, ratio, rules, entries } = h;
  write({
    kind: remove ? "remove" : "save",
    asset: { id, m, price, risk, ratio, rules, entries },
  });
}
export async function flushed() {
  await queue;
  return !blocked;
}

export async function logout() {
  try {
    await flushed();
    await disconnectPush().catch(() => {});
    await auth("DELETE");
    location.replace("?welcome");
  } catch {
    alert("登出失敗，請重試。 Sign-out failed. Please retry.");
  }
}
