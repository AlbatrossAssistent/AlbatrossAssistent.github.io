// The app's self-check: the same checks the developer smoke test runs (test/smoke.js, headless Chrome before every push), and
// the Windows app runs after every update on the user's PC (desktop/main.js), in a hidden window with a throwaway profile, so
// nothing of the user's chats or settings is touched. albatrossSelfTest(w) takes the app's window and returns { checks, errors }.
window.albatrossSelfTest = async function (w) {
  const d = w.document, ev = (s) => w.eval(s), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const R = { checks: [], errors: [] };
  const ok = (name, cond, info) => R.checks.push({ name, ok: !!cond, info: info == null ? "" : String(info).slice(0, window.selfTestOnly ? 4000 : 200) });
  // a check passes when it returns true or nothing; a returned message (or false) is a failure
  // while debugging, window.selfTestOnly = /a name/ runs only the checks whose name matches
  const tryIt = async (name, fn) => { if (window.selfTestOnly && !window.selfTestOnly.test(name)) return; try { const v = await fn(); ok(name, v === true || v === undefined, v === true || v === undefined ? "" : v === false ? "failed" : v); } catch (e) { ok(name, false, e.message); } };
  await tryIt("app started (setView, md, S exist)", () => typeof w.setView === "function" && typeof ev("md") === "function" && !!ev("S"));
  await tryIt("app version is set", () => /^\d{4}-\d\d-\d\d\.\d+$/.test(ev("APP_VERSION")) || ev("APP_VERSION"));
  for (const v of ["home", "chat", "notes", "mail", "hub", "monitor", "remote", "agent", "jarvis", "pc", "browser"]) {
    await tryIt("open page: " + v, async () => { w.setView(v); await sleep(120); return true; });
  }
  await tryIt("Learning opens from Home and reviews ten offline answers", () => {
    w.setView("home");
    d.querySelector('.hm-row[data-go="learning"]').click();
    const page = d.querySelector("#learningPage");
    const click = selector => page.querySelector(selector).click();
    if (page.querySelectorAll("[data-subject]").length < 6) return false;
    click('[data-subject="Maths"]');
    if (page.querySelectorAll("[data-mode]").length < 7) return false;
    page.querySelector("#lrModel").value = "";
    click('[data-mode="plot"]');
    click('[data-lr="start"]');
    for (let i = 0; i < 10; i++) {
      if (!page.querySelector(".lr-grid canvas")) return false;
      click('[data-lr="reveal"]');
      if (i < 9) click('[data-lr="next"]');
    }
    const reviewed = page.querySelectorAll("details").length === 10 && page.querySelector("meter")?.value === 0;
    click('[data-lr="next"]');
    return reviewed && !!page.querySelector(".lr-grid canvas");
  });
  await tryIt("AI games opens both Nightjar games from Home", () => {
    w.setView("home");
    d.querySelector('[data-go="nightjar"]').click();
    const root = d.querySelector("#agBody").firstElementChild.shadowRoot;
    return ["Werewolf", "Impostor"].every(name => !!root.querySelector('[data-game="' + name + '"]'));
  });
  await tryIt("home is a launcher: the sidebar beside it (no top bar or side panel), one box that finds tools or asks the AI, every tool listed", async () => {
    w.setView("home"); await sleep(60);
    const hidden = (sel) => { const e = d.querySelector(sel); return !e || w.getComputedStyle(e).display === "none"; };
    const all = ["chat", "image", "beam", "mail", "print", "jarvis", "notes", "hub", "monitor", "remote", "browser", "connect", "settings"].every((k) => !!d.querySelector(".hm-row[data-go=" + k + "]"));
    const ta = d.querySelector(".hm-cmd textarea");
    ta.value = "remo"; ta.dispatchEvent(new w.Event("input")); await sleep(20);
    const shown = [...d.querySelectorAll(".hm-row")].filter((r) => !r.hidden).map((r) => r.dataset.go);
    const picked = d.querySelector(".hm-row.on");
    ta.value = "how tall is the eiffel tower"; ta.dispatchEvent(new w.Event("input")); await sleep(20);
    const sentence = [...d.querySelectorAll(".hm-row")].every((r) => !r.hidden) && !d.querySelector(".hm-row.on");
    ta.value = ""; ta.dispatchEvent(new w.Event("input"));
    return !hidden("#sidebar") && hidden("main > .topbar") && hidden("#sidePanel") && all && !d.querySelector("[data-go=agent]")
      && shown.length === 1 && shown[0] === "remote" && picked && picked.dataset.go === "remote" && sentence
      && ta.getBoundingClientRect().top < w.innerHeight || JSON.stringify({ shown, sentence });
  });
  await tryIt("live scenes preserve the model wallpaper and hide for plain backgrounds", () => {
    const previous = ev("({ bgStyle: S.bgStyle, wall: S.wall })");
    try {
      ev('S.bgStyle = "waves"; S.wall = { id: "ocean", liveMotion: true }; applyAppearance()');
      const buttons = d.querySelectorAll("#liveScenes button");
      buttons[1].click();
      d.querySelector("#liveScenes input").click();
      const changed = ev('S.wall.id === "ocean" && S.wall.live === "aurora" && S.wall.liveMotion === false');
      const selected = buttons[1].getAttribute("aria-pressed") === "true";
      ev('S.bgStyle = "plain"; applyAppearance()');
      return buttons.length === 3 && changed && selected &&
        ["#liveScenes", "#waves"].every(id => w.getComputedStyle(d.querySelector(id)).display === "none");
    } finally {
      Object.assign(ev("S"), previous);
      ev("saveSettings(); applyAppearance()");
    }
  });
  await tryIt("background is a live wallpaper on black (no old shapes or stars)", () => {
    const waves = d.querySelector("#waves"), sky = w.getComputedStyle(d.querySelector("#sky")).display;
    return d.documentElement.dataset.bg === "waves" && w.getComputedStyle(d.body).backgroundColor === "rgb(0, 0, 0)"
      && (!waves || w.getComputedStyle(waves).display === "block") && !d.querySelector("#orbs") && sky === "none"
      && d.querySelector("#bgStyle").value === "waves" || JSON.stringify({ bg: d.documentElement.dataset.bg, sky, waves: !!waves });
  });
  await tryIt("appearance names black and white themes", () => {
    const options = [...d.querySelectorAll("#theme option")].map((o) => o.textContent);
    return options.includes("White (light mode)") && options.includes("Black (dark mode)");
  });
  await tryIt("light mode keeps the waves on white; Plain turns them off", () => {
    w.setView("chat");
    ev('S.theme = "light"; applyAppearance()');
    const light = d.documentElement.dataset.bg === "waves" && w.getComputedStyle(d.body).backgroundColor === "rgb(255, 255, 255)";
    ev('S.bgStyle = "plain"; applyAppearance()');
    const waves = d.querySelector("#waves"), plain = d.documentElement.dataset.bg === "plain" && w.getComputedStyle(d.body).backgroundImage === "none"
      && (!waves || w.getComputedStyle(waves).display === "none");
    ev('S.bgStyle = "shapes"; applyAppearance()');      // an old choice from before the waves
    const old = d.documentElement.dataset.bg === "waves";
    ev('delete S.bgStyle; applyAppearance()');
    return light && plain && old || JSON.stringify({ light, plain, old });
  });
  await tryIt("Beam: devices tab, private contacts, notifications from the top", async () => {
    ev('openFiles("people")');
    await sleep(150);
    const ok1 = !!d.querySelector("#addForm #cidInput") && !d.querySelector("#pubOn") && !d.querySelector("#peopleList") && !!d.querySelector("#devList") && !!d.querySelector("#contactList");
    ev('notify("smoke", { title: "Smoke test", text: "card", actions: [["OK", () => {}, true]] })');
    ev('toast("Hello from the top")');
    await sleep(400);
    const card = d.querySelector('#offers [data-key="smoke"]'), t = d.querySelector("#toast").getBoundingClientRect();
    const ok2 = !!card && card.getBoundingClientRect().top < 200 && t.top < 120;
    ev('notify("smoke", null); document.querySelector("#filesDlg").close()');
    if (!(ok1 && ok2)) throw new Error(JSON.stringify({ ok1, ok2, card: !!card, cardTop: card && card.getBoundingClientRect().top, toastTop: t.top }));
    return true;
  });
  await tryIt("WhatsApp has its own linked-tab view and Print opens the manual dialog", async () => {
    w.setView("home"); await sleep(80);
    if (!d.querySelector('.hm-row[data-go="whatsapp"]') || !d.querySelector("#whatsappDlg") || !w.whatsapp?.open) return "Missing WhatsApp connection";
    d.querySelector('.hm-row[data-go=print]').click(); await sleep(150);
    const dlg = d.querySelector("#printDlg"), ok = dlg.open && !d.body.classList.contains("agent-view") && !!d.querySelector("#prPrinter") && d.querySelector("#prGo").disabled;
    ev('prChoose({ name: "letter.pdf", size: 1234, blob: new Blob(["x"]), from: "This device" })');
    const chosen = !d.querySelector("#prChosen").hidden && /letter.pdf/.test(d.querySelector("#prChosen").textContent);
    dlg.close();
    return (ok && chosen) || JSON.stringify({ open: dlg.open, ok, chosen });
  });
  await tryIt("mail: manual reply/forward plus the Agent beside it; icon rail; gold sparks", async () => {
    w.setView("mail"); await sleep(150);
    ev('appSky.draw(1000, { palette: "gold", dark: true }); appSky.draw(1100, { palette: "gold", dark: false }); appSky.draw(1200, { palette: "night" })');
    d.querySelector("#sidebar").style.transition = "none"; ev("S.sideRail = true; applyRail()"); const railOk = w.getComputedStyle(d.querySelector("#goHome")).fontSize === "0px" && d.querySelector("#sidebar").getBoundingClientRect().width < 90; ev("S.sideRail = false; applyRail()"); d.querySelector("#sidebar").style.transition = "";
    if (!railOk) return "closed sidebar still shows labels";
    if (!d.querySelector("#mailPage .mail-ai textarea")) return "no Agent next to the mail";
    return !!d.querySelector("#mlNew") && !d.querySelector("#mlAsk") && !/AI next to it/.test(d.querySelector("#mailPage").textContent) || "AI parts still in Mail";
  });
  ev('setView("chat")');
  await tryIt("the version shows in the sidebar", () => /^Version \d{4}-\d\d-\d\d\.\d+$/.test(d.querySelector("#appVer").textContent) || "shows: " + d.querySelector("#appVer").textContent);
  await tryIt("tilt gravity is right whichever angle the browser reports", () => {
    const t = (beta, gamma, angle, land) => w.createPolygonField(d.createElement("div")).tilt(beta, gamma, angle, land).map((v) => Math.round(v * 100) / 100).join(",");
    const cases = [
      ["portrait upright", t(90, 0, 0, false), "0,1"],
      ["portrait, leaning back a little", t(45, 0, 0, false), "0,0.71"],
      ["tilted to the right, held flat", t(0, 30, 0, false), "0.5,0"],
      ["iOS-style: angle 90 in a tall window", t(90, 0, 90, false), "0,1"],
      ["angle 270 in a tall window", t(90, 0, 270, false), "0,1"],
      ["sideways, turned counter-clockwise", t(0, -90, 90, true), "0,1"],
      ["sideways, turned clockwise (-90)", t(0, 90, -90, true), "0,1"],
      ["angle 0 in a wide window", t(0, -90, 0, true), "0,1"],
    ];
    const bad = cases.filter(([, got, want]) => got !== want);
    return !bad.length || JSON.stringify(bad);
  });
  await tryIt("picture progress uses reported steps and waits for a valid preview", async () => {
    const view = w.generationCard(768, 512), card = view.card;
    d.body.append(card);
    try {
      const track = card.querySelector('[role="progressbar"]');
      view.update("Loading model", "Waiting for the PC");
      if (track.hasAttribute("aria-valuenow")) return false;
      view.update("Drawing image", "Step 2 of 8", 25);
      if (track.getAttribute("aria-valuenow") !== "25" || card.querySelector(".gen-value").textContent !== "25%") return false;
      const canvas = d.createElement("canvas");
      view.preview(canvas.toDataURL("image/png").split(",")[1], "image/png");
      for (let i = 0; i < 10 && !card.querySelector(".gprev"); i++) await sleep(20);
      return card.querySelector(".gen-stage").style.aspectRatio === "768 / 512" &&
        card.classList.contains("has-preview") && card.querySelector(".gprev").naturalWidth === canvas.width;
    } finally { view.stop(); card.remove(); }
  });
  await tryIt("settings open", async () => { ev("openSettings()"); await sleep(100); const open = d.querySelector("#settings").open; d.querySelector("#settings").close(); return open; });
  await tryIt("markdown renders code blocks", () => { const f = "\x60".repeat(3); return /class="code"/.test(w.md("**index.html**\n" + f + "html\n<p>hi</p>\n" + f)); });
  await tryIt("maths and arrows render", () => { const h = ev('md("go $\\\\rightarrow$ now -> then :white_check_mark:")'); return /→/.test(h) && /✅/.test(h) || h; });
  await tryIt("code player bundles a project", () => /data:text\/javascript/.test(w.bundleFiles([{ name: "index.html", code: "<script src=\"a.js\"></" + "script>" }, { name: "a.js", code: "console.log(1)" }], 0)));
  await tryIt("music builds a song and a MIDI file", async () => { const s = w.musicTest.buildSong({ title: "t", bpm: 120, bars: 2, tracks: [{ name: "p", instrument: "piano", loop: true, notes: "(C4/0.5 E4/0.5)x2 [C4 E4 G4]/2" }], drums: { kick: "x...", snare: "", clap: "", hat: "", openhat: "" } }); const b = await w.musicTest.midiFile(s).arrayBuffer(); return b.byteLength > 50 && new TextDecoder().decode(new Uint8Array(b).slice(0, 4)) === "MThd"; });
  await tryIt("remote desktop draws its screen, keys and controls, and has a Home tile", async () => {
    w.setView("remote"); await sleep(120);
    const ok = !!d.querySelector("#rdStage #rdImg") && d.querySelectorAll("#rdKeys [data-combo]").length >= 10 && !!d.querySelector("#rdQual") && !!d.querySelector("#goRemote")
      && w.getComputedStyle(d.querySelector("#remotePage")).display !== "none" && w.getComputedStyle(d.querySelector(".messages")).display === "none";
    w.setView("home"); await sleep(60);
    return ok && !!d.querySelector(".hm-row[data-go=remote]") && w.getComputedStyle(d.querySelector("#remotePage")).display === "none";
  });
  await tryIt("Remote Desktop stops hidden streams and resumes only an open viewer", async () => {
    const saved = { rtc: w.RTCPeerConnection, stream: w.pcStream, connected: ev("connected") };
    const hiddenProperty = Object.getOwnPropertyDescriptor(d, "hidden");
    const streams = [], peers = [];
    let hidden = true;
    const visibility = value => { hidden = value; d.dispatchEvent(new w.Event("visibilitychange")); };
    try {
      Object.defineProperty(d, "hidden", { configurable: true, get: () => hidden });
      ev("connected = true");
      w.pcStream = async (_path, _body, signal) => {
        streams.push(signal);
        return new w.Response(new w.ReadableStream({ start(c) {
          signal.addEventListener("abort", () => c.close(), { once: true });
        } }));
      };
      w.RTCPeerConnection = undefined;
      w.setView("remote");
      if (streams.length) return false;
      visibility(false); visibility(false);
      if (streams.length !== 1 || streams[0].aborted) return false;
      visibility(true);
      if (!streams[0].aborted) return false;
      // Background the next session during video negotiation, while preview pictures are arriving.
      w.RTCPeerConnection = class {
        constructor() { peers.push(this); }
        addTransceiver() { return {}; }
        createDataChannel() { return {}; }
        createOffer() { return new Promise(() => {}); }
        close() { this.closed = true; }
      };
      visibility(false);
      w.dispatchEvent(new w.Event("pagehide"));
      if (peers.length !== 1 || !peers[0].closed || streams.length !== 2 || !streams[1].aborted) return false;
      visibility(false);
      if (streams.length !== 2) return false;
      w.dispatchEvent(new w.Event("pageshow"));
      if (streams.length !== 3 || peers.length !== 2) return false;
      visibility(true); w.setView("home"); visibility(false);
      return streams.length === 3 && streams.every(signal => signal.aborted) && peers.every(pc => pc.closed);
    } finally {
      w.setView("home");
      if (hiddenProperty) Object.defineProperty(d, "hidden", hiddenProperty); else delete d.hidden;
      w.dispatchEvent(new w.Event("pageshow"));
      w.pcStream = saved.stream; w.RTCPeerConnection = saved.rtc; ev("connected = " + saved.connected);
    }
  });
  await tryIt("VS Code tool: the PC fits VS Code's window to this screen, only that window is shown and used, VS Code's keys, and it goes back on leaving", async () => {
    const saved = { rtc: w.RTCPeerConnection, stream: w.pcStream, call: w.pcCall, connected: ev("connected") };
    try {
      w.RTCPeerConnection = class { constructor() { throw Error("app mode must not start live video"); } };
      ev("connected = true");
      const calls = [], bodies = [], screens = [{ i: 0, name: "Main", x: 0, y: 0, w: 2560, h: 1440 }, { i: 90, name: "app:vscode", x: 942, y: 14, w: 676, h: 1411, app: "VS Code" }];
      w.pcStream = async (_path, body, signal) => { bodies.push(body); return new w.Response(new w.ReadableStream({ start(c) {
        c.enqueue(new w.TextEncoder().encode(JSON.stringify({ screens, screen: 90 }) + "\n"));
        signal.addEventListener("abort", () => c.close(), { once: true });
      } })); };
      w.pcCall = async (path, body) => {
        if (path !== "/pc/desk") throw Error("Unexpected request " + path);
        calls.push(body);
        if (body.t === "app" && body.action === "open") return { screen: 90, display: "app:vscode", screens, zoom: 2, zoomed: true };
        return body.t === "app" ? { back: 1 } : { ok: true };
      };
      w.vscodeOpen(); await sleep(150);
      const open = calls.find((c) => c.t === "app" && c.action === "open");
      if (!open || open.app !== "vscode" || !(open.w > 100 && open.h > 100)) return "the PC wasn't asked to fit VS Code: " + JSON.stringify(calls);
      if (d.querySelector("#remotePage .rd-title").textContent !== "VS Code") return "title " + d.querySelector("#remotePage .rd-title").textContent;
      if (!bodies.length || bodies[0].display !== "app:vscode") return "the pictures aren't VS Code's window: " + JSON.stringify(bodies);
      if (!d.querySelector("#goVSCode").classList.contains("on") || d.querySelector("#goRemote").classList.contains("on")) return "the sidebar doesn't show VS Code as open";
      const cmd = d.querySelector('#rdKeys [data-combo="ctrl+shift+p"]');
      if (!cmd || cmd.textContent !== "Commands" || d.querySelector('#rdKeys [data-combo="win+d"]')) return "VS Code's keys aren't in the bar";
      cmd.click(); await sleep(30);
      const combo = calls.find((c) => c.combo === "ctrl+shift+p" || (c.events || []).some((e) => e.combo === "ctrl+shift+p"));
      if (!combo || combo.display !== "app:vscode") return "a shortcut didn't go to VS Code's window: " + JSON.stringify(combo);
      d.querySelector("#goRemote").click(); await sleep(80);
      if (!calls.some((c) => c.t === "app" && c.action === "close")) return "leaving didn't give the window back";
      if (d.querySelector("#remotePage .rd-title").textContent !== "Remote desktop") return "Remote desktop still in VS Code mode";
      return true;
    } finally {
      w.setView("home");
      w.pcStream = saved.stream; w.pcCall = saved.call; w.RTCPeerConnection = saved.rtc; ev("connected = " + saved.connected);
    }
  });
  await tryIt("Remote Desktop brings a chosen window onto the screen being viewed", async () => {
    const saved = { rtc: w.RTCPeerConnection, stream: w.pcStream, call: w.pcCall, connected: ev("connected") };
    try {
      w.RTCPeerConnection = undefined; ev("connected = true");
      const calls = [], screens = [{ i: 0, name: "Main", w: 1920, h: 1080 }, { i: 1, name: "Left", w: 1280, h: 800 }];
      w.pcStream = async (_path, _body, signal) => new w.Response(new w.ReadableStream({
        start(c) {
          c.enqueue(new w.TextEncoder().encode(JSON.stringify({ screen: 1, screens }) + "\n"));
          signal.addEventListener("abort", () => c.close(), { once: true });
        }
      }));
      w.pcCall = async (path, body) => {
        if (path !== "/pc/desk") throw Error("Unexpected request");
        calls.push(body);
        return body.t === "windows" ? { windows: [{ key: "12-34", title: "Budget <draft>" }] } : { ok: true };
      };
      w.setView("remote"); await sleep(20);
      d.querySelector("#rdTab").click(); d.querySelector("#rdFindWindow").click(); await sleep(0);
      const select = d.querySelector("#rdWindow"), bring = d.querySelector("#rdBring");
      if (select.options[1]?.text !== "Budget <draft>" || !bring.disabled) return false;
      select.value = "12-34"; select.dispatchEvent(new w.Event("change")); bring.click(); await sleep(0);
      return calls.length === 2 && calls[1].key === "12-34" && calls[1].display === "Left" &&
        calls[1].t === "bringWindow" && d.querySelector("#rdDrawer").hidden;
    } finally {
      w.setView("home"); w.pcStream = saved.stream; w.pcCall = saved.call;
      w.RTCPeerConnection = saved.rtc; ev("connected = " + saved.connected);
    }
  });
  await tryIt("picture-mode input stays ordered on slow connections with new and older hosts", async () => {
    const saved = { rtc: w.RTCPeerConnection, stream: w.pcStream, call: w.pcCall, connected: ev("connected") };
    try {
      w.RTCPeerConnection = undefined;
      ev("connected = true");
      for (const batch of [true, false]) {
        const requests = [];
        let release;
        w.pcStream = async (_path, _body, signal) => new w.Response(new w.ReadableStream({
          start(c) {
            const meta = { screen: 0, screens: [{ i: 0, w: 800, h: 600 }] };
            if (batch) meta.inputBatch = true;
            c.enqueue(new w.TextEncoder().encode(JSON.stringify(meta) + "\n"));
            signal.addEventListener("abort", () => c.close(), { once: true });
          }
        }));
        w.pcCall = async (path, body) => {
          if (path === "/pc/desk" && requests.push(body) === 1) await new Promise(resolve => { release = resolve; });
          return {};
        };
        w.setView("remote"); await sleep(20);
        const combo = name => d.querySelector('#rdKeys [data-combo="' + name + '"]').click();
        combo("tab"); await sleep(0);
        if (!release) return false;
        for (const name of ["enter", "esc", "ctrl+z"]) combo(name);
        release(); await sleep(0);
        const received = requests.flatMap(r => r.events || [r]).map(e => e.combo);
        w.setView("home");
        if (received.join() !== "tab,enter,esc,ctrl+z" || requests.length !== (batch ? 2 : 4)) return false;
      }
      return true;
    } finally {
      w.setView("home"); w.pcStream = saved.stream; w.pcCall = saved.call;
      w.RTCPeerConnection = saved.rtc; ev("connected = " + saved.connected);
    }
  });
  await tryIt("Vault: make it, lock a file away, lock, a wrong password is refused, the right one opens it; files go in and out only when confirmed; pictures preview", async () => {
    // a PC in memory (the real one, host/vault.js, is tested against this same code in test/vault.js)
    const keep = w.pcCall, T = w.Vault._test; T.setIter(1000); const store = { key: null, index: "", rev: 0, pieces: {} }, seen = [];
    let vname = "", tries = 0;
    // signed in: the account's vault key (public/account.js keeps it with the account)
    const keepAcct = w.albAcct, AK = crypto.getRandomValues(new Uint8Array(32));
    w.albAcct = { ...(keepAcct || {}), vaultKey: async () => AK.slice() };
    const shaHex = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, "0")).join("");
    w.pcCall = async (path, b) => {
      const op = path.split("/").pop(); seen.push(JSON.stringify(b));
      if (op === "list") return { vaults: store.key ? [{ name: vname, size: 1000, at: Date.now() }] : [] };
      if (op !== "init" && store.key && b.vault !== vname) throw new Error("wrong vault " + b.vault);
      if (op === "meta") return store.key ? { exists: true, salt: store.key.salt, iter: store.key.iter, acct: store.key.acct, aid: store.key.aid, checked: true, left: 10 - tries } : { exists: false };
      if (op === "init") { vname = b.vault; store.key = { salt: b.salt, iter: b.iter, wrapped: b.wrapped, check: b.check, acct: b.acct, aid: b.aid }; if (!b.acct) throw new Error("not tied to the account"); return { ok: true }; }
      if (op === "open") {
        if ((await shaHex(b.proof)) === store.key.check) { tries = 0; return { wrapped: store.key.wrapped, rev: store.rev }; }
        tries++; throw new Error(`That isn't the vault password. ${10 - tries} tries left before this vault destroys itself.`);
      }
      if (op === "index") return { rev: store.rev, data: store.index };
      if (op === "setindex") { if (b.rev !== store.rev) throw new Error("The vault changed on another device"); store.index = b.data; return { rev: ++store.rev }; }
      if (op === "put") { store.pieces[b.id + "/" + b.n] = b.data; return { ok: true }; }
      if (op === "get") return { data: store.pieces[b.id + "/" + b.n] };
      if (op === "ids") return { ids: [] };
      if (op === "del") return { ok: true };
      throw new Error("unexpected " + op);
    };
    const page = () => d.querySelector("#vaultPage"), until = async (f) => { for (let i = 0; i < 300 && !f(); i++) await sleep(30); return f(); };
    const type = (sel, v) => { page().querySelector(sel).value = v; };
    try {
      T.reset(); w.setView("vault");
      if (!(await until(() => page().querySelector("#vlP1")))) return "no create form: " + page().textContent.slice(0, 120);
      type("#vlName", "Papers"); type("#vlP1", "a good vault pw"); type("#vlP2", "a good vault pw"); page().querySelector("#vlForm").requestSubmit();
      if (!(await until(() => page().querySelector("#vlAdd")))) return "not unlocked after making it: " + page().textContent.slice(0, 160);
      if (vname !== "Papers" || !/Papers/.test(page().querySelector("h2").textContent)) return "the vault's name: " + vname;
      await T.addFiles([new w.File(["top secret 123"], "passport scan.txt", { type: "text/plain" })]); T.render();
      if (!/passport scan\.txt/.test(page().textContent)) return "the file isn't listed";
      if (seen.some((t) => /a good vault pw|top secret|passport/.test(t))) return "the password, a name or the contents went to the PC";
      page().querySelector("#vlLock").click();
      if (!page().querySelector("#vlPass")) return "Lock didn't lock";
      type("#vlPass", "not the password"); page().querySelector("#vlForm").requestSubmit();
      if (!(await until(() => /isn't the vault password/.test(page().textContent)))) return "a wrong password wasn't refused";
      if (!/9 tries left/.test(page().textContent)) return "the tries left aren't shown: " + page().textContent.slice(0, 200);
      if (seen.some((t) => /"wrapped"/.test(t) && !/"init"|salt/.test(t))) return "the wrapped key was sent where it shouldn't be";
      type("#vlPass", "a good vault pw"); page().querySelector("#vlForm").requestSubmit();
      if (!(await until(() => /passport scan\.txt/.test(page().textContent)))) return "the right password didn't open it";
      const text = await (await T.readFile(T.state.V.files[0])).text();
      if (text !== "top secret 123") return "read back " + text;
      // going in needs a yes: Cancel adds nothing, the button adds it; a picture opens in the preview
      const c = d.createElement("canvas"); c.width = 40; c.height = 30; c.getContext("2d").fillRect(0, 0, 40, 30);
      const png = await new Promise((r) => c.toBlob(r, "image/png")), pic = new w.File([png], "holiday.png", { type: "image/png" });
      T.putIn([pic]); await sleep(30);
      const dlg = () => d.querySelector(".vl-dialog");
      if (!dlg() || !/holiday\.png/.test(dlg().textContent)) return "no confirmation before a file goes in";
      dlg().querySelector("[data-no]").click(); await sleep(30);
      if (dlg() || T.state.V.files.length !== 1) return "Cancel didn't stop it";
      T.putIn([pic]); await sleep(30); dlg().querySelector("[data-yes]").click();
      if (!(await until(() => T.state.V.files.length === 2 && /holiday\.png/.test(page().textContent)))) return "the confirmed picture didn't go in";
      // coming out needs a yes too
      const saved = []; const keepClick = w.HTMLAnchorElement.prototype.click; w.HTMLAnchorElement.prototype.click = function () { saved.push(this.download); };
      try {
        page().querySelector(".vl-file [data-get]").click(); await sleep(30);
        if (!dlg() || !/aren't protected/.test(dlg().textContent)) return "no confirmation before a file comes out";
        dlg().querySelector("[data-no]").click(); await sleep(60);
        if (saved.length) return "Cancel still took it out";
        page().querySelector(".vl-file [data-get]").click(); await sleep(30); dlg().querySelector("[data-yes]").click();
        if (!(await until(() => saved.length === 1))) return "the confirmed file didn't come out";
      } finally { w.HTMLAnchorElement.prototype.click = keepClick; }
      page().querySelector(".vl-file [data-view]").click();
      if (!(await until(() => d.querySelector(".vl-pv img")?.complete && d.querySelector(".vl-pv img").naturalWidth === 40))) return "the picture preview didn't show the picture";
      d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" })); w.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
      if (d.querySelector(".vl-pv")) return "Esc didn't close the preview";
      // All vaults locks it and lists the vault files; picking one asks for its password
      page().querySelector("#vlAll").click();
      if (!(await until(() => page().querySelector('.vl-vault[data-v="Papers"]')))) return "All vaults doesn't list the vault";
      if (T.state.V) return "leaving didn't lock";
      page().querySelector('.vl-vault[data-v="Papers"]').click();
      return !!(await until(() => page().querySelector("#vlPass"))) || "picking a vault doesn't ask for its password";
    } finally { w.pcCall = keep; w.albAcct = keepAcct; T.reset(); T.setIter(600000); w.setView("home"); }
  });
  await tryIt("Playground: looks like the chat, every message editable; the AI takes edited replies as its own unless told", async () => {
    const savedApi = w.api, keepModels = ev("models"), keepState = w.Playground.state, keepCurrent = ev("current"), sent = [];
    let n = 0, made = null;
    try {
      ev('models = [{ name: "test-model:1b", kind: "chat" }]');
      w.api = async (path, opts) => {
        const body = JSON.parse(opts.body); sent.push(body); n++;
        const lines = ["Hello", " there", " #" + n].map((c) => JSON.stringify({ message: { role: "assistant", content: c } }))
          .concat(JSON.stringify({ done: true, done_reason: "stop", prompt_eval_count: 12, eval_count: 3, eval_duration: 1e8 }));
        return new w.Response(lines.join("\n") + "\n");
      };
      const pg = () => d.querySelector("#playgroundPage");
      const idle = async () => { for (let i = 0; i < 100 && d.querySelector("#pgSend")?.getAttribute("aria-label") === "Stop"; i++) await sleep(20); await sleep(0); };
      const field = (el, v) => { el.value = v; el.dispatchEvent(new w.Event("input")); };
      const say = async (t) => { field(d.querySelector("#pgPrompt"), t); d.querySelector("#pgSend").click(); await idle(); };
      const bots = () => pg().querySelectorAll(".msg.bot");
      const s = () => w.Playground.state, sysOf = (b) => (b.messages[0].role === "system" ? b.messages[0].content : "");
      w.Playground.state = {};
      w.setView("playground"); await sleep(30);
      if (!pg().querySelector(".messages .inner") || !pg().querySelector(".composer .box .send")) return "not the chat's layout";
      if (d.querySelector("#pgModel").value !== "test-model:1b") return "model " + d.querySelector("#pgModel").value;
      d.querySelector("#pgSysBtn").click(); field(d.querySelector("#pgSystem"), "Be brief."); d.querySelector("#pgSysDone").click();
      field(pg().querySelector('[data-opt="temperature"]'), "0.2");
      field(d.querySelector("#pgStop"), "END");
      await say("Hi");
      const b0 = sent[0];
      if (b0.model !== "test-model:1b" || b0.messages.map((m) => m.role + ":" + m.content).join("|") !== "system:Be brief.|user:Hi" || b0.options.temperature !== 0.2 || b0.options.stop[0] !== "END") return "request " + JSON.stringify(b0);
      if (!pg().querySelector(".msg.user .text") || bots()[0].querySelector(".md").textContent.trim() !== "Hello there #1" || !/12 in · 3 out · 30\.0 tok\/s/.test(bots()[0].querySelector(".mstat").textContent)) return "reply " + bots()[0].textContent;
      if (bots()[0].querySelector(".pg-by")) return "an untouched reply is marked as the user's";
      // the AI's reply edited in place: marked, and the AI is told what it had written
      bots()[0].querySelector('[data-act="edit"]').click();
      field(pg().querySelector(".pg-edit .pg-edit-text"), "Hello there, edited"); pg().querySelector('.pg-edit [data-act="save"]').click();
      if (bots()[0].querySelector(".pg-by")?.textContent !== "edited by you") return "no edited mark";
      if (/Note: the user can edit/.test(sysOf(w.Playground.nextRequest()))) return "the AI was told by default";
      d.querySelector("#pgTell").click();
      await say("Next?");
      const n1 = sysOf(sent[1]);
      if (!/Reply 1 .*edited by the user\. You had written: “Hello there #1”/.test(n1) || sent[1].messages[2].content !== "Hello there, edited") return "note " + n1;
      // a reply written as the AI, then carried on by the model: the beginning is the user's
      pg().querySelector('[data-addrole="assistant"]').click();
      field(d.querySelector("#pgPrompt"), "I think"); d.querySelector("#pgSend").click(); await sleep(0);
      if (sent.length !== 2) return "writing as the AI ran the model";
      if (bots()[2].querySelector(".pg-by")?.textContent !== "written by you") return "no written mark";
      d.querySelector("#pgSend").click(); await idle();
      if (!/The reply you are writing now: the user wrote its beginning \(“I think”\)/.test(sysOf(sent[2])) || sent[2].messages.at(-1).content !== "I think") return "continue " + sysOf(sent[2]);
      if (s().msgs.at(-1).content !== "I thinkHello there #3" || bots()[2].querySelector(".pg-by")?.textContent !== "started by you") return "started " + s().msgs.at(-1).content;
      // written again: a second version; the old one is still there
      bots()[1].querySelector('[data-act="regen"]').click(); await idle();
      if (s().msgs[3].content !== "Hello there #4" || s().msgs[3].alts.length !== 2) return "versions " + JSON.stringify(s().msgs[3]);
      bots()[1].querySelector('[data-act="prev"]').click();
      if (s().msgs[3].content !== "Hello there #2") return "flip " + s().msgs[3].content;
      // left out, and the note switched off
      pg().querySelector('.msg.user [data-act="off"]').click();
      if (w.Playground.nextRequest().messages.some((m) => m.content === "Hi")) return "left-out message was sent";
      d.querySelector("#pgTell").click();
      if (/Note: the user can edit/.test(sysOf(w.Playground.nextRequest()))) return "note still sent when switched off";
      // Raw: the JSON comes back into the playground
      w.Playground.applyRaw(JSON.stringify({ model: "test-model:1b", messages: [{ role: "system", content: "S" }, { role: "user", content: "Q" }], options: { temperature: 1, stop: ["a\nb"] }, think: false }));
      if (s().system !== "S" || s().msgs.length !== 1 || s().opts.temperature !== "1" || s().think !== "off" || s().stop !== "a\\nb") return "raw " + JSON.stringify(s());
      // To chat: a normal chat with the same conversation
      w.Playground.render(); d.querySelector("#pgTo").click(); made = ev("current");
      if (!made || made.system !== "S" || made.messages.length !== 1 || made.messages[0].content !== "Q") return "to chat " + JSON.stringify(made && made.messages);
      return true;
    } finally {
      w.api = savedApi; ev("models = " + JSON.stringify(keepModels));
      if (made) { w.eval("chats = chats.filter((c) => c.id !== " + JSON.stringify(made.id) + ")"); }
      w.Playground.state = keepState; w.setView("home"); await sleep(0);
      if (keepCurrent) w.eval("current = chats.find((c) => c.id === " + JSON.stringify(keepCurrent.id) + ") || current");
    }
  });
  await tryIt("remote keyboard respects viewer layout, committed text, shortcuts and held physical keys", async () => {
    const savedCall = w.pcCall, wasConnected = ev("connected"), sent = [];
    try {
      ev("connected = false");
      w.pcCall = async (path, msg) => { if (path === "/pc/desk") sent.push(msg); return {}; };
      w.setView("remote");
      const stage = d.querySelector("#rdStage"), field = d.querySelector("#rdType");
      stage.focus();
      // the screen hands focus to the keyboard field from its focus event, which a window that is hidden or in the background
      // (the Windows app checks itself that way after an update) doesn't fire: run that handler directly then
      if (d.activeElement !== field) stage.dispatchEvent(new w.FocusEvent("focus"));
      if (d.activeElement !== field) throw new Error("Keyboard field did not take focus");
      const key = (type, key, code, mods = {}) => field.dispatchEvent(new w.KeyboardEvent(type, { key, code, bubbles: true, cancelable: true, ...mods }));
      const input = (value, composing = false) => {
        field.value = value;
        field.dispatchEvent(new w.InputEvent("input", { bubbles: true, isComposing: composing }));
      };
      for (const [letter, position] of [["z", "KeyY"], ["Y", "KeyZ"]]) {
        if (key("keydown", letter, position, { shiftKey: letter === "Y" })) throw new Error("Hardware character depended on a second browser event");
        key("keyup", letter, position);
      }
      field.dispatchEvent(new w.CompositionEvent("compositionstart"));
      input("e", true); field.value = "é";
      field.dispatchEvent(new w.CompositionEvent("compositionend")); input("é");
      await sleep(0);
      d.querySelector('[data-rd="kbd"]').click();
      if (field.inputMode !== "text" || d.activeElement !== field) throw new Error("Phone keyboard lost focus");
      field.dispatchEvent(new w.InputEvent("input", { bubbles: true, inputType: "insertText", data: "z" }));
      field.dispatchEvent(new w.CompositionEvent("compositionstart"));
      field.dispatchEvent(new w.CompositionEvent("compositionend", { data: "字" }));
      await sleep(0);
      key("keydown", "Control", "ControlLeft", { ctrlKey: true });
      key("keydown", "z", "KeyY", { ctrlKey: true });
      key("keyup", "Control", "ControlLeft"); key("keyup", "y", "KeyY");
      d.querySelector("#rdPhysical").click();
      key("keydown", "z", "KeyY"); key("keyup", "z", "KeyY");
      await sleep(0);
      const text = sent.filter(m => m.t === "text").map(m => m.text).join("");
      const keys = sent.filter(m => m.t === "key").map(m => [m.code, m.down]);
      return text === "zYéz字" && JSON.stringify(keys) === JSON.stringify([
        ["ControlLeft", true], ["KeyZ", true], ["ControlLeft", false], ["KeyZ", false], ["KeyY", true], ["KeyY", false]
      ]);
    } finally { w.setView("home"); await sleep(0); w.pcCall = savedCall; ev("connected = " + wasConnected); }
  });
  await tryIt("remote desktop on iPad: in full screen the panel and the picture never focus a text field, which would end full screen", async () => {
    const savedCall = w.pcCall, wasConnected = ev("connected"), sent = [];
    let full = null;
    try {
      ev("connected = false");
      w.pcCall = async (path, msg) => { if (path === "/pc/desk") sent.push(msg); return {}; };
      Object.defineProperty(w.navigator, "userAgent", { configurable: true, get: () => "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)" });
      Object.defineProperty(d, "fullscreenElement", { configurable: true, get: () => full });
      w.setView("remote");
      const stage = d.querySelector("#rdStage"), field = d.querySelector("#rdType"), tab = d.querySelector("#rdTab");
      const change = () => d.dispatchEvent(new w.Event("fullscreenchange"));
      // a hidden or background window doesn't fire focus events by itself: run the screen's handler then
      const focused = () => { stage.dispatchEvent(new w.FocusEvent("focus")); return d.activeElement; };
      stage.focus(); if (focused() !== field) return "outside full screen the field should take the keys";
      tab.click(); full = d.querySelector("#remotePage"); change();
      if (d.activeElement === field) return "entering full screen kept the field focused";
      tab.click(); if (focused() === field) return "closing the panel focused the field";
      stage.dispatchEvent(new w.KeyboardEvent("keydown", { key: "z", code: "KeyY", bubbles: true, cancelable: true })); await sleep(0);
      if (!sent.some((m) => m.t === "text" && m.text === "z")) return "an attached keyboard stopped typing in full screen";
      full = null; change();
      return d.activeElement === field || "the field did not come back after full screen";
    } finally { delete w.navigator.userAgent; delete d.fullscreenElement; w.setView("home"); await sleep(0); w.pcCall = savedCall; ev("connected = " + wasConnected); }
  });
  await tryIt("remote game mode: a locked pointer sends movements, buttons and wheel where the PC's pointer is, with physical keys", async () => {
    const savedCall = w.pcCall, wasConnected = ev("connected"), sent = [];
    let locked = false;
    try {
      ev("connected = false");
      w.pcCall = async (path, msg) => { if (path === "/pc/desk") sent.push(...(msg.events || [msg])); return {}; };
      w.setView("remote");
      const stage = d.querySelector("#rdStage"), game = d.querySelector("#rdGame"), physical = d.querySelector("#rdPhysical");
      if (!game || !game.hidden) throw new Error("Game mode shown before the PC said it can do it");
      Object.defineProperty(d, "pointerLockElement", { configurable: true, get: () => (locked ? stage : null) });
      const lock = (on) => { locked = on; d.dispatchEvent(new w.Event("pointerlockchange")); };
      const ptr = (type, o) => stage.dispatchEvent(new w.PointerEvent(type, { pointerType: "mouse", bubbles: true, cancelable: true, clientX: 50, clientY: 50, ...o }));
      lock(true);
      if (physical.getAttribute("aria-pressed") !== "true" || game.getAttribute("aria-pressed") !== "true") throw new Error("Game mode didn't switch physical keys on");
      ptr("pointermove", { movementX: 5, movementY: -3 }); ptr("pointermove", { movementX: 7, movementY: 1 });
      await new Promise((r) => w.requestAnimationFrame(() => setTimeout(r, 0)));
      ptr("pointerdown", { button: 0, buttons: 1 }); ptr("pointermove", { button: 2, buttons: 3 });
      ptr("pointerup", { button: 0, buttons: 2 });
      stage.dispatchEvent(new w.WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true }));
      lock(false);
      await sleep(0);
      const off = physical.getAttribute("aria-pressed") === "false" && game.getAttribute("aria-pressed") === "false";
      const got = sent.filter((m) => m.t !== "key").map((m) => m.t === "rel" ? `rel ${m.dx},${m.dy}` : `${m.t} ${m.button || m.dy}${m.rel ? "" : " ABS"}`);
      const want = ["rel 12,-2", "down left", "down right", "up left", "wheel -120", "up right"];
      return off && JSON.stringify(got) === JSON.stringify(want) ? true : "sent " + JSON.stringify(got) + (off ? "" : ", modes stayed on");
    } finally { delete d.pointerLockElement; w.setView("home"); await sleep(0); w.pcCall = savedCall; ev("connected = " + wasConnected); }
  });
  await tryIt("remote game mode with fingers: the stick walks, a swipe turns the camera, buttons hold, and leaving lets everything go", async () => {
    const savedCall = w.pcCall, wasConnected = ev("connected"), sent = [];
    try {
      ev("connected = false");
      w.pcCall = async (path, msg) => { if (path === "/pc/desk") sent.push(...(msg.events || [msg])); return {}; };
      w.setView("remote");
      const pad = d.querySelector("#rdPad");
      if (!pad || !pad.hidden) throw new Error("the controls show before game mode is on");
      w.remotePad(true);
      if (pad.hidden || d.querySelector("#rdPhysical").getAttribute("aria-pressed") !== "true") throw new Error("the controls didn't open");
      const box = pad.getBoundingClientRect(), at = (fx, fy, dx = 0, dy = 0) => ({ clientX: box.left + box.width * fx + dx, clientY: box.top + box.height * fy + dy });
      const ptr = (el, type, id, o) => el.dispatchEvent(new w.PointerEvent(type, { pointerId: id, pointerType: "touch", bubbles: true, cancelable: true, button: 0, ...o }));
      ptr(pad, "pointerdown", 11, at(0.2, 0.6)); ptr(pad, "pointermove", 11, at(0.2, 0.6, 0, -40)); ptr(pad, "pointermove", 11, at(0.2, 0.6, 30, -30));
      const fire = pad.querySelector('[data-mouse="left"]');
      ptr(fire, "pointerdown", 12, at(0.9, 0.9)); ptr(pad, "pointerup", 12, at(0.9, 0.9));
      ptr(pad, "pointerdown", 13, at(0.7, 0.4)); ptr(pad, "pointerup", 13, at(0.7, 0.4)); await sleep(80);
      ptr(pad, "pointerup", 11, at(0.2, 0.6, 30, -30));
      ptr(pad.querySelector('[data-hold="ShiftLeft"]'), "pointerdown", 14, at(0.3, 0.9));
      ptr(pad.querySelector('[data-key="Space"]'), "pointerdown", 15, at(0.8, 0.9));
      pad.querySelector('[data-tap="leave"]').click();
      await sleep(0);
      const got = sent.map((m) => (m.t === "key" ? m.code + (m.scan ? "*" : "") : m.button) + (m.down === true || m.t === "down" ? "+" : "-")).join(" ");
      const want = "KeyW*+ KeyD*+ left+ left- left+ left- KeyW*- KeyD*- ShiftLeft+ Space+ Space- ShiftLeft-";
      if (!pad.hidden || d.body.classList.contains("rd-gaming") || d.querySelector("#rdPhysical").getAttribute("aria-pressed") !== "false") throw new Error("game mode stayed on");
      return got === want ? true : "sent " + got;
    } finally { w.setView("home"); await sleep(0); w.pcCall = savedCall; ev("connected = " + wasConnected); }
  });
  await tryIt("Play Sunline: a device outside Tailscale is told so instead of sent to a dead page, and one inside goes to the game", async () => {
    const saved = [w.pcCall, w.open, w.fetch], wasConnected = ev("connected"); let inside = false, went = [], closed = 0;
    const url = "https://pc.example.ts.net:8443";
    const wait = async (ok) => { for (let i = 0; i < 60 && !ok(); i++) await sleep(20); return ok(); };
    try {
      ev("connected = true");
      w.pcCall = async (path) => (path === "/pc/sunline" ? { url, code: "12345678" } : {});
      w.fetch = (u, o) => (String(u).startsWith(url) ? (inside ? Promise.resolve({}) : Promise.reject(new TypeError("Load failed"))) : saved[2].call(w, u, o));
      w.open = () => ({ document: d.implementation.createHTMLDocument(""), close() { closed++; }, closed: false, location: { replace: (x) => went.push(x) } });
      w.playSunline();
      const dlg = [...d.querySelectorAll("dialog[open]")].pop(), again = dlg.querySelector("button.primary");
      if (!await wait(() => !again.hidden)) return "no way to try again";
      if (went.length || closed !== 1 || !/Tailscale app/.test(dlg.textContent)) return "sent to a dead page";
      inside = true; d.dispatchEvent(new w.Event("visibilitychange"));
      if (!await wait(() => again.textContent === "Play")) return "did not notice Tailscale came on";
      again.click();
      const ok = await wait(() => went.length === 1);
      dlg.close();
      return ok && went[0] === url + "/#albatross" ? true : "went to " + went;
    } finally { [w.pcCall, w.open, w.fetch] = saved; ev("connected = " + wasConnected); }
  });
  await tryIt("the sign-in screen covers the app until an account is signed in, and goes away with one", async () => {
    const g = d.getElementById("gate"); if (!g) return "no sign-in screen";
    const wasHidden = g.hidden;                       // the tests open the app with burrow.testNoSignIn
    w.gateShow(true); await sleep(20);
    const shown = !g.hidden && w.getComputedStyle(g).display !== "none" && !!d.getElementById("gateGoogle") && !!d.getElementById("gateEmail") && w.getComputedStyle(d.querySelector("main")).visibility === "hidden";
    w.gateShow(false); await sleep(20);
    return wasHidden && shown && g.hidden && w.getComputedStyle(d.querySelector("main")).visibility !== "hidden";
  });
  await tryIt("Host on this device is available in the app and hidden on the website, even with an old hosting preference", () => {
    const sw = d.getElementById("hostSelf");
    const native = !!(w.albatrossDesktop || w.AlbatrossAndroid);
    const settings = ev("S"), saved = settings.hostSelf, mode = settings.conn.mode;
    if (!sw || sw.closest("label").hidden !== !native || sw.disabled !== !native || sw.checked !== (native && !!saved)) return false;
    try {
      settings.hostSelf = true; settings.conn.mode = "local";
      return ev("hosting()") === native;
    } finally { settings.hostSelf = saved; settings.conn.mode = mode; }
  });
  await tryIt("QR codes: the maker draws a code, and every connect link has a QR button", async () => {
    const svg = w.qrSvg && w.qrSvg("https://albatrossassistent.github.io/#code=K7QM-4XPT-9F2C-HW3D");
    const m = w.qrMatrix && w.qrMatrix("https://albatrossassistent.github.io/#code=K7QM-4XPT-9F2C-HW3D");
    return !!svg && /^<svg/.test(svg) && m && m.length === 33 && m[0][0] === true && m[0][7] === false
      && ["pcQrGuest", "pcQrAdmin", "connQrGuest", "connQrAdmin"].every((id) => !!d.getElementById(id));
  });
  await tryIt("log draws its page, for the owner only", async () => { w.setView("log"); await sleep(150); const ok = !!d.querySelector("#logPage #lgShow button.on"); w.setView("home"); return ok && !!d.querySelector("#goLog"); });
  await tryIt("tasks draws its page, for the owner only", async () => { w.setView("tasks"); await sleep(150); const ok = d.querySelectorAll("#tasksPage .home-card").length >= 2 && !!d.querySelector("#tkShow button.on"); w.setView("home"); return ok && !!d.querySelector("#goTasks"); });
  await tryIt("monitor draws its cards", async () => { w.setView("monitor"); await sleep(150); return d.querySelectorAll("#monitorPage .home-card").length === 6 && !!d.querySelector("#mlFit button") && !!d.querySelector("#monCover"); });
  await tryIt("list panel parses and adds steps", async () => { d.querySelector("#goList").click(); await sleep(80); const t = d.querySelector("#spList textarea"); if (d.querySelector("#sidePanel").hidden || d.querySelector("#sidePanel").dataset.tab !== "list") return "List tab not open in the side panel"; t.value = "image 3x: a red fox\ntext: a story about it"; t.dispatchEvent(new Event("input")); t.dispatchEvent(new Event("blur")); await sleep(80); const st = ev("S.listDraft"); const into = d.querySelector("#lpInto") && d.querySelector("#lpTarget").textContent; d.querySelector("#goList").click(); if (!into) return "no Into choice"; return st.length === 2 && st[0].kind === "image" && st[0].times === 3 && st[1].kind === "text" && st[0].prompt === "a red fox" || JSON.stringify(st); });
  await tryIt("the shopping list: one list, full screen, ticked things go to the bottom, the AI adds to it", async () => {
    if (typeof w.shopFull !== "function" || typeof w.shopList !== "function") return "no shopFull";
    const S = w.eval("S"), was = S.shop; S.shop = { id: "shopping", title: "Shopping list", kind: "shopping", items: [{ t: "milk" }, { t: "bread" }], aliases: [], updated: 0 };
    try {
      w.notesApply([{ action: "add", note: "shopping list", kind: "shopping", items: ["eggs"] }]);
      if (S.shop.items.map((x) => x.t).join() !== "milk,bread,eggs") return "AI add: " + S.shop.items.map((x) => x.t).join();
      w.shopFull(); await sleep(40);
      const rows = () => [...d.querySelectorAll(".shopx-list li")].map((li) => (li.classList.contains("done") ? "x" : "") + li.textContent.trim());
      if (rows().join() !== "milk,bread,eggs") return "rows " + rows().join();
      d.querySelector(".shopx-list li").click(); await sleep(20);
      if (rows().join() !== "bread,eggs,xmilk") return "after tick " + rows().join();
      if (w.notesLists()[0].id !== "shopping") return "phone lists " + w.notesLists()[0].id;
    } finally { d.querySelector(".shopx")?.remove(); S.shop = was; }
  });
  await tryIt("voice recording becomes a trimmed 24 kHz WAV", async () => {
    if (typeof w.cloneWavFrom !== "function") return "no cloneWavFrom";
    // half a second of silence, 2 s of a tone, half a second of silence (the audio decoding before this needs a real sound system)
    const r = 24000, d = new Float32Array(r * 3);
    for (let i = r / 2; i < r * 2.5; i++) d[i] = Math.sin(i / 7) * 0.4;
    const out = w.cloneWavFrom(d, r);
    const bin = atob(out.wav), rate = bin.charCodeAt(24) | bin.charCodeAt(25) << 8 | bin.charCodeAt(26) << 16;
    if (bin.slice(0, 4) !== "RIFF" || rate !== 24000) return "header " + bin.slice(0, 4) + " " + rate;
    if (out.seconds < 1.9 || out.seconds > 2.6) return "trim " + out.seconds;
    if (bin.length !== 44 + Math.round(out.seconds * r) * 2) return "length " + bin.length;
  });
  await tryIt("speech models: voices in the model list, long text in sentence pieces, the pieces joined into one WAV", async () => {
    if (typeof w.speechPieces !== "function" || typeof w.wavJoin !== "function") return "missing speechPieces / wavJoin";
    const long = "This is a sentence that goes on for a while. ".repeat(20), pieces = w.speechPieces(long);
    if (pieces.length < 2 || pieces.some((p) => p.length > 330) || pieces.join(" ").replace(/\s+/g, "") !== long.replace(/\s+/g, "")) return "pieces " + pieces.length;
    const r = 24000, a = w.cloneWavFrom(Float32Array.from({ length: r * 2 }, (_, i) => Math.sin(i / 7) * 0.4), r);
    const bytes = Uint8Array.from(atob(a.wav), (c) => c.charCodeAt(0)), j = w.wavJoin([bytes, bytes]);
    if (j.length !== 44 + (bytes.length - 44) * 2) return "joined length " + j.length;
    const saved = [w.speechVoices, w.speechCanClone];
    w.speechVoices = [{ value: "speech:d:dtest", name: "Narrator", kind: "designed", langs: ["en"] }]; w.speechCanClone = true;
    const sel = w.document.createElement("select"); w.speechOptions(sel);
    const vals = [...sel.options].map((o) => o.value);
    w.speechVoices = saved[0]; w.speechCanClone = saved[1];
    if (!vals.includes("speech:d:dtest") || !vals.includes("speech:new") || !vals.includes("speech:design")) return "options " + vals.join(",");
    const card = w.speechCard({ type: "speech", name: "Narrator", lang: "en", text: "Hello there.", key: "k1" });
    if (!card.querySelector(".sp-text") || !/Speak it/.test(card.textContent)) return "card";
  });
  await tryIt("adding a voice: a screen with lines to read, the words checked against what was heard", async () => {
    if (typeof w.openVoiceRecorder !== "function" || typeof w.vrecMatch !== "function") return "missing";
    if (w.vrecMatch("Hello there, how are you?", "hello there how are you") !== 1 || w.vrecMatch("one two three four", "one two") !== 0.5) return "match";
    w.openVoiceRecorder();
    const d = w.document.querySelector("#vrecDlg"); if (!d || !d.open) return "no screen";
    const line = d.querySelector(".vr-line").textContent, go = d.querySelector(".vr-go").textContent;
    d.querySelector(".vr-close").click();
    if (!line || !/Start/.test(go) || w.document.querySelector("#vrecDlg")) return "screen " + line + " / " + go;
  });
  await tryIt("this device as Jarvis's microphone and speaker: start, stop and the switch in Input & Output", async () => {
    const jp = w.jarvisPhone; if (!jp || typeof jp.start !== "function" || typeof jp.stop !== "function") return "no jarvisPhone";
    if (jp.on()) return "on by itself";
  });
  await tryIt("the phone as the PC's speaker and microphone: off at the start, with its section in Input & Output", async () => {
    const pl = w.phoneLink; if (!pl || typeof pl.set !== "function" || typeof pl.stop !== "function") return "no phoneLink";
    const st = pl.state(); if (st.on || st.speaker || st.mic) return "on by itself";
  });
  await tryIt("picture viewer goes through pictures", async () => {
    const px = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
    const items = [{ n: "a.png" }, { n: "b.png" }, { n: "c.png" }];
    let dropped = 0;
    w.picViewer(items, 1, { name: (x) => x.n, load: async () => px, actions: (x, v) => [["Delete", () => { dropped++; v.drop(); }, "danger"]] });
    await sleep(60);
    const dlg = d.getElementById("picView"), cnt = () => d.getElementById("pvCount").textContent, nm = () => d.getElementById("pvName").textContent;
    if (!dlg.open || cnt() !== "2 / 3" || nm() !== "b.png") return "open " + dlg.open + " " + cnt() + " " + nm();
    d.getElementById("pvNext").click(); await sleep(30);
    if (nm() !== "c.png") return "next: " + nm();
    dlg.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); await sleep(30);
    if (nm() !== "a.png") return "wraps: " + nm();
    d.querySelector("#pvActs button").click(); await sleep(30);
    if (dropped !== 1 || cnt() !== "1 / 2" || nm() !== "b.png") return "drop: " + cnt() + " " + nm();
    const src = d.getElementById("pvImg").getAttribute("src");
    d.getElementById("pvClose").click();
    return !dlg.open && src === px || "close " + dlg.open;
  });
  await tryIt("shopping list: hands the lists to the Android app sorted by aisle; the full screen list puts ticked things last", async () => {
    const S = w.eval("S"), keep = S.shop;
    S.shop = { id: "shopping", title: "Shopping list", kind: "shopping", items: [{ t: "2 milk" }, { t: "soap", done: true }, { t: "Äpfel" }, { t: "batteries" }], aliases: [], updated: 1 };
    try {
      const l = w.notesLists()[0], aisle = Object.fromEntries(l.items.map((x) => [x.t, x.aisle]));
      if (l.id !== "shopping" || aisle["2 milk"] !== "Milk, cheese & eggs" || aisle["Äpfel"] !== "Fruit & vegetables" || aisle["batteries"] !== "Household & care") return JSON.stringify(aisle);
      w.shopFull(); await sleep(60);
      const rows = [...d.querySelectorAll(".shopx .shopx-list li")].map((li) => (li.className === "done" ? "x " : "") + li.textContent);
      d.querySelector(".shopx")?.remove();
      return rows.join("|") === "2 milk|Äpfel|batteries|x soap" || rows.join("|");
    } finally { S.shop = keep; }
  });
  await tryIt("hub draws its tiles", async () => { w.setView("hub"); await sleep(150); return d.querySelectorAll("#hubPage .hub-tile").length > 0; });
  await tryIt("notes page draws", async () => { w.setView("notes"); await sleep(150); return !!d.querySelector("#notesPage .notes-grid"); });
  await tryIt("tool router word lists compile", () => Object.values(ev("TOOLISH")).every((re) => Object.prototype.toString.call(re) === "[object RegExp]"));   // another window's RegExp: no instanceof
  await tryIt("tool list for the AI", () => /Tools of the app/.test(ev("whatYouCanDo()")));
  await tryIt("presentation tools: design, slides, sources slide, check and fix", async () => {
    const r = await w.eval(`(async () => {
      const deck = { title: "", subtitle: "", slides: [], theme: "midnight", fonts: "modern", transition: "fade", animation: "entrance", animStyle: "rise" };
      const block = { type: "deck", active: true, deck, steps: [], progress: 0 };
      const ctx = { ensure: () => block, touch: () => {}, pool: new Map([["p1", { thumb: "x", title: "A fox", creator: "Ann", license: "CC0" }]]), seq: 1, checked: false, checks: 0, issues: 0, attach: [], vision: false };
      const run = (n, a) => runDeckTool(n, a, ctx), out = {};
      out.design = await run("deck_design", { title: "Foxes", subtitle: "A short tour", theme: "forest" });
      out.s1 = await run("deck_set_slide", { n: 1, layout: "image-right", title: "Meet the fox", bullets: ["Red fox lives almost everywhere", "Eats mice, fruit and insects", "Hunts at dusk"], photo: "p1", notes: "Start with the animal everybody knows from stories." });
      out.bad = await run("deck_set_slide", { n: 2, layout: "quote", title: "Words", quote: "x" });
      out.s2 = await run("deck_set_slide", { n: 2, layout: "stats", title: "Fox facts", stats: [{ value: "12 years", label: "wild lifespan" }, { value: "50 km/h", label: "top speed" }], notes: "Two numbers worth remembering." });
      out.s3 = await run("deck_set_slide", { n: 3, layout: "sources", title: "Sources", bullets: ["Wikipedia: https://en.wikipedia.org/wiki/Red_fox", "A fox by Ann (CC0)"] });
      out.photoBad = await run("deck_set_slide", { n: 4, layout: "bullets", title: "Oops", bullets: ["a"], photo: "p99" });
      out.check1 = await run("deck_check", {});
      out.fix = await run("deck_set_slide", { n: 3, layout: "sources", title: "Sources", bullets: ["Wikipedia: https://en.wikipedia.org/wiki/Red_fox", "Photo: A fox, Ann, CC0 (openverse.org)"] });
      out.one = await run("deck_check", { n: 3 });
      out.del = await run("deck_delete_slide", { n: 9 });
      const el = slideEl(deck, 3), shown = layoutOf(deck.slides[2]);
      out.dom = el.className; out.li = el.querySelectorAll("li").length; out.shown = shown; out.checks = ctx.checks; out.checked = ctx.checked; out.steps = block.steps.length; out.n = deck.slides.length;
      out.theme = deck.theme; out.title = deck.title; out.cover = !!deck.coverPhoto;
      return JSON.stringify(out);
    })()`);
    const o = JSON.parse(r), bad = [];
    if (!/Design set: forest/.test(o.design) || o.theme !== "forest" || o.title !== "Foxes") bad.push("design");
    if (!/saved \(image-right\)/.test(o.s1)) bad.push("slide 1: " + o.s1);
    if (!/^Error: a quote slide/.test(o.bad)) bad.push("fake quote not refused");
    if (!/saved \(sources\)/.test(o.s3) || o.shown !== "sources" || !/L-sources/.test(o.dom) || o.li !== 2) bad.push("sources slide: " + o.dom + " " + o.shown);
    if (!/^Error: unknown photo/.test(o.photoBad)) bad.push("unknown photo accepted");
    if (!/Fox facts/.test(o.check1) || !/PROBLEMS/.test(o.check1) || !/a source without an address/.test(o.check1)) bad.push("check didn't flag the bad source: " + o.check1.slice(0, 300));
    if (!/\n   ok/.test(o.one) || /PROBLEMS/.test(o.one)) bad.push("fixed slide still flagged: " + o.one);
    if (!/^Error: there is no slide 9/.test(o.del)) bad.push("delete of a missing slide");
    if (!o.checked || o.checks !== 1 || o.n !== 3 || o.steps < 6) bad.push("bookkeeping " + JSON.stringify({ c: o.checks, n: o.n, st: o.steps }));
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("the model's tools are well formed and independent", () => {
    const defs = ev("[...DECK_TOOLS, DECK_PICTURE_TOOL, ...CHAT_TOOLS.map(t => t.def)].map(t => JSON.stringify(t))").map(JSON.parse), names = defs.map(d => d.function.name);
    const bad = defs.filter(d => d.function.parameters?.type !== "object" || !d.function.description || JSON.stringify(d).length > 14000).map(d => d.function.name);
    if (new Set(names).size !== names.length) return "duplicate tool names: " + names.join(",");
    if (bad.length) return "malformed: " + bad.join(",");
    for (const n of ["make_chart", "estimate_chances", "notes_show", "notes_edit", "make_music", "deck_make_picture", "deck_set_slide"]) if (!names.includes(n)) return "missing tool " + n;
    const mus = defs.find(d => d.function.name === "make_music").function.parameters;
    return (mus.properties.style?.enum?.length >= 10 && mus.properties.progression && mus.properties.motif && mus.required.includes("structure")) || "make_music form incomplete";
  });
  await tryIt("chart, chances, notes and music tools make their cards", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const by = (n) => CHAT_TOOLS.find(t => t.name === n), out = {};
      const c = by("make_chart").run({ title: "Cats", type: "bar", labels: ["Mon", "Tue", "Wed"], series: [{ name: "Naps", values: [3, 5, 4] }], source: "my numbers", unit: "" });
      out.chart = [c.block.type, c.block.chart.type, c.block.chart.labels.length, c.block.chart.series[0].values.join(",")];
      const e = by("estimate_chances").run({ question: "Will it rain?", kind: "yesno", outcomes: [{ label: "Yes", chance: 30, why: "dry season" }, { label: "No", chance: 90, why: "" }], factors: [{ text: "clouds", direction: "up", strength: 2 }], confidence: "medium" }, { text: "rain?" });
      out.chances = [e.block.type, e.block.chances.outcomes.map(x => x.chance).join(","), e.block.chances.factors.length];
      const m = by("make_music").run({ title: "Test tune", style: "lofi", key: "A minor", bpm: 80, progression: ["i", "iv", "VII", "III"], motif: "3/1 5/0.5 6/0.5 5/2", structure: [{ name: "A", bars: 8, energy: 2, melody: "A" }] });
      out.music = [m.block.type, m.block.song.tracks.map(t => t.name).join(","), m.block.song.beats];
      const mid = await musicTest.midiFile(m.block.song).arrayBuffer(); out.midi = mid.byteLength;
      const n1 = by("notes_edit").run({ changes: [{ action: "create", note: "Smoke list", kind: "checklist", items: ["milk", "eggs"] }] }), n2 = by("notes_edit").run({ changes: [{ action: "check", note: "Smoke list", kind: "checklist", items: ["milk"] }] });
      out.notes = [n1.block.ids.length, n2.block.ids.length, by("notes_show").run().out.includes("[x] milk")];
      by("notes_edit").run({ changes: [{ action: "delete_note", note: "Smoke list", kind: "checklist", items: [] }] });
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (o.chart.join() !== "chart,bar,3,3,5,4") bad.push("chart " + o.chart);
    if (o.chances[0] !== "chances" || o.chances[1] !== "25,75" || o.chances[2] !== 1) bad.push("chances " + o.chances);
    if (o.music[0] !== "music" || !/Melody/.test(o.music[1]) || !/Drums/.test(o.music[1]) || o.music[2] !== 9 * 4) bad.push("music " + o.music);
    if (!(o.midi > 400)) bad.push("midi " + o.midi);
    if (o.notes.join() !== "1,1,true") bad.push("notes " + o.notes);
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("song and sound-choice cards draw", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const out = {};
      const act = songCard({ type: "song", active: true, status: "Composing and singing… 5 of 50", completed: 5, total: 50 });
      out.active = [act.querySelector(".q").textContent, act.querySelector(".bar i").style.width];
      const done = songCard({ type: "song", active: false, tags: "pop, upbeat", lyrics: "[verse] la la", song: { url: "/song/20260101120000-pop.mp3", file: "20260101120000-pop.mp3", seconds: 60, took: 40 } });
      out.done = [done.querySelector("audio")?.getAttribute("src"), done.querySelector("pre").textContent, done.querySelector("a[download]")?.getAttribute("download"), done.querySelector("small").textContent];
      out.err = songCard({ type: "song", active: false, error: "no GPU" }).textContent;
      const song = musicTest.composeSong({ title: "card", style: "pop", key: "C major", bpm: 100, progression: ["I","V","vi","IV"], motif: "3/1 5/1 6/1 5/1", structure: [{ name: "A", bars: 4, energy: 2, melody: "A" }] });
      const card = musicCard({ type: "music", song }); document.body.appendChild(card); await new Promise(r => setTimeout(r, 400));
      out.sel = [...card.querySelectorAll('[data-a="engine"] option')].map(x => x.value).join(",");
      out.has = ["play", "midi", "wav", "compare"].map(a => !!card.querySelector('[data-a="' + a + '"]'));
      card.remove();
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (!/Composing/.test(o.active[0]) || o.active[1] !== "10%") bad.push("active song card " + o.active);
    if (!/\/song\/20260101120000-pop\.mp3$/.test(o.done[0]) || !/la la/.test(o.done[1]) || o.done[2] !== "20260101120000-pop.mp3" || !/60 s/.test(o.done[3])) bad.push("song card " + o.done);
    if (!/no GPU/.test(o.err)) bad.push("song error card");
    if (!/^classic/.test(o.sel)) bad.push("sound choices " + o.sel);
    if (o.has.join() !== "true,true,true,true") bad.push("music card parts " + o.has);
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("the song tool is offered with a proper form", () => {
    const t = ev("JSON.stringify(CHAT_TOOLS.find(t => t.name === 'make_song')?.def)");
    if (!t) return "make_song missing";
    const d = JSON.parse(t).function;
    return (d.parameters.required.includes("tags") && d.parameters.properties.lyrics && d.parameters.properties.seconds && /ACE-Step/.test(d.description)) || "form incomplete";
  });
  await tryIt("Settings → Tools → Music: song model and sound banks", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const orig = window.pcCall, out = {}, box = () => document.querySelector("#musicBox");
      const had = !!box(); if (!had) document.body.insertAdjacentHTML("beforeend", '<div id="musicBox"></div>');   // the real one in Settings, if it is there
      const mk = (song, banks) => (window.pcCall = async (path) => path === "/agent/music/status" ? song : { banks });
      const bank = (id, extra) => ({ id, name: id === "musescore" ? "MuseScore General" : "GeneralUser GS", about: "x", license: "MIT", size: 39900972, installed: false, ...extra });
      mk({ installed: false, hasComfy: true, sizeBytes: 7699743341, download: { running: false } }, [bank("musescore"), bank("generaluser", { installed: true })]);
      await paintMusicSetup(); const a = [...box().querySelectorAll(".mem-item")];
      out.rows = a.length; out.song = a[0].textContent; out.songBtn = a[0].querySelector("button")?.textContent; out.b1 = a[1].querySelector("button")?.textContent; out.b2 = a[2].querySelector("button")?.textContent;
      mk({ installed: false, hasComfy: true, sizeBytes: 7699743341, download: { running: true, got: 3.85e9, total: 7.7e9 } }, [bank("musescore", { running: true, got: 1e7, total: 4e7 }), bank("generaluser")]);
      await paintMusicSetup(); out.running = box().textContent;
      mk({ installed: false, hasComfy: false, sizeBytes: 7699743341, download: { running: false } }, []);
      await paintMusicSetup(); out.noComfy = box().textContent + "|btn=" + box().querySelectorAll("button").length;
      mk({ installed: true, hasComfy: true, sizeBytes: 7699743341, download: { running: false } }, []);
      await paintMusicSetup(); out.installed = box().textContent + "|" + box().querySelector("button")?.textContent;
      window.pcCall = async () => { throw new Error("offline"); }; await paintMusicSetup(); out.offline = box().textContent;
      window.pcCall = orig; if (!had) box().remove(); else box().innerHTML = ""; clearTimeout(musicPoll);
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (o.rows !== 3 || !/ACE-Step/.test(o.song) || !/^Download \(7\.\d GB\)$/.test(o.songBtn || "")) bad.push("rows " + JSON.stringify([o.rows, o.songBtn]));
    if (!/^Download \(\d+ MB\)$/.test(o.b1 || "") || o.b2 !== "Remove") bad.push("bank buttons " + [o.b1, o.b2]);
    if (!/Downloading… 50%/.test(o.running) || !/Downloading… 25%/.test(o.running)) bad.push("progress " + o.running.slice(0, 200));
    if (!/Needs the picture engine/.test(o.noComfy) || !/btn=0/.test(o.noComfy)) bad.push("no ComfyUI case " + o.noComfy.slice(-80));
    if (!/Installed/.test(o.installed) || !/Remove$/.test(o.installed)) bad.push("installed " + o.installed.slice(-60));
    if (!/Connect to your PC/.test(o.offline)) bad.push("offline " + o.offline);
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("Settings → Tools → Add-ons: sharper pictures, natural voice, better search", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const orig = window.pcCall, out = {}, box = () => document.querySelector("#addonsBox");
      const had = !!box(); if (!had) document.body.insertAdjacentHTML("beforeend", '<div id="addonsBox"></div>');
      // the two voice add-ons (Chatterbox, Qwen3-TTS) follow the Kokoro row's state unless given
      const mk = (up, kk, sx, cl = { installed: !!kk.installed, install: {} }, qt = cl) => (window.pcCall = async (path) => path.startsWith("/agent/upscale/") ? up : path.startsWith("/agent/kokoro/") ? kk : path.startsWith("/agent/searxng/") ? sx : path.startsWith("/agent/clone/") ? cl : path.startsWith("/agent/qwentts/") ? qt : { scans: true });
      const voices = [{ id: "af_heart", name: "Heart · American, woman" }, { id: "bm_george", name: "George · British, man" }];
      mk({ installed: false, hasComfy: true, sizeBytes: 67040989, download: {} }, { installed: false, sizeBytes: 560e6, install: {} }, { installed: false, sizeBytes: 60e6, install: {} });
      await paintAddons(); let rows = [...box().querySelectorAll(".mem-item")];
      out.rows = rows.length; out.btns = rows.map((r) => r.querySelector("button")?.textContent || "");
      out.text = box().textContent;
      mk({ installed: false, hasComfy: true, download: { running: true, got: 33e6, total: 67e6 } }, { installed: false, install: { running: true, step: "Downloading the voice model…", got: 140e6, total: 560e6 } }, { installed: false, install: { running: true, step: "Installing what it needs (a minute or two)…" } });
      await paintAddons(); out.running = box().textContent; clearTimeout(addonsPoll);
      mk({ installed: true, hasComfy: true, download: {} }, { installed: true, on: true, voice: "bm_george", voices, install: {} }, { installed: true, install: {} });
      await paintAddons(); out.ok = [...box().querySelectorAll(".mem-item[data-id] > button")].map((b) => b.textContent);
      out.voice = box().querySelector(".kk-voice")?.value; out.on = box().querySelector(".kk-on")?.checked; out.flags = [window.upscaleOk, window.searxOk];
      mk({ installed: false, hasComfy: false, download: {} }, { installed: false, install: { error: "Not enough free disk space" } }, { installed: false, install: {} });
      await paintAddons(); out.noComfy = box().querySelector('[data-id="upscale"]').textContent + "|btn=" + box().querySelectorAll('[data-id="upscale"] button').length; out.err = box().textContent;
      window.pcCall = async () => { throw new Error("offline"); }; await paintAddons(); out.offline = box().textContent;
      window.pcCall = orig; if (!had) box().remove(); else box().innerHTML = ""; window.upscaleOk = window.searxOk = false;
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (o.rows !== 6 || o.btns.slice(0, 5).join() !== "Download (64 MB),Download (534 MB),Download (6.5 GB),Download (301 MB),Download (57 MB)" || o.btns[5] !== "") bad.push("rows " + JSON.stringify([o.rows, o.btns]));
    if (!/Real-ESRGAN/.test(o.text) || !/Kokoro/.test(o.text) || !/SearXNG/.test(o.text) || !/Chatterbox/.test(o.text) || !/Qwen3-TTS/.test(o.text) || !/built into Windows/.test(o.text)) bad.push("names " + o.text.slice(0, 120));
    if (!/Downloading… 49%/.test(o.running) || !/voice model… 25%/.test(o.running) || !/Installing what it needs/.test(o.running)) bad.push("progress " + o.running.slice(0, 300));
    if (o.ok.join() !== "Remove,Remove,Remove,Remove,Remove" || o.voice !== "bm_george" || o.on !== true || o.flags.join() !== "true,true") bad.push("installed " + JSON.stringify([o.ok, o.voice, o.on, o.flags]));
    if (!/Needs the picture engine/.test(o.noComfy) || !/btn=0/.test(o.noComfy) || !/Not enough free disk space/.test(o.err)) bad.push("no ComfyUI / error " + o.noComfy.slice(-60));
    if (!/Connect to your PC/.test(o.offline)) bad.push("offline " + o.offline);
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("pictures get a Sharper button once the sharpener is installed, and it swaps in the sharper picture", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const orig = window.pcCall, out = {}, px = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
      const m = { role: "assistant", genImage: px, prompt: "a cat" };
      const d = botBubble(m, 0); document.body.appendChild(d);
      window.upscaleOk = false; fillBot(d, m, 0); out.before = !!d.querySelector('.actions [aria-label^="Make it sharper"]');
      window.upscaleOk = true; fillBot(d, m, 0); const b = d.querySelector('.actions [aria-label^="Make it sharper"]'); out.after = !!b;
      let sent = null; window.pcCall = async (path, body) => { sent = [path, body.scale, body.image === px]; return { image: px + "", width: 2048, height: 2048, pcFile: { rel: "Pictures/x-sharper-2x.png" } }; };
      const keepRender = window.renderMessages, keepSave = window.saveChats; window.renderMessages = () => {}; window.saveChats = () => {};
      await sharpen(m, b); out.sent = sent; out.sharper = m.sharper;
      fillBot(d, m, 0); out.again = !!d.querySelector('.actions [aria-label^="Make it sharper"]');
      window.renderMessages = keepRender; window.saveChats = keepSave; window.pcCall = orig; window.upscaleOk = false; d.remove();
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (o.before || !o.after) bad.push("button " + [o.before, o.after]);
    if (!o.sent || o.sent[0] !== "/agent/upscale/run" || o.sent[1] !== 2 || !o.sent[2]) bad.push("request " + JSON.stringify(o.sent));
    if (!o.sharper || o.sharper.width !== 2048 || o.sharper.file !== "Pictures/x-sharper-2x.png") bad.push("result " + JSON.stringify(o.sharper));
    if (o.again) bad.push("still offers Sharper on a sharpened picture");
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("web searches go to the PC first (SearXNG there when installed), the server only when the PC's search fails", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const orig = window.pcCall, keepConn = connected, keepFetch = window.fetch, keepVis = window.visibleSearchVia, calls = [];
      let pcDown = false;
      window.visibleSearchVia = () => "";     // the quiet search first; the visible one (in a browser tab) at the end
      window.pcCall = async (path, body) => { calls.push(path + ":" + body.query); if (pcDown) throw new Error("offline"); return { results: [{ title: "t", url: "https://example.org/" }], via: "searxng" }; };
      window.fetch = async () => { calls.push("server"); return new Response("{}", { status: 500 }); };
      connected = true; window.searxOk = true;
      const j = await webTool("web_search", { query: "rtx 5070" });
      window.searxOk = false; calls.push("--");
      await webTool("web_search", { query: "rtx 5070" }).catch(() => {});
      pcDown = true; calls.push("--");
      await webTool("web_search", { query: "rtx 5070" }).catch(() => {});
      pcDown = false; calls.push("--"); window.visibleSearchVia = () => "pc";
      await webTool("web_search", { query: "rtx 5070" }).catch(() => {});
      connected = keepConn; window.pcCall = orig; window.fetch = keepFetch; window.visibleSearchVia = keepVis;
      return JSON.stringify({ via: j.via, calls });
    })()`));
    const want = ["/agent/search:rtx 5070", "--", "/agent/search:rtx 5070", "--", "/agent/search:rtx 5070", "server", "--", "/browser/search:rtx 5070"];
    return (o.via === "searxng" && JSON.stringify(o.calls) === JSON.stringify(want)) || "calls " + JSON.stringify(o);
  });
  await tryIt("Input & Output: the page, Jarvis's devices, and sound following the chosen speakers", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const out = {}, S = window.AlbatrossSound, keepJ = window.jarvisCall, keepCfg = S.settings(), sent = [];
      // sound follows the chosen speakers: new Audio elements and AudioContexts are pointed at it
      const mp = HTMLMediaElement.prototype, keepSink = mp.setSinkId, sinks = [];
      mp.setSinkId = function (id) { sinks.push("el:" + id); return Promise.resolve(); };
      const base = Object.getPrototypeOf(window.AudioContext.prototype), keepCtxSink = base.setSinkId;
      base.setSinkId = function (id) { sinks.push("ctx:" + id); return Promise.resolve(); };
      S._set({ out: { id: "spk1", label: "Desk speakers" } });
      new Audio(); const ctx = new AudioContext(); ctx.close();
      S._set({}); new Audio();
      out.sinks = sinks; out.isAudio = new Audio() instanceof HTMLAudioElement;
      mp.setSinkId = keepSink; if (keepCtxSink) base.setSinkId = keepCtxSink; else delete base.setSinkId;
      // the page with Jarvis running
      window.jarvisCall = async (method, path, body) => {
        if (method === "POST") { sent.push(body); return { status: 200, j: {} }; }
        return { status: 200, j: { inputs: ["Mikrofon (USB Audio)", "Kopfhörer (Deine Airpods - Find My)"], outputs: ["Lautsprecher (Realtek)", "Kopfhörer (Deine Airpods - Find My)"], input: "", output: "Lautsprecher (Realtek)" } };
      };
      S._set({ in: { id: "m1", label: "Default - Mikrofon (USB Audio)" } });
      openSettings("sound"); document.querySelector('#settings .tabs [data-tab="sound"]').click();
      for (let i = 0; i < 50 && !document.querySelector("#soundBox #jvIn"); i++) await new Promise((r) => setTimeout(r, 100));   // a slow machine takes longer than 600 ms
      await new Promise((r) => setTimeout(r, 100));
      const box = document.querySelector("#soundBox");
      out.text = box.textContent; out.hasIn = !!box.querySelector("#sndIn"); out.hasOut = !!box.querySelector("#sndOut");
      out.jvOut = box.querySelector("#jvOut")?.value; out.jvInOpts = [...(box.querySelector("#jvIn")?.options || [])].map((x) => x.value);
      let jin = null; for (let i = 0; i < 50 && !(jin = box.querySelector("#jvIn")); i++) await new Promise((r) => setTimeout(r, 100));   // the pane can redraw itself (devices, permission): look it up again
      if (!jin) { document.querySelector('#settings .tabs [data-tab="sound"]').click(); for (let i = 0; i < 50 && !(jin = box.querySelector("#jvIn")); i++) await new Promise((r) => setTimeout(r, 100)); }   // a slower redraw from before can replace it once: draw the pane again
      if (!jin) { window.jarvisCall = keepJ; S._set(keepCfg); document.querySelector("#settings").close(); return JSON.stringify({ missing: box.textContent.slice(0, 300) }); }
      jin.value = "Kopfhörer (Deine Airpods - Find My)"; jin.dispatchEvent(new Event("change"));
      out.btNote = box.querySelector("#jvInNote").textContent;
      const same = box.querySelector("#jvSame"); out.sameShown = !same.hidden; same.click(); await new Promise((r) => setTimeout(r, 50));
      out.sent = sent;
      // Jarvis not running
      window.jarvisCall = async () => ({ status: 503, j: { offline: true, canStart: true } });
      await S.paint(); await new Promise((r) => setTimeout(r, 100));
      out.offline = box.querySelector("#sndJarvis").textContent;
      window.jarvisCall = keepJ; S._set(keepCfg); S.stopMeter(); document.querySelector("#settings").close();
      return JSON.stringify(out);
    })()`));
    if (o.missing !== undefined) return "the Jarvis microphone list never appeared; the pane said: " + o.missing;
    const bad = [];
    if (o.sinks.join() !== "el:spk1,ctx:spk1" || !o.isAudio) bad.push("speakers hook " + JSON.stringify([o.sinks, o.isAudio]));
    if (!o.hasIn || !o.hasOut || !/Here, in Moonbase/.test(o.text) || !/Jarvis on your PC/.test(o.text)) bad.push("page " + o.text.slice(0, 160));
    if (o.jvOut !== "Lautsprecher (Realtek)" || o.jvInOpts.join("|") !== "|Mikrofon (USB Audio)|Kopfhörer (Deine Airpods - Find My)") bad.push("jarvis lists " + JSON.stringify([o.jvOut, o.jvInOpts]));
    if (!/Bluetooth headset/.test(o.btNote)) bad.push("headset warning " + o.btNote);
    if (!o.sameShown || JSON.stringify(o.sent) !== JSON.stringify([{ input: "Kopfhörer (Deine Airpods - Find My)" }, { input: "Mikrofon (USB Audio)" }])) bad.push("sent " + JSON.stringify([o.sameShown, o.sent]));
    if (!/isn't running/.test(o.offline) || !/Start Jarvis/.test(o.offline)) bad.push("offline " + o.offline);
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("help: every tour step points at something that exists", async () => {
    const T = w.AlbatrossTour;
    if (!T || !T.TOPICS.length) return "no tours";
    const bad = await T.check();
    if (bad.length) return "missing: " + bad.join(" | ");
    // a tour really opens: spotlight and card appear above the page, Next moves on, Esc ends it
    await T.start("start"); await sleep(500);
    const root = d.querySelector("#tour"), card = root && root.querySelector(".tour-card");
    const shown = !!root && root.matches(":popover-open") && /1 of/.test(card.querySelector(".tour-step").textContent) && !!card.querySelector("h3").textContent;
    const hole = root.querySelector(".tour-hole").getBoundingClientRect();
    card.querySelector('[data-a="next"]').click(); await sleep(450);
    const moved = /2 of/.test(card.querySelector(".tour-step").textContent);
    T.stop();
    const closed = !root.matches(":popover-open");
    d.querySelector("#settings").close();
    return (shown && hole.width > 10 && moved && closed) || JSON.stringify({ shown, hole: hole.width, moved, closed });
  });
  await tryIt("Settings → Storage: this device, the PC's folders with sizes (Open asks the PC by name, never by path), and online", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const orig = window.pcCall, keepConn = connected, calls = [], out = {};
      const places = [
        { id: "chats", group: "Your things", title: "Chats", what: "Every chat", path: "C:/Users/x/AppData/Local/Albatross/Chats", exists: true, bytes: 1536 * 1024 * 1024, files: 80, more: false },
        { id: "ollama", group: "Models and add-ons", title: "Chat models (Ollama)", what: "Models", path: "C:/Moonbase/Ollama/models", exists: true, bytes: 50 * 1024 ** 3, files: 88, more: true },
        { id: "songs", group: "Your things", title: "Songs", what: "Songs", path: "C:/x/songs", exists: false, bytes: 0, files: 0, more: false },
      ];
      window.pcCall = async (path, body, method) => { calls.push((method || "POST") + " " + path + (body && body.id ? ":" + body.id : "")); if (path === "/pc/storage") return { places, disk: { drive: "C:", free: 200 * 1024 ** 3, total: 900 * 1024 ** 3 } }; if (path === "/pc/storage/backups") return { backups: [], folder: "C:/x/Backups" }; return { ok: true }; };
      connected = true;
      try {
        openSettings("storage"); await new Promise((r) => setTimeout(r, 300));
        const box = document.querySelector("#storageBox");
        out.on = document.querySelector('#settings .pane[data-pane="storage"]').classList.contains("on");
        out.heads = [...box.querySelectorAll(".st-h")].map((h) => h.textContent).join("|");
        out.groups = [...box.querySelectorAll(".st-group")].map((h) => h.textContent).join("|");
        out.chats = box.querySelector('[data-id="chats"] .st-size').textContent;
        out.models = box.querySelector('[data-id="ollama"] .st-size').textContent;
        out.path = box.querySelector('[data-id="chats"] .st-path').textContent;
        out.missing = !box.querySelector('[data-id="songs"] [data-open]') && /not there yet/.test(box.querySelector('[data-id="songs"]').textContent);
        out.sub = box.querySelector("#stPC .st-sub").textContent;
        box.querySelector('[data-id="ollama"] [data-open]').click(); await new Promise((r) => setTimeout(r, 50));
        out.calls = calls.filter((c) => c.includes("/pc/storage")).join(",");     // (opening Settings asks the PC other things too)
        out.device = box.querySelectorAll("#stDevice .st-row").length;
        connected = false; window.paintStorage(); await new Promise((r) => setTimeout(r, 100));
        out.off = box.querySelector("#stPC .st-sub").textContent;
        document.querySelector("#settings").close();
      } finally { window.pcCall = orig; connected = keepConn; }
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (!o.on || o.heads !== "This device|Your PC|Backups|Online") bad.push("sections " + o.heads);
    if (o.groups !== "Your things|Models and add-ons") bad.push("groups " + o.groups);
    if (!/^1\.5 GB80 files$/.test(o.chats) || !/^50\.0 GB\+88 files$/.test(o.models)) bad.push("sizes " + o.chats + " / " + o.models);
    if (o.path !== "C:/Users/x/AppData/Local/Albatross/Chats") bad.push("path " + o.path);
    if (!o.missing) bad.push("a folder that isn't there yet can still be opened");
    if (!/200\.0 GB free of 900\.0 GB/.test(o.sub) || !/uses 51\.5 GB/.test(o.sub)) bad.push("totals " + o.sub);
    if (o.calls !== "GET /pc/storage,GET /pc/storage/backups,POST /pc/storage/open:ollama") bad.push("calls " + o.calls);
    if (o.device < 5) bad.push("this device's rows: " + o.device);
    if (!/Connect to your PC/.test(o.off)) bad.push("without a PC: " + o.off);
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("Settings → Storage: clean-ups count first and ask, models you don't use, moving to another drive, a full drive warned, backup and restore", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const orig = window.pcCall, origConfirm = window.confirm, origConnect = window.connect, keepConn = connected, keepModels = models, calls = [], asked = [], out = {};
      window.connect = async () => { calls.push("connect"); };
      const GB = 1024 ** 3, now = Date.now(); let moving = null;
      const places = [
        { id: "ollama", group: "Models and add-ons", title: "Chat models (Ollama)", what: "Models", path: "C:/Moonbase/Ollama/models", exists: true, bytes: 40 * GB, files: 9, clean: [], movable: true },
        { id: "comfy", group: "Models and add-ons", title: "Picture engine (ComfyUI)", what: "ComfyUI", path: "C:/Moonbase/ComfyUI", real: "E:/Moonbase/ComfyUI", exists: true, bytes: 30 * GB, files: 9, movable: true,
          clean: [{ task: "comfy-temp", title: "ComfyUI's temp files", what: "Previews. Deleted." }] },
      ];
      window.pcCall = async (path, body, method) => {
        calls.push((method || "POST") + " " + path + (body ? " " + (path === "/pc/storage/backup" ? Object.keys(body.device || {}).join(" ") : JSON.stringify(body).slice(0, 160)) : ""));
        if (path === "/pc/storage") return { places, disk: { drive: "C:/", free: 2 * GB, total: 900 * GB }, low: [{ drive: "C:/", free: 2 * GB, total: 900 * GB, full: true }], move: moving };
        if (path === "/pc/storage/clean") return body.dry ? { files: 3, bytes: 3 * 1024 ** 2 } : { files: 3, of: 3, bin: false };
        if (path === "/pc/loadtimes") return { used: { "big:70b": now - 40 * 86400e3, "daily:8b": now - 3600e3, since: now - 90 * 86400e3 } };
        if (path === "/pc/storage/drives") return { drives: [{ drive: "C:/", free: 2 * GB, total: 900 * GB }, { drive: "D:/", free: 500 * GB, total: 1000 * GB }, { drive: "F:/", free: 5 * GB, total: 64 * GB }] };
        if (path === "/pc/storage/move") return { move: moving = { id: body.id, title: "Chat models (Ollama)", to: "D:/Moonbase/Ollama models", phase: "copying", total: 40 * GB, copied: 0, done: false, at: now } };   // (and the list says so from now on)
        if (path === "/pc/storage/backups") return { backups: [{ name: "Moonbase backup 2026-12-19 10-00-00.zip", bytes: 2e6, at: now }], folder: "C:/x/Backups" };
        if (path === "/pc/storage/backup") return { name: "b.zip", bytes: 1e6, parts: { chats: 2, vaults: 1, tools: 0, device: 3 } };
        if (path === "/pc/storage/restore") return { got: { chats: 1, vaults: 0, tools: 0 }, device: null };
        return { ok: true };
      };
      window.confirm = (q) => { asked.push(q); return !/this device's settings/.test(q); };
      models = [{ name: "daily:8b", size: 5 * GB }, { name: "big:70b", size: 40 * GB }, { name: "cloudy:cloud", size: 1, cloud: true }];
      connected = true;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      try {
        openSettings(); switchTab("storage"); await wait(300);
        const box = document.querySelector("#storageBox");
        out.warn = box.querySelector(".st-warn")?.textContent || "";
        out.real = box.querySelector('[data-id="comfy"] .st-real')?.textContent || "";
        out.ollamaActs = [...box.querySelectorAll('[data-id="ollama"] .st-acts button')].map((b) => b.textContent).join("|");
        out.step = 1; box.querySelector('[data-id="comfy"] [data-clean]').click(); await wait(80);
        out.clean = calls.filter((c) => c.includes("/pc/storage/clean")).join(" ; ");
        out.cleanAsk = asked[0] || "";
        out.step = 2; box.querySelector('[data-id="ollama"] [data-unused]').click(); await wait(80);
        out.unused = [...box.querySelectorAll('[data-id="ollama"] .st-model')].map((r) => r.dataset.name + "=" + r.querySelector("small").textContent).join(" ; ");
        out.step = 3; box.querySelector('[data-id="ollama"] .st-model button').click(); await wait(50);
        out.removed = calls.filter((c) => c.includes("/pc/modeldelete")).join(" ; "); out.reconnected = calls.includes("connect");
        out.step = 4; box.querySelector('[data-id="ollama"] [data-unused]').click(); box.querySelector('[data-id="comfy"] [data-move]').click(); await wait(80);
        out.comfyDrives = [...box.querySelectorAll('[data-id="comfy"] [data-drive]')].map((b) => b.dataset.drive + (b.disabled ? "(no room)" : "") + "=" + b.firstChild.textContent).join(" ; ");
        out.step = 5; box.querySelector('[data-id="comfy"] [data-drive="D:/"]').click(); await wait(80);
        out.move = calls.filter((c) => c.includes("/pc/storage/move")).join(" ; ");
        out.moving = box.querySelector(".st-move")?.textContent || "";
        out.step = 6; document.querySelector("#stBackupNow").click(); await wait(80);
        out.backup = calls.find((c) => c.includes("/pc/storage/backup ")) || "";
        out.step = 7; box.querySelector("#stBackup [data-restore]").click(); await wait(80);
        out.restore = calls.filter((c) => c.includes("/pc/storage/restore")).join(" ; ");
        document.querySelector("#settings").close();
      } catch (e) { out.err = "step " + out.step + ": " + e.message; } finally { window.pcCall = orig; window.confirm = origConfirm; window.connect = origConnect; connected = keepConn; models = keepModels; }
      return JSON.stringify(out);
    })()`));
    const bad = o.err ? [o.err] : [];
    if (!/Drive C:\/ is full: 2\.0 GB free/.test(o.warn)) bad.push("warning " + o.warn);
    if (!/Moved to E:\/Moonbase\/ComfyUI/.test(o.real)) bad.push("moved " + o.real);
    if (o.ollamaActs !== "Models you don't use|Move to another drive") bad.push("ollama actions " + o.ollamaActs);
    if (!/"dry":true/.test(o.clean.split(" ; ")[0] || "") || !/comfy-temp/.test(o.clean) || o.clean.split(" ; ").length !== 2 || /"dry":true/.test(o.clean.split(" ; ")[1])) bad.push("clean " + o.clean);
    if (!/3 files, 3\.0 MB/.test(o.cleanAsk)) bad.push("clean question " + o.cleanAsk);
    if (o.unused !== "big:70b=used 40 days ago ; daily:8b=used today") bad.push("unused " + o.unused);
    if (!/modeldelete \{"name":"big:70b"\}/.test(o.removed)) bad.push("remove " + o.removed);
    if (!o.reconnected) bad.push("the model list isn't refreshed after a removal");
    if (o.comfyDrives !== "C:/(no room)=Back to C:/ ; D:/=To D:/ ; F:/(no room)=To F:/") bad.push("drives " + o.comfyDrives);
    if (!/"id":"comfy","drive":"D:\/"/.test(o.move)) bad.push("move " + o.move);
    if (!/Copying: 0 bytes of 40\.0 GB/.test(o.moving)) bad.push("progress " + o.moving);
    if (!/burrow\.settings/.test(o.backup)) bad.push("backup sends this device's settings: " + o.backup);
    if (!/"device":false/.test(o.restore) || !/Moonbase backup 2026-12-19 10-00-00\.zip/.test(o.restore)) bad.push("restore " + o.restore);
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("help: the Settings tab lists the tours and What's this? explains a click", async () => {
    w.openSettings("help"); await sleep(150);
    const topics = d.querySelectorAll("#helpTopics .help-topic").length, tab = d.querySelector('#settings .tabs [data-tab="help"]').classList.contains("on");
    d.querySelector("#settings").close();
    w.setView("chat"); await sleep(150);     // the effort button is in the chat's composer
    w.AlbatrossTour.whatsThis(); await sleep(150);
    const root = d.querySelector("#tour"), rect = d.querySelector("#effortBtn").getBoundingClientRect();
    d.querySelector("#effortBtn").dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true, clientX: rect.left + 8, clientY: rect.top + 8 }));
    await sleep(300);
    const said = root.querySelector("h3").textContent + " | " + root.querySelector("p").textContent;
    w.AlbatrossTour.stop();
    return (topics >= 6 && tab && /thinks/i.test(said)) || JSON.stringify({ topics, tab, said });
  });
  await tryIt("screen help: look, point, clear; the button and the Settings switch follow the Windows app", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const calls = [], out = {};
      // without the Windows app the button explains itself
      const keepToast = window.toast; window.toast = (t) => { out.noApp = t; };     // its own message (an earlier check's late toast can't overwrite it)
      try { document.querySelector("#screenBtn").click(); await new Promise(r => setTimeout(r, 200)); } finally { window.toast = keepToast; }
      window.albatrossDesktop = {
        screenAvailable: async () => true,
        screenLook: async (opts) => { calls.push(["look", opts]); return { ok: true, title: "Demo app", proc: "demo", rect: {}, image: { b64: "QUJD", w: 10, h: 10 }, elements: [{ n: 1, kind: "button", name: "Save", src: "ui" }, { n: 2, kind: "text", name: "Welcome", src: "ocr" }], list: "1 button 'Save'; 2 text 'Welcome' (read from the screen)" }; },
        screenShow: async (items, s) => { calls.push(["show", items, s]); return { shown: items.length }; },
        screenClear: async () => { calls.push(["clear"]); return true; },
        healthPopup: async () => true, setHealthPopup: async (on) => { calls.push(["health", on]); return on; },
      };
      await refreshScreenOk(); out.ok = window.screenOk;
      const by = (n) => CHAT_TOOLS.find(t => t.name === n), reply = { blocks: [] }, images = [], ctx = { reply, redraw() {}, images };
      const look = await by("look_at_screen").run({}, ctx);
      const show = await by("show_on_screen").run({ items: [{ n: 1, label: "Click here to save" }], seconds: 12 }, ctx);
      const clear = await by("show_on_screen").run({ items: [] }, ctx);
      out.look = look.out; out.images = images.length; out.block = reply.blocks[0] && [reply.blocks[0].type, reply.blocks[0].title, reply.blocks[0].count];
      out.show = show.out; out.clear = clear.out; out.calls = calls.map((c) => c[0]).join(","); out.showArgs = JSON.stringify(calls[1].slice(1)); out.card = screenCard(reply.blocks[0]).textContent;
      openSettings("help"); await new Promise(r => setTimeout(r, 250)); await paintHealthToggle();
      const sw = document.querySelector("#healthPopupOn"); out.toggle = sw.checked + "/" + sw.disabled;
      sw.checked = false; sw.dispatchEvent(new Event("change")); await new Promise(r => setTimeout(r, 200)); out.toggled = JSON.stringify(calls.filter((c) => c[0] === "health"));
      document.querySelector("#settings").close();
      delete window.albatrossDesktop; await refreshScreenOk(); out.after = window.screenOk;
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (!/Windows/.test(o.noApp)) bad.push("button without the app said: " + o.noApp);
    if (o.ok !== true || o.after !== false) bad.push("availability " + o.ok + "/" + o.after);
    if (!/Demo app/.test(o.look) || !/1 button 'Save'/.test(o.look) || !/never invent/.test(o.look) || !/read from the screen/.test(o.look) || o.images !== 1) bad.push("look: " + o.look.slice(0, 120));
    if (!o.block || o.block[0] !== "screen" || o.block[2] !== 2 || !/Demo app/.test(o.card) || !/2 things/.test(o.card)) bad.push("card " + JSON.stringify(o.block) + " " + o.card);
    if (!/Pointing at 1 thing/.test(o.show) || !/12/.test(o.showArgs) || !/Click here to save/.test(o.showArgs)) bad.push("show: " + o.show + " " + o.showArgs);
    if (!/gone/.test(o.clear) || o.calls !== "look,show,clear") bad.push("clear/calls: " + o.clear + " " + o.calls);
    if (o.toggle !== "true/false" || !/false/.test(o.toggled)) bad.push("switch " + o.toggle + " " + o.toggled);
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("the screen tools have proper forms", () => {
    const names = ev("CHAT_TOOLS.map(t => t.name)");
    for (const n of ["look_at_screen", "show_on_screen"]) if (!names.includes(n)) return "missing " + n;
    const f = JSON.parse(ev("JSON.stringify(CHAT_TOOLS.find(t => t.name === 'show_on_screen').def)")).function.parameters;
    return (f.required.includes("items") && f.properties.items.items.properties.n && f.properties.items.items.required.includes("n")) || "show_on_screen form incomplete";
  });
  await tryIt("reasoning a model writes into its answer goes to the thinking block, never into the answer", () => {
    const sp = (x) => w.splitThinking(x), bad = [];
    const cases = [
      ["<think>plan the reply</think>Hello there", "plan the reply", "Hello there"],
      ["<think>still working it out", "still working it out", ""],
      ["The user wants a greeting.\n</think>\n\nHi!", "The user wants a greeting.", "Hi!"],
      ["<|channel|>analysis<|message|>check the sum<|end|><|start|>assistant<|channel|>final<|message|>391", "check the sum", "391"],
      ["Just a normal answer with x < y in it.", "", "Just a normal answer with x < y in it."],
    ];
    for (const [raw, think, answer] of cases) { const r = sp(raw); if (r.think !== think || r.answer !== answer) bad.push(JSON.stringify(raw).slice(0, 40) + " -> " + JSON.stringify(r)); }
    if (!sp("<think>a").open || sp("<think>a</think>b").open) bad.push("open flag");
    // streamed in small pieces, with the tags split across pieces: the answer may never show reasoning or half a tag
    for (const chunks of [["<thi", "nk>pla", "n the re", "ply</th", "ink>Hel", "lo"], ["<|chan", "nel|>analysis<|mes", "sage|>sum it", "<|end|><|start|>assistant<|channel|>final<|message|>39", "1"]]) {
      let acc = "";
      for (const ch of chunks) { acc += ch; const a = sp(acc).answer; if (/plan|sum it|<\/?t|<\|/.test(a)) { bad.push("leak while streaming: " + JSON.stringify(a)); break; } }
      const end = sp(acc); if (!/^(Hello|391)$/.test(end.answer)) bad.push("final answer " + JSON.stringify(end.answer));
    }
    // Max's review: OK or a remark keeps the answer; a real corrected answer replaces it
    const orig = "Here are three tips for sleeping better: keep the room cool and dark, go to bed at the same time every day, and put the phone away an hour before.";
    const rv = (x) => w.reviewResult(orig, x);
    if (rv("OK") !== orig || rv("OK.") !== orig) bad.push("plain OK");
    if (rv("I read the request again and checked every tip. Everything is correct and complete. OK") !== orig) bad.push("a remark replaced the answer");
    if (rv("Looks good.") !== orig) bad.push("a short remark replaced the answer");
    if (rv("Actually, I think what happened is: this appears to be a fresh conversation where the user only sent the app note asking me to check my previous answer.") !== orig) bad.push("rambling about the check replaced the answer");
    if (rv("Wait, let me look at my previous answer again. The user wanted a list, and it has one.") !== orig) bad.push("a thinking-out-loud remark replaced the answer");
    if (rv("<think>checking</think>OK") !== orig) bad.push("OK after thinking");
    const fixed = "Three tips for sleeping better: keep the bedroom cool (about 18 °C) and dark, keep the same bedtime every day, and stop screens an hour before bed.";
    if (rv(fixed) !== fixed) bad.push("a real correction was not taken");
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("the real chat path: leaked reasoning lands in the thinking block, and Max's review remark doesn't replace the answer", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const NL = String.fromCharCode(10), origApi = chatApi, origCaps = getCaps, origEffort = S.effort, origThink = S.think, out = {};
      const stream = (parts) => new Response(new ReadableStream({ start(c) { const e = new TextEncoder(); for (const p of parts) c.enqueue(e.encode(JSON.stringify(p) + NL)); c.close(); } }));
      const piece = (content) => ({ message: { role: "assistant", content } });
      let calls = 0, script = [];
      window.chatApi = async () => stream(script[calls++] || [piece("?"), { done: true }]);
      window.getCaps = async () => ["completion", "thinking"];
      setView("chat"); await new Promise(r => setTimeout(r, 150));
      const run = async (effort, scripts) => {
        S.effort = effort; S.think = true; calls = 0; script = scripts;
        current.messages.push({ role: "user", content: "Is pizza good?" });
        await chat("fake-model");
        const m = current.messages[current.messages.length - 1];
        const r = { content: m.content, thinking: (m.blocks || []).filter(b => b.type === "thinking").map(b => b.text).join(" / "), calls };
        current.messages.splice(-2, 2);
        return r;
      };
      out.leak = await run("medium", [[piece("<thi"), piece("nk>The user asks about pizza. I should "), piece("say yes.</th"), piece("ink>Pizza is "), piece("great."), { done: true, eval_count: 9, eval_duration: 1e9 }]]);
      out.lone = await run("medium", [[piece("Okay, the user wants to know about pizza." + NL), piece("</think>" + NL + NL + "Yes, pizza is good."), { done: true }]]);
      const answer = "Yes: pizza is good. A thin crust, ripe tomatoes, real mozzarella and a very hot oven make the difference between average and great.";
      out.review = await run("max", [[piece(answer), { done: true }], [piece("I read the question again and checked the answer: it is correct and complete. OK"), { done: true }]]);
      window.chatApi = origApi; window.getCaps = origCaps; S.effort = origEffort; S.think = origThink; saveChats();
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (o.leak.content !== "Pizza is great." || !/user asks about pizza/.test(o.leak.thinking)) bad.push("leak " + JSON.stringify(o.leak));
    if (o.lone.content !== "Yes, pizza is good." || !/wants to know about pizza/.test(o.lone.thinking)) bad.push("lone " + JSON.stringify(o.lone));
    if (o.review.calls !== 2 || !/^Yes: pizza is good\./.test(o.review.content)) bad.push("review " + JSON.stringify(o.review));
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("Chrome sidebar: the user's own tools are offered to the model (as my_...), run through the extension, and show as a card", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const NL = String.fromCharCode(10), origApi = chatApi, origCaps = getCaps, origCall = window.callChromeTool, origTools = window.chromeTools, out = {};
      const stream = (parts) => new Response(new ReadableStream({ start(c) { const e = new TextEncoder(); for (const p of parts) c.enqueue(e.encode(JSON.stringify(p) + NL)); c.close(); } }));
      const bodies = [], calls = [];
      const script = [[{ message: { role: "assistant", content: "", tool_calls: [{ function: { name: "my_word_count", arguments: { word: "pizza" } } }] } }, { done: true }],
        [{ message: { role: "assistant", content: "The page says pizza 3 times." } }, { done: true }]];
      let n = 0;
      window.chatApi = async (body) => { bodies.push(JSON.parse(JSON.stringify(body))); return stream(script[n++] || [{ message: { role: "assistant", content: "?" } }, { done: true }]); };
      window.getCaps = async () => ["completion", "tools"];
      setView("chat"); await new Promise(r => setTimeout(r, 150));
      window.chromeTools = [{ name: "word_count", description: "Counts a word on the page", kind: "page", params: [{ name: "word", type: "string", description: "The word", required: true }, { name: "limit", type: "number", description: "", required: false }] }];
      window.callChromeTool = async (name, args) => { calls.push([name, args]); return "3 matches"; };
      window.EMBED_CHROME = true;
      try {
        current.messages.push({ role: "user", content: "How often does the page say pizza?" });
        try { await chat("fake-model"); } catch (e) { out.err = String(e && e.stack || e).slice(0, 400); } await new Promise(r => setTimeout(r, 200));
        const m = current.messages[current.messages.length - 1]; out.nb = bodies.length; out.last = String(m.content || "").slice(0, 200);
        if (!bodies.length) return JSON.stringify(out);
        const tool = (bodies[0].tools || []).map(t => t.function).find(f => f.name === "my_word_count");
        out.offered = !!tool && tool.parameters.required.join() === "word" && tool.parameters.properties.limit.type === "number" && /Counts a word/.test(tool.description);
        out.called = JSON.stringify(calls);
        out.block = (m.blocks || []).some(b => b.type === "mytool" && b.name === "word_count" && b.result === "3 matches" && !b.active);
        out.back = JSON.stringify(bodies[1] ? bodies[1].messages : "").includes("3 matches");
        out.answer = m.content;
        const card = [...document.querySelectorAll(".mytool")].pop();
        out.card = !!card && /word_count/.test(card.textContent) && /3 matches/.test(card.textContent);
        current.messages.splice(-2, 2);
      } finally { window.EMBED_CHROME = false; window.chatApi = origApi; window.getCaps = origCaps; window.callChromeTool = origCall; window.chromeTools = origTools; saveChats(); }
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (!o.offered) bad.push("the tool wasn't offered with its form");
    if (o.called !== '[["word_count",{"word":"pizza"}]]') bad.push("the extension was called with " + o.called);
    if (!o.block) bad.push("no tool card block in the answer");
    if (!o.back) bad.push("the result didn't go back to the model");
    if (!o.card) bad.push("the card isn't on the page");
    return bad.length ? bad.join(" | ") + " " + JSON.stringify(o) : true;
  });
  await tryIt("tools on the PC: offered to the model as pc_..., run on the PC, shown as a card, and listed in Settings → Tools → Your tools", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const NL = String.fromCharCode(10), origApi = chatApi, origCaps = getCaps, origPc = window.pcCall, out = {};
      const stream = (parts) => new Response(new ReadableStream({ start(c) { const e = new TextEncoder(); for (const p of parts) c.enqueue(e.encode(JSON.stringify(p) + NL)); c.close(); } }));
      const bodies = [], pc = [];
      const script = [[{ message: { role: "assistant", content: "", tool_calls: [{ function: { name: "pc_weather", arguments: { city: "Berlin" } } }] } }, { done: true }],
        [{ message: { role: "assistant", content: "It is sunny in Berlin." } }, { done: true }]];
      let n = 0;
      window.chatApi = async (body) => { bodies.push(JSON.parse(JSON.stringify(body))); return stream(script[n++] || [{ message: { role: "assistant", content: "?" } }, { done: true }]); };
      window.getCaps = async () => ["completion", "tools"];
      window.pcCall = async (path, body) => {
        pc.push(path);
        if (path === "/agent/mytools/list") return { tools: [{ name: "pc_weather", description: "Gets the weather for a city", kind: "http", source: "website", schema: { type: "object", properties: { city: { type: "string", description: "The city" } }, required: ["city"] } }, { name: "pc_files_read", description: "Reads a file", kind: "mcp", source: "files", schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } }], servers: [{ name: "files", state: "ready", error: "", tools: 1 }], dir: "C:/host/my-tools" };
        if (path === "/agent/mytools/run") return { result: "Berlin: sunny, 18 C" };
        throw new Error("not stubbed: " + path);
      };
      hostTools.at = 0;
      setView("chat"); await new Promise(r => setTimeout(r, 150));
      try {
        current.messages.push({ role: "user", content: "What is the weather in Berlin?" });
        try { await chat("fake-model"); } catch (e) { out.err = String(e && e.stack || e).slice(0, 300); } await new Promise(r => setTimeout(r, 200));
        const m = current.messages[current.messages.length - 1];
        const fns = (bodies[0] && bodies[0].tools || []).map(t => t.function);
        const wx = fns.find(f => f.name === "pc_weather");
        out.offered = !!wx && wx.parameters.required.join() === "city" && wx.parameters.properties.city.type === "string" && fns.some(f => f.name === "pc_files_read");
        out.block = (m.blocks || []).some(b => b.type === "mytool" && b.name === "pc_weather" && b.result === "Berlin: sunny, 18 C" && !b.active);
        out.back = JSON.stringify(bodies[1] ? bodies[1].messages : "").includes("Berlin: sunny");
        out.ran = pc.includes("/agent/mytools/run");
        current.messages.splice(-2, 2);
        // Settings → Tools → Your tools…
        hostTools.at = 0; document.querySelector("#ptOpen").click(); await new Promise(r => setTimeout(r, 400));
        const dlg = document.querySelector("#ptDlg");
        out.dlgOpen = dlg.open; out.cards = dlg.querySelectorAll("#ptList .pt-card").length; out.editBtns = dlg.querySelectorAll("#ptList .pt-card button").length;   // (#ptCat has the server catalog)
        out.serversText = document.querySelector("#ptServers").textContent; out.servers = out.serversText.includes("files (1 tools)");
        document.querySelector("#ptNew").click(); await new Promise(r => setTimeout(r, 50));
        out.catalog = [...dlg.querySelectorAll(".pt-cat button")].map(b => { try { const j = JSON.parse(b.dataset.config), n = Object.keys(j.servers)[0]; return j.servers[n].command + ":" + j.servers[n].args.length; } catch { return "bad"; } }).join();
        out.editorShown = !document.querySelector("#ptEdit").hidden && document.querySelector("#ptListView").hidden;
        document.querySelector("#ptKind").value = "prompt"; document.querySelector("#ptKind").onchange();
        out.kindFields = [...new Set([...dlg.querySelectorAll("[data-k]")].map(f => f.dataset.k + ":" + (f.hidden ? "hidden" : "shown")))].join();
        dlg.close();
      } finally { window.chatApi = origApi; window.getCaps = origCaps; window.pcCall = origPc; hostTools.at = 0; hostTools.list = []; hostTools.info = null; saveChats(); }
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (o.err) bad.push("chat threw " + o.err);
    if (!o.offered) bad.push("the PC tools weren't offered with their forms");
    if (!o.block) bad.push("no tool card with the result");
    if (!o.back) bad.push("the result didn't go back to the model");
    if (!o.ran) bad.push("the PC wasn't asked to run it");
    if (!o.dlgOpen || o.cards !== 2) bad.push("the Settings dialog doesn't list the tools");
    if (o.editBtns !== 1) bad.push("only tools made on the website can be edited (got " + o.editBtns + " edit buttons)");
    if (!o.servers) bad.push("tool servers aren't shown");
    if (o.catalog !== "npx:2,npx:3,npx:2,uvx:3") bad.push("the tool server catalog is wrong: " + o.catalog);
    if (!o.editorShown) bad.push("New tool doesn't open the editor");
    if (o.kindFields !== "http:hidden,prompt:shown") bad.push("the kind switch shows the wrong fields: " + o.kindFields);
    return bad.length ? bad.join(" | ") + " " + JSON.stringify(o) : true;
  });
  await tryIt("model wallpapers: six of them, the model's name without its tag, set and changed in Settings → Appearance", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const keep = JSON.stringify({ bgStyle: S.bgStyle, wall: S.wall, model: S.model }), out = {};
      try {
        out.names = ["gemma3:12b", "qwen2.5vl:7b", "gpt-oss:20b", "hf.co/x/Qwen2.5-7B-Instruct-GGUF:Q4_K_M", "llama3.2"].map(n => prettyModel(n)).join("|");
        out.asis = prettyModel("gemma3:12b", false);
        S.model = "gemma3:12b"; S.bgStyle = "wall"; S.wall = { id: "ocean" }; applyAppearance();
        const sel = document.querySelector("#model"); if (sel) sel.value = "";
        paintWall();
        const root = document.documentElement, el = document.querySelector("#wallName");
        out.on = root.dataset.bg === "wall" && root.dataset.wall === "ocean" && getComputedStyle(document.querySelector("#wall")).display === "flex";
        out.text = el.textContent;
        out.fits = el.scrollWidth <= innerWidth * .92;
        const cv = document.querySelector("#wallArt");
        for (let i = 0; i < 40 && !(cv.width && wallFont === "ready"); i++) await new Promise(r => setTimeout(r, 100));   // the font loads first
        await new Promise(r => setTimeout(r, 1600));            // and the letters light up
        const px = cv.width ? cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data : [];
        let lit = 0; for (let i = 3; i < px.length; i += 4 * 97) if (px[i] > 40) lit++;
        out.streaks = root.dataset.walllook === "streaks" && getComputedStyle(cv).display === "block" && lit > 200;
        document.querySelector("#inner").innerHTML = ""; renderEmpty();
        out.emptyChat = document.querySelectorAll("#inner .empty > *").length;
        setView("chat"); await new Promise(r => setTimeout(r, 150));     // folding away is for the chat: the home page always shows the sidebar
        const keepSide = [S.sideGone, S.sideRail, S.sideIcons]; S.sideIcons = false; S.sideRail = false; S.sideGone = false; toggleSide();
        out.sideGone = document.body.classList.contains("side-gone") && getComputedStyle(document.querySelector("#sidebar")).display === "none" && getComputedStyle(document.querySelector("#menuBtn")).display !== "none";
        document.querySelector("#menuBtn").click(); out.sideBack = !document.body.classList.contains("side-gone");
        [S.sideGone, S.sideRail, S.sideIcons] = keepSide; applyRail(); renderMessages();
        openSettings("appearance"); await new Promise(r => setTimeout(r, 100));
        out.box = !document.querySelector("#wallBox").hidden; out.swatches = document.querySelectorAll("#wallGrid .wp-sw").length;
        document.querySelector('#wallGrid .wp-sw[data-wall="dusk"]').click();
        out.picked = root.dataset.wall === "dusk" && S.wall.id === "dusk";
        const ws = document.querySelector("#wallStyle"); ws.value = "asis"; ws.onchange({ target: ws });
        out.asisShown = el.textContent;
        const wn = document.querySelector("#wallText"); wn.value = "custom"; wn.onchange({ target: wn });
        const wc = document.querySelector("#wallCustom"); wc.value = "Hello"; wc.oninput({ target: wc });
        out.custom = el.textContent;
        document.querySelector("#settings").close();
      } finally { Object.assign(S, JSON.parse(keep)); if (S.wall === undefined) delete S.wall; saveSettings(); applyAppearance(); }
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (o.names !== "Gemma 3|Qwen 2.5 VL|GPT OSS|Qwen 2.5 Instruct|Llama 3.2") bad.push("names: " + o.names);
    if (o.asis !== "gemma3") bad.push("as written: " + o.asis);
    if (!o.on) bad.push("the wallpaper isn't showing");
    if (o.text !== "Gemma 3") bad.push("the wallpaper says " + o.text);
    if (!o.fits) bad.push("the name is wider than the screen");
    if (!o.streaks) bad.push("the streak letters weren't drawn");
    if (o.emptyChat !== 0) bad.push("a new chat isn't empty (" + o.emptyChat + " things on it)");
    if (!o.sideGone || !o.sideBack) bad.push("the sidebar doesn't fold away completely and come back");
    if (!o.box || o.swatches !== 6) bad.push("Settings doesn't show the six wallpapers");
    if (!o.picked) bad.push("picking a wallpaper didn't change it");
    if (o.asisShown !== "gemma3") bad.push("the name style didn't change it: " + o.asisShown);
    if (o.custom !== "Hello") bad.push("own text didn't show: " + o.custom);
    return bad.length ? bad.join(" | ") + " " + JSON.stringify(o) : true;
  });
  await tryIt("attached files: a PDF is read, a scan and a Word file open the converter, the converted text goes with the message", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const NL = String.fromCharCode(10), out = {}, enc = new TextEncoder(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const pdf = (body) => { const s = "BT /F1 10 Tf 20 60 Td (" + body + ") Tj ET"; return enc.encode(["%PDF-1.4", "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj", "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
        "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj",
        "4 0 obj << /Length " + (body ? s.length : 0) + " >> stream", body ? s : "", "endstream endobj", "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj", "trailer << /Root 1 0 R >>", "%%EOF"].join(NL)); };
      const zip = async (files) => {
        const parts = [], cen = []; let off = 0;
        for (const [name, text] of files) {
          const n = enc.encode(name), d = enc.encode(text), lh = new Uint8Array(30 + n.length), lv = new DataView(lh.buffer);
          lv.setUint32(0, 0x04034b50, true); lv.setUint32(18, d.length, true); lv.setUint32(22, d.length, true); lv.setUint16(26, n.length, true); lh.set(n, 30);
          const ch = new Uint8Array(46 + n.length), cv = new DataView(ch.buffer);
          cv.setUint32(0, 0x02014b50, true); cv.setUint32(20, d.length, true); cv.setUint32(24, d.length, true); cv.setUint16(28, n.length, true); cv.setUint32(42, off, true); ch.set(n, 46);
          parts.push(lh, d); cen.push(ch); off += lh.length + d.length;
        }
        const size = cen.reduce((a, c) => a + c.length, 0), e = new Uint8Array(22), ev = new DataView(e.buffer);
        ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, size, true); ev.setUint32(16, off, true);
        return new Uint8Array(await new Blob([...parts, ...cen, e]).arrayBuffer());
      };
      try {
        const p1 = pdf("Hello PDF world, this page has plenty of real text"), c1 = await prepareFile({ name: "a.pdf", size: p1.length, bytes: p1 });
        out.pdf = c1.status + "|" + (c1.text || "").includes("Hello PDF world, this page has plenty of real text") + "|" + c1.pages;
        const p2 = pdf(""), c2 = await prepareFile({ name: "scan.pdf", size: p2.length, bytes: p2 });
        out.scan = c2.status;
        out.binary = (await prepareFile({ name: "x.bin", size: 3000, bytes: new Uint8Array(3000) })).status;
        out.text = (await prepareFile({ name: "notes.txt", size: 5, bytes: enc.encode("hello") })).status;
        out.old = (await prepareFile({ name: "old.doc", size: 5, bytes: new Uint8Array(5) })).status;
        // a Word file: the pop-up converts it
        const docx = await zip([["word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>First line</w:t></w:r></w:p><w:p><w:r><w:t>Second line</w:t></w:r></w:p></w:body></w:document>']]);
        await setChallengeFile(new File([docx], "notes.docx"));
        const dlg = document.querySelector("#convDlg");
        out.popup = dlg.open && /Word document/.test(document.querySelector("#convMsg").textContent) && !document.querySelector("#convGo").hidden;
        out.chip = /can't read it/.test(document.querySelector(".att.file small")?.textContent || "");
        document.querySelector("#convGo").click(); await wait(300);
        out.preview = document.querySelector("#convOut").textContent;
        document.querySelector("#convUse").click();
        out.used = !dlg.open && challengeFile && challengeFile.converted && challengeFile.text === "First line" + NL + "Second line";
        out.forModel = fileAsText(challengeFile).includes("converted to text") && fileAsText(challengeFile).includes("Second line");
        // a pptx and an xlsx convert too
        const pptx = await zip([["ppt/slides/slide2.xml", '<p:sld xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>Two</a:t></a:r></a:p></p:sld>'], ["ppt/slides/slide1.xml", '<p:sld xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>One</a:t></a:r></a:p></p:sld>']]);
        out.pptx = (await convertInBrowser({ name: "d.pptx", bytes: pptx })).replace(/[^A-Za-z0-9]+/g, " ").trim();
        const xlsx = await zip([["xl/sharedStrings.xml", '<sst><si><t>Name</t></si><si><t>Ann</t></si></sst>'], ["xl/worksheets/sheet1.xml", '<worksheet><sheetData><row><c t="s"><v>0</v></c><c><v>42</v></c></row><row><c t="s"><v>1</v></c></row></sheetData></worksheet>']]);
        out.xlsx = (await convertInBrowser({ name: "t.xlsx", bytes: xlsx })).replace(/[^A-Za-z0-9]+/g, " ").trim();
        // a file nothing can read: the pop-up says so and can remove it
        await setChallengeFile(new File([new Uint8Array(3000)], "data.bin"));
        out.binPopup = dlg.open && document.querySelector("#convGo").hidden && /investigate/.test(document.querySelector("#convMsg").textContent);
        document.querySelector("#convDrop").click();
        out.removed = !dlg.open && challengeFile === null;
      } finally { const d = document.querySelector("#convDlg"); if (d.open) d.close(); challengeFile = null; renderAttachments(); }
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (o.pdf !== "ok|true|1") bad.push("the PDF wasn't read: " + o.pdf);
    if (o.scan !== "scan") bad.push("a PDF without text isn't seen as a scan: " + o.scan);
    if (o.binary !== "binary" || o.text !== "ok" || o.old !== "old") bad.push("kinds: " + [o.binary, o.text, o.old].join(","));
    if (!o.popup) bad.push("the pop-up didn't open for a Word file");
    if (!o.chip) bad.push("the attachment doesn't say the AI can't read it");
    if (!/First line/.test(o.preview || "")) bad.push("the converter's preview is wrong: " + o.preview);
    if (!o.used) bad.push("the converted text wasn't attached");
    if (!o.forModel) bad.push("the model doesn't get the converted text");
    if (o.pptx !== "Slide 1 One Slide 2 Two") bad.push("pptx: " + o.pptx);
    if (o.xlsx !== "Sheet 1 Name 42 Ann") bad.push("xlsx: " + o.xlsx);
    if (!o.binPopup || !o.removed) bad.push("an unreadable file: pop-up " + o.binPopup + ", removed " + o.removed);
    return bad.length ? bad.join(" | ") + " " + JSON.stringify(o) : true;
  });
  await tryIt("voice conversation: names its sources, has things to say while it works, reads the answer as it is written, and the circle draws",async () => {
    const o = JSON.parse(await w.eval(`(() => {
      const V = voiceTest, out = {};
      const blocks = [{ type: "search", query: "x", active: false, results: [{ url: "https://www.wikipedia.org/wiki/A" }, { url: "https://www.bbc.com/n" }, { url: "https://example.org/z" }] }, { type: "fetch", url: "https://docs.python.org/3/", active: false }];
      out.sources = V.sourcesOf(blocks).join(",");
      out.according = V.PH.en.according(["wikipedia.org", "bbc.com"], "en");
      out.foundDe = V.PH.de.found(["wikipedia.org"], "de");
      const text = "First sentence is here and it is quite long for a test. Second one follows right after it, ok. Third is incompl";
      const a = V.nextPiece(text, 0, false), b = V.nextPiece(text, a.cut, false), c2 = V.nextPiece(text, a.cut, true);
      out.piece = a.piece; out.second = b.piece; out.final = c2.piece;
      out.short = V.nextPiece("Hi there. ", 0, false).piece + "|" + V.nextPiece("Hi there. ", 0, true).piece;
      out.fillers = ["en", "de", "fr", "es", "it"].every(l => V.PH[l].first.length && V.PH[l].long.length === 2 && V.PH[l].search.length && V.PH[l].tool && V.PH[l].found([], l) && V.PH[l].according(["a.com"], l));
      // the circle: draws something in every state without an error
      const host = document.createElement("div"); document.body.appendChild(host);
      let lvl = 0, orb = V.makeOrb(host, () => lvl), drew = [];
      for (const st of ["loading", "listening", "thinking", "looking", "speaking"]) { orb.setState(st); lvl = st === "listening" || st === "speaking" ? 0.7 : 0; for (let i = 0; i < 6; i++) orb.draw(0.05); const cv = host.querySelector("canvas"), px = cv.getContext("2d").getImageData(cv.width / 2, cv.height / 2, 1, 1).data; drew.push(px[3] > 0); }
      out.drew = drew.join(); orb.destroy(); out.gone = !host.querySelector("canvas"); host.remove();
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (o.sources !== "wikipedia.org,docs.python.org" && o.sources !== "docs.python.org,wikipedia.org") bad.push("sources " + o.sources);
    if (o.according !== "According to wikipedia dot org and bbc dot com, ") bad.push("according: " + o.according);
    if (!/^Okay, ich habe etwas auf wikipedia Punkt org gefunden/.test(o.foundDe)) bad.push("german found: " + o.foundDe);
    if (!/^First sentence is here and it is quite long for a test\. Second one follows right after it, ok\.$/.test(o.piece)) bad.push("first piece: " + o.piece);
    if (o.second) bad.push("an unfinished third sentence was read: " + o.second);
    if (o.final !== "Third is incompl") bad.push("the final piece should be the rest: " + o.final);
    if (o.short !== "|Hi there.") bad.push("short pieces: " + o.short);
    if (!o.fillers) bad.push("a language is missing its fillers");
    if (o.drew !== "true,true,true,true,true" || !o.gone) bad.push("the circle: " + o.drew + " gone " + o.gone);
    return bad.length ? bad.join(" | ") + " " + JSON.stringify(o) : true;
  });
  await tryIt("voice conversation: fillers while it thinks and searches, then the answer read as it is written, starting with its sources", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const V = voiceTest, said = [], origPc = window.pcCall, wait = (ms) => new Promise(r => setTimeout(r, ms));
      const wav = "UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";    // a silent, empty sound
      window.pcCall = async (path, body) => { if (path === "/agent/voice/tts") { said.push(body.text); return { wav }; } return origPc(path, body); };
      V.setTalking(true);
      const reply = { role: "assistant", content: "", blocks: [{ type: "thinking", text: "hm", done: false }], phase: "thinking" };
      window.liveReply = reply;
      const talk = V.startTalk("en");
      await wait(2500);                                   // thinking for a while: it says something
      const search = { type: "search", query: "x", active: true, results: [] }; reply.blocks.push(search);
      await wait(1200);                                   // it goes to look something up
      search.active = false; search.results = [{ url: "https://www.wikipedia.org/wiki/A" }];
      await wait(1200);                                   // it found something
      reply.content = "The tower is 330 metres tall, which makes it one of the tallest in the city. It was finished in 1889. Visitors can";
      await wait(1500);                                   // the answer is being written
      reply.content += " go up by lift.";
      const final = { role: "assistant", content: reply.content, blocks: reply.blocks };
      await talk.finish(final);
      window.pcCall = origPc; window.liveReply = null; V.setTalking(false);
      return JSON.stringify({ said });
    })()`));
    const s = o.said, bad = [];
    if (s.length < 4) bad.push("it said too little: " + JSON.stringify(s));
    if (!/think|second|work/i.test(s[0] || "")) bad.push("the first thing should be a remark about thinking: " + s[0]);
    if (!s.some(x => /look that up|check the web/i.test(x))) bad.push("nothing said when it went to search");
    if (!s.some(x => /found something on wikipedia dot org/i.test(x))) bad.push("nothing said about the site it found");
    const ans = s.findIndex(x => /^According to wikipedia dot org, The tower is 330 metres/.test(x));
    if (ans < 0) bad.push("the answer didn't start with its source: " + JSON.stringify(s));
    const all = s.join(" ");
    if ((all.match(/According to/g) || []).length !== 1) bad.push("the source should be named once");
    if (!/go up by lift\./.test(all)) bad.push("the end of the answer wasn't read");
    if ((all.match(/It was finished in 1889/g) || []).length !== 1) bad.push("a sentence was read twice or not at all");
    return bad.length ? bad.join(" | ") + " " + JSON.stringify(o) : true;
  });
  await tryIt("browser interaction tools: upload/insert files, download files, select dropdowns, press keys, and format page state", async () => {
    const o = JSON.parse(await w.eval(`(async () => {
      const origPc = window.pcCall, origSide = window.sideOpen, calls = [], out = {};
      window.sideOpen = () => {};
      const samplePage = {
        url: "https://example.org/form", title: "Upload & Download", text: "Form page", scrolled: 0, pageHeight: 900, windowHeight: 800,
        tabs: [{ id: "t1", title: "Upload & Download", url: "https://example.org/form", active: true }, { id: "t2", title: "Other", url: "https://example.org/other", active: false }],
        downloads: [{ name: "guide.pdf", state: "completed", spec: "all:Browser downloads/guide.pdf", size: 20480 }],
        elements: [
          { n: 1, kind: "input:file", label: "Upload document", accept: ".pdf,.txt", value: "notes.txt" },
          { n: 2, kind: "select", label: "Format", value: "PDF", options: ["PDF", "CSV", "JSON"] },
          { n: 3, kind: "input:checkbox", label: "Agree to terms", checked: true },
          { n: 4, kind: "link", label: "Download report", download: true, href: "https://example.org/report.pdf" },
        ],
      };
      window.pcCall = async (p, body) => {
        calls.push([p, body]);
        if (p === "/browser/read" || p === "/browser/open") return samplePage;
        if (p === "/browser/upload") return { ok: true, file: body.name || "notes.txt", spec: "agent:notes.txt", size: 128, on: "Upload document", page: samplePage };
        if (p === "/browser/download") return { ok: true, name: "report.pdf", spec: body.path || "all:Browser downloads/report.pdf", size: 4096, mime: "application/pdf", page: samplePage };
        if (p === "/browser/act") return { ok: true, ...(body.action === "type" ? { selected: body.text } : {}), page: samplePage };
        throw new Error("unexpected " + p);
      };
      try {
        const kit = agentChatTools("upload my file to the website and download the pdf");
        out.groups = kit.groups.sort().join(",");
        out.hasTools = ["browser_open", "browser_read", "browser_click", "browser_type", "browser_upload", "browser_download", "browser_key", "browser_scroll", "list_files"].every((n) => kit.names.has(n));
        out.sys = /browser_upload/.test(kit.system) && /browser_download/.test(kit.system) && /\[\[file:PATH\]\]/.test(kit.system);
        const block = { type: "agent", inline: true, active: true, goal: "test", steps: [], plan: [], pending: null };
        const ctrl = new AbortController();
        out.read = await agentChatRun("browser_read", {}, ctrl.signal, block, () => {});
        window.lastChatFile = { name: "attached.txt", size: 12, b64: "aGVsbG8gd29ybGQ=" };
        out.up = await agentChatRun("browser_upload", { path: "attached.txt", n: 1 }, ctrl.signal, block, () => {});
        out.dl = await agentChatRun("browser_download", { n: 4, path: "agent:report.pdf" }, ctrl.signal, block, () => {});
        out.sel = await agentChatRun("browser_type", { n: 2, text: "CSV" }, ctrl.signal, block, () => {});
        out.key = await agentChatRun("browser_key", { key: "Escape" }, ctrl.signal, block, () => {});
        out.calls = calls;
        out.steps = block.steps.map((s) => s.act && s.act.t).filter(Boolean).join(",");
      } finally {
        window.pcCall = origPc; window.sideOpen = origSide; delete window.lastChatFile;
      }
      return JSON.stringify(out);
    })()`));
    const bad = [];
    if (o.groups !== "browser,files") bad.push("groups: " + o.groups);
    if (!o.hasTools) bad.push("missing browser/file tools");
    if (!o.sys) bad.push("system prompt missing browser upload/download instructions");
    if (!/accepts: \.pdf,\.txt/.test(o.read) || !/options: "PDF", "CSV", "JSON"/.test(o.read) || !/\[checked\]/.test(o.read) || !/Saved to all:Browser downloads\/guide\.pdf/.test(o.read) || !/Open tabs:/.test(o.read)) bad.push("pageForModel: " + o.read.slice(0, 250));
    if (!/Uploaded "attached\.txt"/.test(o.up) || o.calls[1][1].b64 !== "aGVsbG8gd29ybGQ=") bad.push("upload: " + o.up);
    if (!/Downloaded "report\.pdf"/.test(o.dl) || !/\[\[file:agent:report\.pdf\]\]/.test(o.dl)) bad.push("download: " + o.dl);
    if (!/Selected "CSV"/.test(o.sel)) bad.push("select: " + o.sel);
    if (!/Pressed Escape/.test(o.key)) bad.push("key: " + o.key);
    if (o.steps !== "read,upload,download,select,key") bad.push("step tiles: " + o.steps);
    return bad.length ? bad.join(" | ") : true;
  });
  await tryIt("sounds and feedback: message colours, the switch, the press mark", async () => {
    const f = w.feel, bad = [], box = d.querySelector("#feelSounds"), was = box.checked;
    if (!f) return "feel.js is missing";
    for (const [t, k] of [["Copied", "ok"], ["Couldn't reach the PC", "bad"], ["Nothing to send", "bad"], ["Disconnected", "info"]]) if (f.kindOf(t) !== k) bad.push(t + " is " + f.kindOf(t));
    ev('toast("Couldn\'t reach the PC")'); if (d.querySelector(".toast")?.dataset.kind !== "bad") bad.push("the message isn't red");
    box.checked = false; box.dispatchEvent(new w.Event("change")); if (JSON.parse(w.localStorage.getItem("burrow.feel")).sounds !== false) bad.push("the switch isn't kept");
    box.checked = was; box.dispatchEvent(new w.Event("change"));
    f.busy(true); if (!d.body.classList.contains("ai-busy")) bad.push("no ring while working"); f.stop(); f.busy(false); if (d.body.classList.contains("ai-busy")) bad.push("the ring stays");
    await sleep(600); if (d.querySelector(".feel-press")) bad.push("a press mark stays");
    return bad.length ? bad.join(" | ") : true;
  });
  await sleep(300);
  R.errors = (w.__errs || []).slice(0, 20);
  return R;
};
