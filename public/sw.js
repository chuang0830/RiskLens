self.addEventListener("push", (event) => {
  const { body, id } = event.data.json();
  event.waitUntil(
    self.registration.showNotification("RiskLens", {
      body,
      tag: id,
      icon: "/icon-192.png",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/?inbox"));
});
