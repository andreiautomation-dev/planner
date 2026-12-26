// Offline shell for «Планировщик задач». Page files: network first (updates arrive at once), the saved copy when the site
// is offline, answers with an error or does not answer.
// Fonts: cache first. Requests to Google Apps Script are never cached.
const CACHE = "planner-shell-v59";
const PUSH = "planner-push"; // reminder settings of this phone: script address and its reminder secret
const SHELL = ["./", "./index.html", "./styles.css", "./app.js", "./notes.js", "./adapter.js", "./i18n.js", "./report.js", "./vendor/jspdf.umd.min.js", "./vendor/jspdf.plugin.autotable.min.js", "./vendor/Roboto-Regular.ttf", "./vendor/Roboto-Bold.ttf", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png"];
// «reload»: the files of a new version come from the server, not from the browser's 10-minute copy
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())); });
// only our own old copies: other apps on the same address keep theirs
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("planner-shell-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const WAIT = 5000; // ms to wait for the site before the saved copy is shown
let slowUntil = 0; // after the page itself came from the copy, its files come from there too: one version, no more waiting
async function page(req) {
  const c = await caches.open(CACHE);
  const saved = async () => (await c.match(req)) || (req.mode === "navigate" ? c.match("./index.html") : undefined);
  // «no-cache»: GitHub Pages lets the browser keep page files for 10 minutes; ask the server every time (a cheap check),
  // so a new version reaches the phone on the next start, not 10 minutes later
  // (a navigation request cannot take options, so it is rebuilt from its address)
  const net = fetch(req.mode === "navigate" ? new Request(req.url, { cache: "no-cache" }) : new Request(req, { cache: "no-cache" }))
    .then(async (r) => { if (r.ok) await c.put(req, r.clone()); return r; }); // an error page is never kept
  const wait = Date.now() < slowUntil && req.mode !== "navigate" ? 0 : WAIT;
  const first = await Promise.race([net.catch(() => null), new Promise((ok) => setTimeout(() => ok(null), wait))]);
  if (first && first.ok) return first;
  const copy = await saved();
  if (copy) { if (req.mode === "navigate") slowUntil = Date.now() + 15000; return copy; }
  return first || net;
}
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname.endsWith("script.google.com") || url.hostname.endsWith("googleusercontent.com")) return;
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req)) || fetch(req).then((r) => { if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r; })));
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith(page(req));
});

// Morning reminder: the script only wakes the phone (no content); the text is asked from the script with this phone's secret
self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    let n = { title: "Планировщик задач", body: "Откройте, чтобы посмотреть задачи на сегодня." };
    try {
      const r = await (await caches.open(PUSH)).match("./push-config");
      if (r) {
        const cfg = await r.json();
        if (cfg.lang === "en") n = { title: "Task planner", body: "Open to see the tasks for today." };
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
    // only a window of this app: another app on the same site (another folder) is not this one
    const scope = (self.registration && self.registration.scope) || "";
    for (const w of ws) if ("focus" in w && scope && String(w.url).startsWith(scope)) return w.focus();
    return self.clients.openWindow(scope || "./");
  }));
});
