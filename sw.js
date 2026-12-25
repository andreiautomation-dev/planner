// Offline shell for «Планировщик задач». Page files: network first (updates arrive at once), cache when offline.
// Fonts: cache first. Requests to Google Apps Script are never cached.
const CACHE = "planner-shell-v56";
const PUSH = "planner-push"; // reminder settings of this phone: script address and its reminder secret
const SHELL = ["./", "./index.html", "./styles.css", "./app.js", "./notes.js", "./adapter.js", "./i18n.js", "./report.js", "./vendor/jspdf.umd.min.js", "./vendor/jspdf.plugin.autotable.min.js", "./vendor/Roboto-Regular.ttf", "./vendor/Roboto-Bold.ttf", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== PUSH).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname.endsWith("script.google.com") || url.hostname.endsWith("googleusercontent.com")) return;
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req)) || fetch(req).then((r) => { c.put(req, r.clone()); return r; })));
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith(
    // «no-cache»: GitHub Pages lets the browser keep page files for 10 minutes; ask the server every time (a cheap check),
    // so a new version reaches the phone on the next start, not 10 minutes later
    // (a navigation request cannot take options, so it is rebuilt from its address)
    fetch(req.mode === "navigate" ? new Request(req.url, { cache: "no-cache" }) : new Request(req, { cache: "no-cache" })).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return r; })
      .catch(() => caches.match(req).then((r) => r || caches.match("./index.html")))
  );
});

// Morning reminder: the script only wakes the phone (no content); the text is asked from the script with this phone's secret
self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    let n = { title: "Планировщик задач", body: "Откройте, чтобы посмотреть задачи на сегодня." };
    try {
      const r = await (await caches.open(PUSH)).match("./push-config");
      if (r) {
        const cfg = await r.json();
        const j = await (await fetch(cfg.url, { method: "POST", redirect: "follow", body: JSON.stringify({ tool: "push_text", input: { secret: cfg.secret } }) })).json();
        if (j && j.payload && j.payload.title) n = j.payload;
      }
    } catch (err) {}
    await self.registration.showNotification(n.title, { body: n.body, icon: "./icon-192.png", tag: "planner-morning", renotify: true, data: { url: "./" } });
  })());
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ws) => {
    for (const w of ws) if ("focus" in w) return w.focus();
    return self.clients.openWindow("./");
  }));
});
