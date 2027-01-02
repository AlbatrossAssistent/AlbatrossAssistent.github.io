// Moonbase service worker:
// - makes the app installable and lets it open without a connection (the page itself, never your chats or answers),
// - keeps sending files to your PC after the page was closed (best effort: the browser decides how long a worker may run).
importScripts("xfer.js");

const CACHE = "albatross-shell-v103";
const SHELL = ["./", "index.html", "language.js", "de.js", "app.css", "beam.css", "glass.css", "feel.css", "struck.js", "feel.js", "wallpaper-light.svg", "wallpaper-dark.svg", "waves.js", "moon.js", "liquid-glass.js", "icons.js", "app.js", "whatsapp.js", "whatsapp.css", "beamfiles.js", "beamchat.js", "account.js", "network.js", "notes.js", "mail.js", "music.js", "sound.js", "tour.js", "guide.js", "guide.css", "guides.js", "guides.css", "voice.js", "speechwave.js", "hub.js", "monitor.js", "tasks.js", "log.js", "remote.js", "spare.js", "button-feedback/tap.css", "button-feedback/tap.js", "shortcuts.js", "learning.css", "learning-data.js", "learning-engine.js", "learning-lab.js", "learning.js", "aigames.js", "motion.js", "party.js", "party.css", "card-ai.js", "card-screen.js", "lies-art.js", "peter-engine.js", "lies-engine.js", "lies.js", "lies.css", "quartett-engine.js", "quartett.js", "quartett.css", "quartett.json", "quartett.html", "nightjar.js", "nightjar.css", "nightjar-mask.svg", "nightjar-wolf.svg", "qr.js", "ringread.js", "ringcode.js", "ringscan.js", "list.js", "storage.js", "board.js", "board.css", "vault.js", "vault.css", "viewer3d.js", "gencards.js", "gencards.css", "scenes.js", "starfield.js", "orb.js", "xfer.js", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Pages and scripts of the app: the live version when there's a connection, the saved one without.
// Everything else (the server, the PC, Ollama, fonts) is never touched.
const SHELL_URLS = new Set(SHELL.map((u) => new URL(u, self.registration.scope).href));
self.addEventListener("fetch", (e) => {
  const r = e.request, url = new URL(r.url);
  if (r.method !== "GET" || url.origin !== location.origin || r.headers.has("range")) return;
  const plain = url.origin + url.pathname;
  if (!SHELL_URLS.has(plain) && !(r.mode === "navigate" && plain.startsWith(self.registration.scope))) return;
  e.respondWith(fetch(r).then((res) => {
    if (res.ok && res.type === "basic") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(r, copy)).catch(() => {}); }
    return res;
  }).catch(() => caches.match(r, { ignoreSearch: true }).then((hit) => hit || (r.mode === "navigate" ? caches.match("index.html") : Response.error()))));
});

// Unfinished files: carry on when the browser says we're online, or when the page tells us it's closing.
self.addEventListener("sync", (e) => {
  if (e.tag === "albatross-upload") e.waitUntil(AlbatrossXfer.runPending({ rounds: 60, wait: 3000 }).then((ok) => { if (!ok) throw new Error("unfinished"); }));
});
self.addEventListener("message", (e) => {
  if (e.data && e.data.t === "resume") e.waitUntil(AlbatrossXfer.runPending({ rounds: 60, wait: 3000 }));
});
