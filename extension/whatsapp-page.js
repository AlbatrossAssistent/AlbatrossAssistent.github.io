// Runs in Chrome's isolated world in the linked tab. Only the rendered conversation is used.
async function whatsappPage(action, input) {
  if (location.origin !== "https://web.whatsapp.com") throw Error("The linked tab has left WhatsApp Web.");
  const pane = document.querySelector("#pane-side"), main = () => document.querySelector("#main");
  if (!pane) throw Error("Finish signing in to WhatsApp Web on your PC, then refresh.");
  const state = globalThis.albatrossWhatsAppView ||= { rows:new WeakMap(), fingerprint:"", chat:"" };
  const clean = node => (node?.innerText || node?.textContent || "").trim();
  const titleOf = node => node?.getAttribute("title")?.trim() || clean(node);
  function rows() {
    const seen = new Set(), result = [];
    for (const title of pane.querySelectorAll('span[title]')) {
      const row = title.closest('[role="row"], [role="listitem"], [data-testid="cell-frame-container"]');
      if (!row || seen.has(row) || !titleOf(title)) continue;
      seen.add(row);
      const name = titleOf(title).slice(0,200);
      const previous = state.rows.get(row);
      const key = previous?.name === name ? previous.key : crypto.randomUUID();
      state.rows.set(row, { key, name });
      result.push({ key, name, row, title });
    }
    return result;
  }
  function bubbles() {
    return [...(main()?.querySelectorAll(".message-in, .message-out") || [])];
  }
  function current() {
    const header = main()?.querySelector("header");
    const name = titleOf(header?.querySelector('[data-testid="conversation-info-header-chat-title"], span[title], [role="button"] span[dir="auto"]')).slice(0,200);
    const peers = new Set();
    for (const el of bubbles()) {
      const id = (el.closest("[data-id]") || el.querySelector("[data-id]"))?.getAttribute("data-id") || "";
      const peer = /^(?:true|false)_([^_ ]+@[a-z.]+)_/i.exec(id)?.[1];
      if (peer) peers.add(peer);
    }
    const peer = peers.size === 1 ? [...peers][0] : "";
    const fingerprint = JSON.stringify([name,peer]);
    if (fingerprint !== state.fingerprint) { state.fingerprint = fingerprint; state.chat = crypto.randomUUID(); }
    const phone = /^(\d{7,15})@(?:c\.us|s\.whatsapp\.net)$/.exec(peer);
    const address = phone ? "+" + phone[1] : peer ? (peer.endsWith("@g.us") ? "Group" : "Chat") + " ID ending " + peer.split("@")[0].slice(-6) : "";
    return name ? { name, address, chat:state.chat, identifiable:!!peer } : null;
  }
  function check(chat) {
    const c = current();
    if (!chat || c?.chat !== chat) throw Error("The conversation changed on the PC. Select it again.");
    return c;
  }
  const messageID = el => (el?.closest("[data-id]") || el?.querySelector("[data-id]"))?.getAttribute("data-id") || "";
  // Pictures and stickers are buttons with these names, in WhatsApp Web as in the Windows app.
  const labelOf = el => (el.getAttribute("aria-label") || el.title || "").trim();
  const mediaKind = name => /^(Open (picture|photo|image)|(Bild|Foto) öffnen)$/i.test(name) ? "picture" : /^Sticker\b/i.test(name) ? "sticker" : "";
  const isSticker = name => /^(Send\b.*\bsticker|.*\bSticker\b.*\bsenden)$/is.test(name);
  const buttonsIn = el => el ? [...el.querySelectorAll('button,[role="button"]')] : [];
  function mediaOf(el) {
    const id = messageID(el);
    return id ? buttonsIn(el).map(b => ({kind:mediaKind(labelOf(b)),node:b})).filter(m => m.kind).map((m,i) => ({...m,key:id+"#"+i})) : [];
  }
  // The largest picture inside that is really loaded: a tiny data: preview is only WhatsApp's blur.
  function pictureIn(node) {
    const all = [...node.querySelectorAll("img")].filter(i => i.complete && i.naturalWidth && (i.src.startsWith("blob:") || i.src.startsWith("data:") && i.naturalWidth > 120));
    return all.sort((a,b) => b.naturalWidth*b.naturalHeight-a.naturalWidth*a.naturalHeight)[0] || null;
  }
  async function draw(img,max,type) {
    const bitmap = await createImageBitmap(await (await fetch(img.src)).blob());
    const scale = Math.min(1,max/Math.max(bitmap.width,bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1,Math.round(bitmap.width*scale)); canvas.height = Math.max(1,Math.round(bitmap.height*scale));
    canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height); bitmap.close();
    return canvas.toDataURL(type,0.88);
  }
  const press = el => {
    el.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,pointerType:"mouse",button:0,buttons:1}));
    el.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,button:0,buttons:1}));
    el.dispatchEvent(new PointerEvent("pointerup",{bubbles:true,pointerType:"mouse",button:0}));
    el.dispatchEvent(new MouseEvent("mouseup",{bubbles:true,button:0}));
    el.click();
  };
  async function until(test,ms=6000) {
    for (const end=Date.now()+ms;;) { const r = await test(); if (r || Date.now() > end) return r; await pause(120); }
  }
  const stickerButtons = () => buttonsIn(document).filter(b => isSticker(labelOf(b)) && b.getClientRects().length);
  const stickerToggle = () => buttonsIn(main()?.querySelector("footer")).find(b => /^Emojis, GIFs(,| und) Stickers?$/i.test(labelOf(b)));
  async function closeStickers() {
    if (!stickerButtons().length) return;
    const toggle = stickerToggle();
    if (toggle) { press(toggle); await until(() => !stickerButtons().length,2000); }
  }
  // The stickers in the panel with a fingerprint of the file, so the reviewed one is found again exactly.
  async function openStickers() {
    if (!stickerButtons().length) {
      const toggle = stickerToggle();
      if (!toggle) throw Error("Open the normal message composer on the PC.");
      const known = new Set(document.querySelectorAll('button,[role="button"],[role="tab"]'));
      press(toggle);
      let chosen = false;
      await until(() => {
        if (stickerButtons().length) return true;
        const page = !chosen && [...document.querySelectorAll('button,[role="button"],[role="tab"]')].find(b => !known.has(b) && /^Stickers?$/i.test(labelOf(b) || clean(b)));
        if (page) { chosen = true; press(page); }
      });
    }
    await until(() => stickerButtons().some(pictureIn),4000); await pause(400);
    const list = [];
    for (const node of stickerButtons().slice(0,40)) {
      const img = pictureIn(node);
      if (!img) continue;
      const bytes = await (await fetch(img.src)).arrayBuffer();
      const id = [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(b => b.toString(16).padStart(2,"0")).join("");
      if (!list.some(s => s.id === id)) list.push({id,img,node});
    }
    if (!list.length) throw Error("WhatsApp did not show any stickers. Try again.");
    return list;
  }
  function history(before) {
    const all = bubbles();
    const end = before ? all.findIndex(el => messageID(el) === before) : all.length;
    if (end < 0) throw Error("The earlier messages moved in WhatsApp. Choose Latest and try again.");
    const slice = all.slice(Math.max(0,end-80),end);
    return { before:messageID(slice[0]), messages:slice.map(el => {
      const copy = el.querySelector("[data-pre-plain-text]");
      const text = clean((copy || el).querySelector(".selectable-text")) || clean(el.querySelector("[data-testid='media-caption-text']"));
      const label = copy?.getAttribute("data-pre-plain-text") || "";
      const media = mediaOf(el).map(({key,kind}) => ({key,kind}));
      const instead = media.some(m => m.kind === "picture") ? "[Picture]" : media.length ? "[Sticker]" : "[Media or non-text message]";
      return { mine:el.classList.contains("message-out"), label:label.slice(0,180), text:text.length > 3000 ? text.slice(0,3000) + "… [message truncated]" : text || instead, only:!text, media };
    }) };
  }
  const pause = ms => new Promise(resolve => setTimeout(resolve,ms));
  if (action === "list") return { chats:rows().map(({key,name}) => ({key,name})), current:current() };
  if (action === "scroll") {
    const direction = input.direction === "up" ? -1 : 1;
    const scroller = [pane,...pane.querySelectorAll("div")].find(el => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 4);
    if (scroller) { scroller.scrollBy(0,direction * scroller.clientHeight * 0.8); await pause(250); }
    return {};
  }
  if (action === "open") {
    const all = rows(), row = all.find(r => r.key === input.key);
    if (!row) throw Error("The chat list changed. Refresh and select the chat again.");
    if (all.filter(r => r.name === row.name).length !== 1) throw Error("Several visible chats have this name. Open the intended chat on the PC.");
    const before = current();
    if (before?.name === row.name && (row.row.matches('[aria-selected="true"]') || row.row.querySelector('[aria-selected="true"]'))) return before;
    row.title.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,pointerType:"mouse",button:0,buttons:1}));
    row.title.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,button:0,buttons:1}));
    row.title.dispatchEvent(new PointerEvent("pointerup",{bubbles:true,pointerType:"mouse",button:0}));
    row.title.dispatchEvent(new MouseEvent("mouseup",{bubbles:true,button:0}));
    row.title.click();
    for (let n=0; n<25; n++) {
      await pause(90);
      const c = current();
      if (c?.name === row.name && (c.chat !== before?.chat || row.row.matches('[aria-selected="true"]') || row.row.querySelector('[aria-selected="true"]'))) return c;
    }
    throw Error("WhatsApp did not confirm the selected chat. Open it on the PC and refresh.");
  }
  const c = check(input.chat);
  if (action === "read") return { ...c, ...history() };
  if (action === "earlier") {
    const anchor = bubbles().find(el => messageID(el) === input.before);
    if (!anchor) throw Error("The message list changed. Choose Latest and try again.");
    if (!history(input.before).messages.length) {
      anchor.scrollIntoView({block:"start"});
      let parent = anchor.parentElement;
      while (parent && main().contains(parent) && !(parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY))) parent = parent.parentElement;
      if (parent && main().contains(parent)) parent.scrollBy(0,-parent.clientHeight);
      for (let i=0;i<12;i++) { await pause(125); check(input.chat); if (history(input.before).messages.length) break; }
    }
    const earlier = history(input.before);
    if (!earlier.messages.length) throw Error("No earlier messages are loaded in WhatsApp Web.");
    return { ...c, ...earlier };
  }
  if (action === "pictures" || action === "photo") {
    const keys = action === "photo" ? [input.key] : (Array.isArray(input.keys) ? input.keys : []).slice(0,24);
    const show = action === "photo" || input.show === true && keys.length === 1, pictures = [];
    for (const m of bubbles().flatMap(mediaOf).filter(m => keys.includes(m.key))) {
      if (show && !pictureIn(m.node)) { m.node.scrollIntoView({block:"center"}); await until(() => pictureIn(m.node),4000); check(input.chat); }
      const img = pictureIn(m.node);
      if (!img) continue;
      try { pictures.push({key:m.key,image:await draw(img,action === "photo" ? 2560 : m.kind === "sticker" ? 320 : 900,m.kind === "sticker" ? "image/png" : "image/jpeg")}); } catch {}
    }
    check(input.chat);
    if (action === "pictures") return { pictures };
    if (!pictures.length) throw Error("WhatsApp is still loading this picture. Try again.");
    return { image:pictures[0].image };
  }
  if (action === "stickers") {
    try {
      const list = [];
      for (const s of await openStickers()) try { list.push({id:s.id,image:await draw(s.img,160,"image/png")}); } catch {}
      check(input.chat);
      return { stickers:list };
    } finally { await closeStickers(); }
  }
  if (!c.identifiable) throw Error("WhatsApp has not exposed a conversation ID here. Send the first message in WhatsApp Web.");
  if (action === "prepare") return c;
  if (!["send","sendpicture","sendsticker"].includes(action)) throw Error("Unknown WhatsApp action.");
  const footer = main().querySelector("footer");
  const box = footer?.querySelector('[contenteditable="true"][role="textbox"], [contenteditable="true"][data-lexical-editor="true"]');
  if (!box || clean(box)) throw Error("Finish or clear the draft in WhatsApp Web first.");
  if (footer.querySelector('[data-icon*="reply"], [data-icon*="quoted"], [data-testid*="quoted"], [data-icon*="edit"]'))
    throw Error("Close the reply or edit in WhatsApp Web first.");
  if (action === "sendsticker") {
    try {
      const sticker = (await openStickers()).find(s => s.id === input.sticker);
      if (!sticker) throw Error("This sticker could not be found again on the PC. Choose it once more.");
      check(input.chat);
      press(sticker.node);
      await pause(400);
      return { submitted:true };
    } finally { await closeStickers(); }
  }
  if (action === "sendpicture") {
    // Handed over the way a pasted picture is; WhatsApp then shows its own preview with a Send button.
    const bytes = Uint8Array.from(atob(input.image.slice(input.image.indexOf(",")+1)),ch => ch.charCodeAt(0));
    const files = new DataTransfer();
    files.items.add(new File([bytes],"picture.jpg",{type:"image/jpeg"}));
    const known = new Set(buttonsIn(document));
    const sendButton = () => buttonsIn(document).filter(b => !known.has(b) && b.getClientRects().length && !b.disabled && b.getAttribute("aria-disabled") !== "true" &&
      (/^(Send|Senden)$/i.test(labelOf(b)) || b.querySelector('[data-icon="send"], [data-icon="wds-ic-send-filled"]')));
    box.focus();
    box.dispatchEvent(new ClipboardEvent("paste",{clipboardData:files,bubbles:true,cancelable:true}));
    const ready = await until(() => sendButton().length === 1 && sendButton()[0]);
    if (!ready) throw Error("WhatsApp did not take the picture. Nothing was sent.");
    const now = current();
    if (now && now.name !== c.name) throw Error("The conversation changed on the PC. Select it again.");
    press(ready);
    if (!await until(() => !ready.isConnected,8000)) throw Error("The picture is open in WhatsApp on the PC, but sending it was not confirmed. Check it there.");
    return { submitted:true };
  }
  box.focus();
  if (!document.execCommand("insertText",false,input.text)) throw Error("WhatsApp could not fill in the draft.");
  for (let n=0; n<15; n++) {
    await pause(80);
    check(input.chat);
    if (!box.isConnected || box.innerText.replace(/\r\n/g,"\n") !== input.text) throw Error("The WhatsApp draft changed. Review it on the PC.");
    const icon = footer.querySelector('[data-icon="send"], [data-icon="wds-ic-send-filled"], [data-testid="send"]');
    const send = icon?.closest('button,[role="button"]');
    if (!send || send.disabled || send.getAttribute("aria-disabled") === "true") continue;
    send.click();
    return { submitted:true };
  }
  throw Error("The draft is in WhatsApp Web. Its send button was unavailable.");
}
