import { account } from "./auth";
export type NewsRecord = {
  batch?: string | null;
  id: string;
  market: number;
  time: number;
  preview: string;
  readAt: number | null;
};
export type PriceEvent = {
  id: string;
  observed?: string;
  readAt?: number | null;
  symbol: string;
  side: "stop" | "target";
  level: string;
  currency: string;
  time: number;
};
export async function pushApi(
  method = "GET",
  subscription?: PushSubscription,
  en?: boolean,
  seen?: { ids: string[]; testTime?: number },
): Promise<{
  publicKey: string | null;
  events: PriceEvent[];
  digests?: NewsRecord[];
  testTime?: number;
  testUnread?: boolean;
  status?: string;
}> {
  if (!account) throw Error("No account");
  const response = await fetch("/api/v1/push", {
    method,
    headers: {
      "X-RiskLens": "1",

      "X-RiskLens-Account": account.id,
      "Content-Type": "application/json",
    },
    body: seen
      ? JSON.stringify(seen)
      : subscription
        ? JSON.stringify({ ...subscription.toJSON(), en })
        : undefined,
    cache: "no-store",
  });
  if (!response.ok) throw Error("Push unavailable");
  return response.json();
}
export async function connectPush(publicKey: string, subscribe: boolean) {
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  const existing = await pushManager.getSubscription();
  if (!existing && !subscribe) return false;
  const sub =
    existing ??
    (await pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: publicKey,
    }));
  await pushApi("PUT", sub);
  return true;
}
export async function disconnectPush() {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const sub = await registration?.pushManager?.getSubscription();
  localStorage.removeItem("risklens.pushOwner");
  if (!sub) return;
  try {
    await pushApi("DELETE", sub);
  } finally {
    await sub.unsubscribe();
  }
}
