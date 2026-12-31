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
function requestInbox(client, id) {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const finish = (ok) => {
      clearTimeout(timer);
      port1.close();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 1500);
    port1.onmessage = (event) => finish(event.data === id);
    try {
      client.postMessage({ type: "risklens-open-inbox", id }, [port2]);
    } catch {
      finish(false);
    }
  });
}

let latestClick = 0;
async function openInbox(id, click) {
  const path = "/?inbox=" + encodeURIComponent(id);
  const windows = await self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .catch(() => []);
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
      await client.focus();
      if (click !== latestClick || (await requestInbox(client, id))) return;
      if (click !== latestClick || (await client.navigate(path))) return;
    } catch {
      // A discarded window cannot be focused or navigated.
    }
  }
  if (click === latestClick) await self.clients.openWindow(path);
}
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openInbox(event.notification.tag, ++latestClick));
});
