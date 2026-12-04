/* eFootballMarket website notification worker. There is no background push. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function safeNotificationPath(raw) {
  if (typeof raw !== "string") return "/notifications";
  const path = raw.trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.length > 2048 ||
      /[\\\u0000-\u001f\u007f]/.test(path) || /%(?:2f|5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(path)) {
    return "/notifications";
  }
  try {
    const pathname = decodeURIComponent(path.split(/[?#]/, 1)[0]);
    if (pathname.includes("%") || /(^|\/)\.{1,2}(\/|$)/.test(pathname) ||
        /^\/(?:api|_next)(?:\/|$)/i.test(pathname) ||
        /^\/auth\/callback(?:\/|$)/i.test(pathname)) return "/notifications";
    if (new URL(path, self.location.origin).origin !== self.location.origin) return "/notifications";
    return path;
  } catch {
    return "/notifications";
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = safeNotificationPath(event.notification.data?.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
      // Always re-open the private inbox under the browser's CURRENT session;
      // never place the notification body in a URL or bypass server auth.
      const existing = clients.find((client) => new URL(client.url).origin === self.location.origin);
      if (existing) {
        await existing.focus();
        return existing.navigate(targetUrl);
      }
      return self.clients.openWindow?.(targetUrl);
    })
  );
});
