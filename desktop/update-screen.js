// The Windows updater supplies the phase and transfer measurements.
class AlbatrossUpdateScreen extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        :host {
          color-scheme: light dark;
          --paper: light-dark(#fafaf8, #151615);
          --ink: light-dark(#191b19, #f3f4ef);
          --quiet: light-dark(#555b55, #afb6ac);
          --rule: light-dark(#daddd6, #363b36);
          display: grid; place-items: center; box-sizing: border-box;
          width: 100%; height: 100%; overflow: auto; color: var(--ink); background: var(--paper);
          font: 15px/1.4 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
          text-align: left; letter-spacing: normal; user-select: none;
        }
        :host([hidden]), [hidden] { display: none; }
        article { width: min(100%, 560px); padding: clamp(24px, 7vw, 48px); box-sizing: border-box; }
        header, footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        header { padding-bottom: 17px; border-bottom: 1px solid var(--rule); flex-wrap: wrap; }
        .brand { display: inline-flex; gap: 8px; align-items: center; font-size: 15px; font-weight: 650; letter-spacing: -.025em; }
        .brand img { width: 23px; height: 23px; border-radius: 6px; }
        .version, footer, .unit { font-variant-numeric: tabular-nums; color: var(--quiet); }
        .version { font-size: 12px; overflow-wrap: anywhere; }
        section { min-height: 136px; display: flex; flex-direction: column; justify-content: flex-end; }
        h1 { margin: 0; font-size: 20px; font-weight: 500; letter-spacing: -.035em; text-wrap: balance; }
        .reading { font: 400 clamp(58px, 13vw, 76px)/1.07 "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif;
          letter-spacing: -.075em; font-variant-numeric: tabular-nums; }
        .unit { font-size: .43em; margin-left: .16em; letter-spacing: -.055em; }
        section:has(.reading[hidden]) h1 { font-size: clamp(29px, 7vw, 40px); line-height: 1.13; }
        .track { margin: 18px 0 11px; height: 4px; background: var(--rule); border-radius: 4px; overflow: hidden; }
        .fill { height: 100%; border-radius: inherit; background: var(--ink); transform-origin: left center; transition: transform .24s linear; }
        .track:not([aria-valuenow]) .fill { width: 30%; animation: travel 1.7s ease-in-out infinite alternate; }
        @keyframes travel { from { transform: translateX(0); } to { transform: translateX(233%); } }
        footer { align-items: baseline; min-height: 18px; font-size: 13px; }
        footer span:last-child { white-space: nowrap; }
        @media (max-height: 290px) { article { padding-block: 14px; } section { min-height: 95px; } }
        @media (prefers-reduced-motion: reduce) {
          .fill { transition: none; }
          .track:not([aria-valuenow]) .fill { animation: none; }
        }
        @media (forced-colors: active) { .track { background: Canvas; outline: 1px solid CanvasText; } .fill { forced-color-adjust: none; background: Highlight; } }
      </style>
      <article>
        <header><span class="brand"><img src="icon.png" alt="">Albatross</span><span class="version"></span></header>
        <section>
          <h1 role="status" aria-live="polite" aria-atomic="true">Preparing update</h1>
          <div class="reading" aria-hidden="true" hidden><span class="number"></span><span class="unit">%</span></div>
        </section>
        <div class="track" role="progressbar" aria-label="Update progress" aria-valuemin="0" aria-valuemax="100"><div class="fill"></div></div>
        <footer><span class="detail"></span><span class="speed"></span></footer>
      </article>`;
  }

  render({ title, current, target, percent, detail = "", speed = "" }) {
    const root = this.shadowRoot;
    const heading = root.querySelector("h1");
    if (heading.textContent !== title) heading.textContent = title;
    root.querySelector(".version").textContent = [current, target].filter(Boolean).join(" → ");
    const value = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : null;
    const track = root.querySelector(".track");
    root.querySelector(".reading").hidden = value === null;
    if (value === null) track.removeAttribute("aria-valuenow");
    else {
      track.setAttribute("aria-valuenow", Math.round(value));
      root.querySelector(".number").textContent = Math.round(value);
    }
    root.querySelector(".fill").style.transform = value === null ? "" : `scaleX(${value / 100})`;
    root.querySelector(".detail").textContent = detail;
    root.querySelector(".speed").textContent = speed;
  }
}
customElements.define("albatross-update", AlbatrossUpdateScreen);
