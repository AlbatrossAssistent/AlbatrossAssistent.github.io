"use strict";
window.whatsapp = (() => {
  const dlg = $("#whatsappDlg"), review = $("#waReview"), workspace = $("#waWorkspace");
  const device = () => !guestMode && acctUid ? JSON.stringify([acctUid,remotePC() ? hostBase() : "local"]) : "";
  const choices = new Map();
  function preference(key) {
    if (choices.has(key)) return choices.get(key);
    try { return localStorage.getItem("wa-source:"+key); } catch { return ""; }
  }
  function remember(key,value) {
    choices.set(key,value);
    try { localStorage.setItem("wa-source:"+key,value); } catch {}
  }
  const source = () => preference(device()) === "web" ? "web" : "windows";
  const ctx = () => device() ? JSON.stringify([device(),source()]) : "";
  async function initialSource() {
    const key=device();
    if (!key || preference(key)) return;
    // Keep an existing Chrome pairing when upgrading.
    let chosen="windows";
    try { if ((await pcCall("/pc/whatsapp",{action:"status"})).linked) chosen="web"; } catch {}
    if (key===device() && !preference(key)) remember(key,chosen);
  }
  function sourceLayout() {
    const windows=source()==="windows";
    $("#waSource").value=source(); $("#waWinHelp").hidden=!windows;
    $("#waWebHelp").hidden=windows; $("#waSettings").hidden=windows;
  }
  let owner = "", generation = 0, timer = 0, active = null, chats = [], linked = false, agent = null, pending = null, assistant = false;
  let before = "", older = false, media = false, picking = false;
  // Pictures and stickers stay in this page's memory only, and go when WhatsApp is closed here or the chat changes.
  const shots = new Map(), asked = new Set();
  async function call(action, data = {}, expected = ctx()) {
    if (!expected || expected !== ctx()) throw Error("Sign in and connect to your PC first.");
    const r = await pcCall(source()==="windows"?"/pc/whatsapp/windows":"/pc/whatsapp",{action,...data});
    if (expected !== ctx()) throw Error("The account or PC changed.");
    return r;
  }
  const recipient = c => c.address ? c.name + " · " + c.address : c.name;
  const status = text => { $("#waStatus").textContent = text; };
  function drawChats() {
    const filter = $("#waFilter").value.trim().toLocaleLowerCase();
    const list = $("#waChats");
    list.replaceChildren();
    for (const chat of chats.filter(c => c.name.toLocaleLowerCase().includes(filter))) {
      const row = document.createElement("button"); row.type = "button"; row.textContent = chat.name;
      row.setAttribute("aria-current",String(chats.filter(c => c.name === chat.name).length === 1 && chat.name === active?.name));
      row.onclick = () => select(chat); list.append(row);
    }
    if (!list.childElementCount) list.textContent = filter ? "No matching visible chats." : "Open a conversation on the PC.";
  }
  const viewKey = c => c?.view || c?.chat;
  function selected(c) {
    if (viewKey(active) !== viewKey(c)) { before=""; older=false; $("#waLatest").hidden=true; $("#waText").value = ""; shots.clear(); asked.clear(); closeStickers(); $("#waMessages").replaceChildren(); $("#waMessages").removeAttribute("data-content"); }
    active = c;
    $("#waName").textContent = c ? recipient(c) : "Choose a chat";
    const unverified = c && source()==="windows" && !c.identifiable;
    $("#waIdentity").hidden=!unverified || c.direct===false;
    $("#waCompose").hidden = !c;
    $("#waHistory").hidden = !c;
    $("#waAsk").disabled = !c;
    drawChats();
  }
  function drawMessages(messages) {
    const log = $("#waMessages");
    const content = JSON.stringify(messages);
    if (log.dataset.content === content) return;
    const bottom = !log.childElementCount || log.scrollHeight-log.scrollTop-log.clientHeight < 48;
    log.dataset.content = content;
    log.replaceChildren();
    for (const m of messages) {
      const bubble = document.createElement("div"); bubble.className = "wa-bubble" + (m.mine ? " mine" : "");
      const label=m.label || (m.mine ? "You" : "");
      if(label) {
        const sender=document.createElement("small"); sender.className="wa-stamp"; sender.textContent=label; bubble.append(sender);
      }
      for (const item of m.media || []) bubble.append(mediaButton(item));
      if (!m.only || !m.media?.length) bubble.append(document.createTextNode(m.text));
      if(m.time) {
        const time=document.createElement("small"); time.className="wa-time"; time.textContent=m.time; bubble.append(time);
      }
      log.append(bubble);
    }
    if (!messages.length) log.textContent = "No messages loaded in this chat.";
    if (bottom) log.scrollTop = log.scrollHeight;
  }
  const tr = text => window.AlbatrossLanguage?.translate(text) || text;   // chat bubbles are left out of the page's own translation
  const kindName = kind => kind === "sticker" ? "Sticker" : "Picture";
  function mediaButton(item) {
    const b = document.createElement("button"); b.type = "button"; b.className = "wa-media " + (item.kind === "sticker" ? "sticker" : "picture"); b.dataset.key = item.key;
    b.onclick = () => shots.has(item.key) ? enlarge(item) : loadPictures([item.key],true);
    paintMedia(b,item.kind);
    return b;
  }
  function paintMedia(b,kind=b.classList.contains("sticker") ? "sticker" : "picture") {
    const src = shots.get(b.dataset.key);
    if (src) {
      const img = document.createElement("img"); img.src = src; img.alt = tr(kindName(kind)); b.replaceChildren(img);
      b.setAttribute("aria-label",tr(kind === "sticker" ? "Enlarge sticker" : "Enlarge picture"));
    } else { b.removeAttribute("aria-label"); b.textContent = tr(kind === "sticker" ? "Show sticker" : "Show picture"); }
  }
  // What is on the PC's screen comes by itself. Anything further up is fetched on a tap, because the PC has to scroll there.
  async function loadPictures(keys,show=false) {
    const c = active, who = owner, log = $("#waMessages");
    if (!c || !media || !keys.length) return;
    const waiting = show && [...log.querySelectorAll(".wa-media")].find(b => b.dataset.key === keys[0]);
    if (waiting) { waiting.disabled = true; waiting.textContent = tr("Loading…"); }
    try {
      const r = await call("pictures",{chat:c.chat,keys,show},who);
      if (viewKey(active) !== viewKey(c)) return;
      const bottom = log.scrollHeight-log.scrollTop-log.clientHeight < 48;
      for (const p of r.pictures || []) if (/^data:image\/(png|jpeg);base64,/.test(p.image)) shots.set(p.key,p.image);
      while (shots.size > 150) shots.delete(shots.keys().next().value);
      for (const b of log.querySelectorAll(".wa-media")) if (shots.has(b.dataset.key) && !b.querySelector("img")) { b.disabled = false; paintMedia(b); }
      if (bottom) for (const img of log.querySelectorAll(".wa-media img")) img.decode?.().catch(() => {}).then(() => { log.scrollTop = log.scrollHeight; });
      if (show) status(shots.has(keys[0]) ? "" : "This picture could not be shown. Open it on the PC.");
    } catch (e) { if (show) status(e.message); }
    finally { if (waiting?.isConnected && !shots.has(keys[0])) { waiting.disabled = false; paintMedia(waiting); } }
  }
  function autoPictures(messages) {
    const keys = messages.flatMap(m => m.media || []).map(m => m.key).filter(k => !shots.has(k) && !asked.has(k)).slice(-24);
    for (const k of keys) asked.add(k);
    loadPictures(keys);
  }
  const photo = $("#waPhoto");
  async function enlarge(item) {
    const c = active, img = $("#waPhotoImg");
    img.src = shots.get(item.key); img.alt = kindName(item.kind); img.classList.toggle("sticker",item.kind === "sticker");
    $("#waPhotoStatus").textContent = item.kind === "sticker" ? "" : "Loading the full picture…";
    photo.showModal();
    if (item.kind === "sticker") return;
    const small = img.src;
    try {
      const r = await call("photo",{chat:c.chat,key:item.key},owner);
      if (photo.open && img.src === small && /^data:image\/jpeg;base64,/.test(r.image)) img.src = r.image;
      $("#waPhotoStatus").textContent = "";
    } catch (e) { $("#waPhotoStatus").textContent = e.message; }
  }
  photo.addEventListener("close",() => { $("#waPhotoImg").removeAttribute("src"); $("#waPhotoStatus").textContent = ""; });
  photo.onclick = e => { if (e.target === photo || e.target === $("#waPhotoImg")) photo.close(); };
  function closeStickers() {
    picking = false; $("#waStickers").hidden = true; $("#waStickers").replaceChildren(); $("#waSticker").setAttribute("aria-expanded","false");
  }
  $("#waSticker").onclick = async () => {
    if (picking) { closeStickers(); return; }
    const c = active, who = owner, box = $("#waStickers"); if (!c) return;
    picking = true; box.hidden = false; box.textContent = "Loading your stickers from the PC…"; $("#waSticker").setAttribute("aria-expanded","true");
    try {
      const r = await call("stickers",{chat:c.chat},who);
      if (!picking || viewKey(active) !== viewKey(c)) return;
      box.replaceChildren(...(r.stickers || []).filter(s => /^data:image\/png;base64,/.test(s.image)).map((s,i) => {
        const b = document.createElement("button"), img = document.createElement("img");
        b.type = "button"; b.setAttribute("aria-label","Sticker " + (i+1)); img.src = s.image; img.alt = ""; b.append(img);
        b.onclick = () => sendMedia({sticker:s.id,preview:s.image});
        return b;
      }));
      if (!box.childElementCount) box.textContent = "WhatsApp did not show any stickers. Try again.";
    } catch (e) { if (picking && viewKey(active) === viewKey(c)) box.textContent = e.message; }
  };
  // Made smaller here and saved as a new JPEG: quicker over the network, and without the place or camera details.
  async function pictureFrom(file) {
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw Error("This picture could not be read."); }
    try {
      for (let side = 2000;; side = Math.round(side*0.75)) {
        const scale = Math.min(1,side/Math.max(bitmap.width,bitmap.height)), canvas = document.createElement("canvas");
        canvas.width = Math.max(1,Math.round(bitmap.width*scale)); canvas.height = Math.max(1,Math.round(bitmap.height*scale));
        const g = canvas.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0,0,canvas.width,canvas.height); g.drawImage(bitmap,0,0,canvas.width,canvas.height);
        const url = canvas.toDataURL("image/jpeg",0.88);
        if (url.length < 2.5e6 || side < 600) return url;
      }
    } finally { bitmap.close(); }
  }
  async function sendMedia(content) {
    const c = active, buttons = [$("#waPicture"),$("#waSticker")]; if (!c) return;
    for (const b of buttons) b.disabled = true;
    try {
      const result = await reviewReply(c,content,owner,undefined,true);
      if (result === "Submitted to WhatsApp.") closeStickers();
      status(result); schedule(1500);
    } catch (e) { status(e.message); }
    finally { for (const b of buttons) b.disabled = false; }
  }
  async function choosePicture(file) {
    if (!file || !active) return;
    try { const image = await pictureFrom(file); await sendMedia({image,preview:image}); } catch (e) { status(e.message); }
  }
  $("#waPicture").onclick = () => $("#waFile").click();
  $("#waFile").onchange = e => { const file = e.target.files[0]; e.target.value = ""; choosePicture(file); };
  $("#waText").onpaste = e => {
    const file = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith("image/"));
    if (file && media) { e.preventDefault(); choosePicture(file); }
  };
  function layout() {
    sourceLayout();
    $("#waPicture").hidden = $("#waSticker").hidden = !media;
    $("#waSetup").hidden = linked;
    $("#waDisconnect").hidden = !linked;
    workspace.hidden = !linked || assistant;
    $("#waAssistant").hidden = !linked || !assistant;
  }
  function schedule(delay=5000) {
    clearTimeout(timer);
    if (dlg.open) timer = setTimeout(() => refresh(),delay);
  }
  function showHistory(h) {
    before=h.before; $("#waEarlier").disabled=!before; drawMessages(h.messages); autoPictures(h.messages);
  }
  async function loadMessages(c,rev,who) {
    const h=await call("read",{chat:c.chat},who);
    if(rev===generation) showHistory(h);
  }
  async function refresh() {
    const rev = ++generation, who = owner;
    clearTimeout(timer);
    if (!dlg.open) return;
    if (ctx() !== who) { reset(); return; }
    try {
      if (document.hidden) return;
      const windows=source()==="windows";
      const threadVisible=workspace.classList.contains("wa-open") || !window.matchMedia("(max-width:640px)").matches;
      const s = await call("status",windows && !assistant ? {inbox:true,withHistory:threadVisible,skipView:older?viewKey(active):""} : {},who);
      if (rev !== generation) return;
      linked = s.linked; media = !!s.media; layout();
      if (!linked) { chats = []; selected(null); disposeAgent(); assistant = false; layout(); return; }
      if (assistant) return;
      const r = Array.isArray(s.chats) ? s : await call("list",{},who);
      if (rev !== generation) return;
      chats = r.chats; selected(r.current);
      if (active && !older && threadVisible) {
        if(r.history) showHistory(r.history); else await loadMessages(active,rev,who);
      }
      if (rev===generation) status("");
    } catch (e) { if (rev === generation) status(e.message); }
    finally { if (rev === generation) schedule(); }
  }
  async function select(chat) {
    const rev = ++generation;
    clearTimeout(timer);
    let delay=5000;
    status("Opening "+chat.name+"…");
    try {
      const r = await call("open",{key:chat.key,withHistory:source()==="windows"},owner);
      if (generation !== rev) return;
      const c=r.current || r;
      selected(c); older=false; $("#waLatest").hidden=true; workspace.classList.add("wa-open"); status("");
      if(r.history) {
        showHistory(r.history);
        if(!r.history.messages.length) delay=500;
      } else await loadMessages(c,rev,owner);
    } catch (e) { if (generation===rev) status(e.message); }
    finally { if (generation===rev) schedule(delay); }
  }
  function disposeAgent() { agent?.stop(); agent = null; $("#waAgent").replaceChildren(); }
  function reset() {
    ++generation; clearTimeout(timer); disposeAgent();
    if (pending) pending.dismiss();
    if (photo.open) photo.close();
    if (dlg.open) dlg.close();
    linked = assistant = media = false; chats=[]; owner=""; selected(null); layout(); status("");
    $("#waCode").value = $("#waFilter").value = $("#waText").value = "";
    workspace.classList.remove("wa-open");
  }
  async function target(name, who) {
    const r = await call("list",{},who), requested = String(name || "").trim();
    if (!requested) {
      if (!r.current) throw Error("Select the WhatsApp conversation first.");
      return r.current;
    }
    const matches = r.chats.filter(c => c.name.toLocaleLowerCase() === requested.toLocaleLowerCase());
    if (matches.length > 1) throw Error("Several chats match. Open the intended conversation on the PC and ask about the current chat.");
    if (r.current?.name === requested && (r.current.identifiable || source() === "web")) return r.current;
    if (matches.length !== 1) throw Error("Open that conversation on the PC or select it in Moonbase → WhatsApp.");
    return call("open",{key:matches[0].key},who);
  }
  async function checkRecipient(c,who) {
    if(source()!=="windows" || c.identifiable) return c;
    const checked=await call("verify",{chat:c.chat},who);
    if(c.view && c.view!==checked.view) throw Error("The conversation changed. Select it again.");
    return checked;
  }
  // Approval belongs to this user, PC, chat and immutable extension-side draft. Editing makes a new ticket.
  // The content is a text, or {image|sticker, preview} for one picture or sticker.
  async function reviewReply(c,content,who,signal,manual=false) {
    if (pending) throw Error("Finish the open WhatsApp review first.");
    if (signal?.aborted) throw Error("Cancelled.");
    const p = { draft:null, busy:true, editing:false, dismissed:false };
    pending = p;
    let resolve;
    const result = new Promise(done => { resolve = done; });
    const cancelTicket = draft => { if (draft && ctx() === who) call("cancel",{ticket:draft.ticket},who).catch(() => {}); };
    function finish(message) {
      if (p.dismissed) return;
      p.dismissed = true; pending = null;
      signal?.removeEventListener("abort",p.dismiss);
      if (review.open) review.close();
      $("#waShown").removeAttribute("src"); $("#waShown").hidden = true;
      $("#waExact").textContent = $("#waRecipient").textContent = $("#waContext").textContent = $("#waEditText").value = "";
      resolve(message);
    }
    p.dismiss = () => {
      if (p.sending) { finish("Submission already started. Check WhatsApp on the PC for the result."); return; }
      cancelTicket(p.draft); finish("Cancelled.");
    };
    signal?.addEventListener("abort",p.dismiss,{once:true});
    function paint() {
      $("#waConfirm").disabled = p.busy;
      $("#waEdit").hidden = p.editing || typeof content !== "string";
      $("#waEdit").disabled = p.busy;
      $("#waEditText").hidden = !p.editing;
      $("#waExact").hidden = p.editing || typeof content !== "string";
      $("#waConfirm").textContent = p.editing ? "Review changes" : "Send once";
    }
    async function prepare(value) {
      p.busy = true; paint();
      try {
        c=await checkRecipient(c,who);
        if(p.dismissed || signal?.aborted) return;
        const draft = await call("prepare",{chat:c.chat,...(typeof value === "string" ? {text:value} : {image:value.image,sticker:value.sticker}),reviewContext:manual},who);
        if (p.dismissed || signal?.aborted) { cancelTicket(draft); return; }
        p.draft = draft; p.editing = false;
        $("#waRecipient").textContent = "To " + recipient(draft);
        $("#waContext").hidden=!draft.context;
        $("#waContext").textContent=draft.context ? "From this conversation\n“"+draft.context+"”" : "";
        $("#waExact").textContent = draft.text;
        if (typeof value !== "string") { $("#waShown").src = value.preview; $("#waShown").alt = value.sticker ? "Sticker" : "Picture"; $("#waShown").classList.toggle("sticker",!!value.sticker); $("#waShown").hidden = false; }
        $("#waReviewStatus").textContent = "";
        if (!review.open) review.showModal();
        $("#waCancel").focus();
      } finally { p.busy = false; if (!p.dismissed) paint(); }
    }
    $("#waCancel").onclick = p.dismiss;
    review.oncancel = e => { e.preventDefault(); if (!p.sending) p.dismiss(); };
    $("#waEdit").onclick = () => {
      if (p.busy || !p.draft) return;
      $("#waEditText").value = p.draft.text; cancelTicket(p.draft); p.draft = null; p.editing = true; paint(); $("#waEditText").focus();
    };
    $("#waConfirm").onclick = async e => {
      if (!e.isTrusted || p.busy || p.dismissed) return;
      try {
        if (p.editing) { await prepare($("#waEditText").value); return; }
        if (!p.draft) return;
        p.busy = p.sending = true; paint(); $("#waCancel").disabled = true;
        await call("confirm",{ticket:p.draft.ticket},who);
        finish("Submitted to WhatsApp.");
      } catch (err) {
        if (p.sending) finish(err.message + " Check the chat on the PC before trying again.");
        else $("#waReviewStatus").textContent = err.message;
      } finally { $("#waCancel").disabled = false; }
    };
    try { await prepare(content); } catch (e) { p.dismiss(); throw e; }
    return result;
  }
  $("#waVerify").onclick = async () => {
    if (!active) return;
    const rev=++generation; clearTimeout(timer);
    try {
      const c=await call("verify",{chat:active.chat},owner);
      if (rev!==generation) return;
      selected(c); status(c.identifiable ? "" : "WhatsApp did not show a contact number. Review your reply using a message from this conversation.");
    } catch (e) { if (rev===generation) status(e.message); }
    finally { if (rev===generation) schedule(); }
  };
  $("#waEarlier").onclick = async () => {
    if (!active || !before) return;
    clearTimeout(timer);
    const rev = ++generation;
    try {
      const h = await call("earlier",{chat:active.chat,before},owner);
      if (rev !== generation) return;
      older = true; before = h.before; $("#waLatest").hidden = false; drawMessages(h.messages); $("#waMessages").scrollTop = 0; autoPictures(h.messages); status("");
    } catch (e) { if (rev === generation) status(e.message); }
    finally { if (rev === generation) schedule(); }
  };
  $("#waLatest").onclick = () => { older = false; $("#waLatest").hidden = true; refresh(); };
  $("#waCompose").onsubmit = async e => {
    e.preventDefault(); const text = $("#waText").value.trim(), c = active;
    if (!text || !c) return;
    const button=$("#waCompose button");
    button.disabled=true; button.textContent="Opening review…";
    try {
      const result = await reviewReply(c,text,owner,undefined,true);
      if (result === "Submitted to WhatsApp." && viewKey(active) === viewKey(c) && $("#waText").value.trim() === text) $("#waText").value = "";
      status(result); schedule();
    } catch (err) { status(err.message); }
    finally { button.disabled=false; button.textContent="Review reply"; }
  };
  $("#waPair").onsubmit = async e => {
    e.preventDefault();
    remember(device(),source());
    try { await call("link",{code:$("#waCode").value.replace(/[\s-]/g,"").toUpperCase()},owner); $("#waCode").value=""; await refresh(); }
    catch (err) { status(err.message); }
  };
  $("#waDisconnect").onclick = async () => {
    try { await call("disconnect",{},owner); reset(); } catch (e) { status(e.message); }
  };
  $("#waSource").onchange = e => {
    const next=e.target.value;
    if (pending) { e.target.value=source(); return; }
    ++generation; clearTimeout(timer); disposeAgent(); assistant=linked=false;
    remember(device(), next); owner=ctx(); chats=[]; selected(null); before=""; older=false;
    $("#waCode").value=$("#waFilter").value=""; status(""); workspace.classList.remove("wa-open"); layout(); refresh();
  };
  $("#waSettings").onclick = () => { dlg.close(); openSettings("tools"); $("#agVia")?.scrollIntoView({block:"center"}); };
  $("#waFilter").oninput = drawChats;
  $("#waBack").onclick = () => workspace.classList.remove("wa-open");
  for (const b of workspace.querySelectorAll("[data-wa-scroll]")) b.onclick = async () => {
    try { await call("scroll",{direction:b.dataset.waScroll},owner); await refresh(); } catch (e) { status(e.message); }
  };
  $("#waAsk").onclick = () => {
    assistant = true; layout();
    if (!agent) agent = window.agentPanel($("#waAgent"),{only:"whatsapp",title:"Ask about WhatsApp",sub:"You approve each chat read and each reply.",
      placeholder:"What time did we agree on?",ideas:["Summarize the current chat","Draft a reply to the current chat"]});
    agent.focus();
  };
  $("#waReturn").onclick = () => { disposeAgent(); assistant = false; layout(); refresh(); };
  dlg.addEventListener("close",() => { if (!dlg.open) reset(); });
  return { reset,open() {
    if (guestMode) return;
    const key=device(); owner = ctx(); if (!dlg.open) dlg.showModal(); layout();
    initialSource().then(()=>{ if (dlg.open && device()===key) { owner=ctx(); layout(); refresh(); } });
  }, async tool(name,args,approve,signal) {
    const key=device(); await initialSource();
    if (!key || key!==device() || signal?.aborted) throw Error("The WhatsApp request was cancelled.");
    const who = ctx();
    let c = await target(args.recipient,who);
    if (signal?.aborted) return "Cancelled.";
    if (name === "whatsapp_read") {
      c=await checkRecipient(c,who);
      if (!c.identifiable) throw Error("WhatsApp could not verify the conversation ID for this read.");
      if (!await approve("Allow reading this WhatsApp chat?", "Share the loaded messages from " + recipient(c) + " with the AI for this request.") || signal?.aborted) return "Reading was declined.";
      const r = await call("read",{chat:c.chat,verified:true},who);
      return JSON.stringify({recipient:r.name,messages:r.messages.map(({media,only,...m}) => m)});
    }
    return reviewReply(c,args.text,who,signal);
  }};
})();
