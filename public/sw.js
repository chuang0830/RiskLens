self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

self.addEventListener("push", (event) => {
  const { body, id } = event.data.json();
  event.waitUntil(
    Promise.all([
      self.registration.showNotification("RiskLens", {
        body,
        tag: id,
        data: { id },
        icon: "/icon-192.png",
      }),
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((clients) => {
          for (const client of clients)
            client.postMessage({ type: "risklens-push" });
        }),
    ]),
  );
});
// A client may still be loading, or running an older version without a listener.
let pending;
self.addEventListener("message", (event) => {
  if (
    event.data?.type === "risklens-inbox-ready" &&
    pending &&
    event.source?.id === pending.client.id
  ) {
    pending.retry();
  }
});

function requestInbox(client, id, click) {
  return new Promise((resolve) => {
    const token = Date.now() + "-" + click;
    const ports = [];
    const finish = (ok) => {
      clearTimeout(timer);
      for (const port of ports) port.close();
      if (pending?.token === token) pending = undefined;
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 2000);
    const retry = () => {
      if (click !== latestClick || ports.length >= 4) return;
      const { port1, port2 } = new MessageChannel();
      ports.push(port1);
      port1.onmessage = (event) => {
        if (event.data === id) finish(true);
      };
      try {
        client.postMessage({ type: "risklens-open-inbox", id, token }, [port2]);
      } catch {
        finish(false);
      }
    };
    pending = { client, token, retry };
    retry();
  });
}

let latestClick = 0;
async function openInbox(id, click) {
  const path = "/?inbox=" + encodeURIComponent(id);
  const windows = await self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .catch(() => []);
  windows.sort(
    (a, b) =>
      Number(b.visibilityState === "visible") -
      Number(a.visibilityState === "visible"),
  );
  for (const client of windows) {
    if (click !== latestClick) return;
    const url = new URL(client.url);
    if (
      url.origin !== self.location.origin ||
      url.pathname !== "/" ||
      ["demo", "install", "languages"].some((key) =>
        url.searchParams.has(key),
      ) ||
      client.frameType === "nested"
    )
      continue;
    try {
      // A WebKit window can resume even when focus() rejects or remains pending.
      if (!client.focused) void client.focus().catch(() => {});
    } catch {
      // Still deliver to an already open window.
    }
    if (await requestInbox(client, id, click)) return;
    try {
      if (click !== latestClick || (await client.navigate(path))) return;
    } catch {
      // A discarded window cannot be focused or navigated.
    }
  }
  if (click === latestClick) await self.clients.openWindow(path);
}
self.addEventListener("notificationclick", (event) => {
  const id = event.notification.data?.id || event.notification.tag;
  event.notification.close();
  event.waitUntil(openInbox(id, ++latestClick));
});
