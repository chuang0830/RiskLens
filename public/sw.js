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
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.openWindow(
      "/?inbox=" + encodeURIComponent(event.notification.tag),
    ),
  );
});
