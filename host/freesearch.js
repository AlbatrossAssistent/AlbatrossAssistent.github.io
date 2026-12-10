// Web search without a key or credits: DuckDuckGo's plain HTML results page, read like a browser would; when DuckDuckGo
// refuses or can't be reached (it often turns away data-center addresses like the Render server's), Bing's RSS results, and
// as the last resort Wikipedia's own search, which answers servers too. Used when Ollama's web
// search isn't available (no key, or its credits are used up): by the server (server.js) and, more reliably, from the PC itself
// (host/agent.js /agent/search), because search sites sometimes refuse data-center addresses but not a home connection.

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const ent = (s) => String(s).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, " ");
const strip = (h) => ent(String(h || "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

async function search(query, max = 6) {
  query = String(query || "").trim().slice(0, 300);
  if (!query) throw new Error("Empty query");
  const why = [];
  for (const [name, engine] of [["DuckDuckGo", duck], ["Bing", bing], ["Wikipedia", wiki]]) {
    try { const r = await engine(query, max); if (r.length) return r; why.push(name + ": no results"); }
    catch (e) { why.push(name + ": " + (e.cause?.code || e.message)); }
  }
  throw new Error(why.join("; "));
}

async function duck(query, max) {
  const r = await fetch("https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query), {
    headers: { "User-Agent": UA, "Accept-Language": "de-DE,de;q=0.9,en;q=0.8", Accept: "text/html" },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error("The free search answered " + r.status);
  const html = await r.text();
  const results = [];
  for (const chunk of html.split(/<div class="result results_links/).slice(1)) {
    if (/result--ad/.test(chunk.slice(0, 200))) continue;                       // ads
    const a = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(chunk);
    if (!a) continue;
    let url = ent(a[1]);
    const real = /[?&]uddg=([^&]+)/.exec(url);
    if (real) url = decodeURIComponent(real[1]);
    if (url.startsWith("//")) url = "https:" + url;
    if (!/^https?:\/\//.test(url) || /duckduckgo\.com\/y\.js/.test(url)) continue;
    const snip = /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(chunk);
    results.push({ title: strip(a[2]) || url, url, content: strip(snip && snip[1]).slice(0, 600) });
    if (results.length >= max) break;
  }
  if (!results.length && /anomaly|captcha|challenge/i.test(html)) throw new Error("The free search asked for a captcha");
  return results;
}

// Bing's results as RSS (title, link, description per item)
async function bing(query, max) {
  const r = await fetch("https://www.bing.com/search?format=rss&mkt=de-DE&setlang=de&cc=DE&count=" + Math.min(max + 2, 20) + "&q=" + encodeURIComponent(query), {
    headers: { "User-Agent": UA, "Accept-Language": "de-DE,de;q=0.9,en;q=0.8", Accept: "application/rss+xml, text/xml" },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error("answered " + r.status);
  const xml = await r.text(), results = [];
  for (const item of xml.split("<item>").slice(1)) {
    const tag = (t) => (new RegExp("<" + t + ">([\\s\\S]*?)</" + t + ">").exec(item) || [])[1] || "";
    const url = ent(tag("link")).trim();
    if (!/^https?:\/\//.test(url)) continue;
    results.push({ title: strip(tag("title")) || url, url, content: strip(tag("description")).slice(0, 600) });
    if (results.length >= max) break;
  }
  return results;
}

// Wikipedia's search (articles only, but it answers servers); German first, then English
async function wiki(query, max) {
  const results = [];
  for (const lang of ["de", "en"]) {
    const r = await fetch("https://" + lang + ".wikipedia.org/w/api.php?action=query&list=search&format=json&srprop=snippet&srlimit=" + max + "&srsearch=" + encodeURIComponent(query), {
      headers: { "User-Agent": "AlbatrossAssistant/1.0 (personal assistant; search fallback)" }, signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) continue;
    const j = await r.json().catch(() => ({}));
    for (const x of j.query?.search || []) results.push({ title: x.title, url: "https://" + lang + ".wikipedia.org/wiki/" + encodeURIComponent(x.title.replace(/ /g, "_")), content: strip(x.snippet).slice(0, 600) });
    if (results.length) break;
  }
  return results.slice(0, max);
}

module.exports = { search, duck, bing, wiki };
