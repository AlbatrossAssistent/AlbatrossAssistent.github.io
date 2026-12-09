// Makes public/welcome.html from the landing page (index.html at the top of the site): the scroll-through intro the Android
// and Windows apps show once before the sign-in screen (app.js gateShow). The Windows app only carries public/, so the page
// is copied in with its links pointed at the right places (Lenis comes from public/vendor), the site menu and the web-only
// buttons hidden, and "Start now" turned into "Continue" (it remembers that the intro was seen and goes on to signing in).
// tools/bump.js runs this, so it follows the landing page.
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), SITE = "https://albatrossassistent.github.io/";
let h = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
h = h.replace(/(src|href)="public\/"/g, '$1="./" data-continue')
  .replace(/(src|href)="public\//g, '$1="./')
  .replace('location.replace("public/"', 'location.replace("./"')
  .replace(/href="((?:contact|privacy|terms)\.html|guides\/)"/g, `href="${SITE}$1"`);
const add = `
<!-- welcome.html: made by tools/welcome.js from index.html; change the landing page, not this file -->
<style>.nav .links, .nav .btn, .web-only { display: none !important; }</style>
<script>
// remembers that the intro was seen and goes on to signing in; the play button calls it after its fade-out
window.welcomeContinue = () => { try { localStorage.setItem("burrow.welcomeSeen", "true"); } catch {} location.replace("./"); };
document.querySelectorAll("[data-continue]").forEach((a) => {
  if (/Start now/.test(a.textContent)) a.textContent = "Continue →";
  a.addEventListener("click", (e) => { e.preventDefault(); window.welcomeContinue(); });
});
</script>
</body>`;
h = h.replace(/<\/body>/, add);
fs.writeFileSync(path.join(ROOT, "public", "welcome.html"), h);
console.log("public/welcome.html written");
