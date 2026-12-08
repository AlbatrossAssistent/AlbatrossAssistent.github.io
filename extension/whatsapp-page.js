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
  function history(before) {
    const all = bubbles();
    const end = before ? all.findIndex(el => messageID(el) === before) : all.length;
    if (end < 0) throw Error("The earlier messages moved in WhatsApp. Choose Latest and try again.");
    const slice = all.slice(Math.max(0,end-80),end);
    return { before:messageID(slice[0]), messages:slice.map(el => {
      const copy = el.querySelector("[data-pre-plain-text]");
      const text = clean((copy || el).querySelector(".selectable-text")) || clean(el.querySelector("[data-testid='media-caption-text']"));
      const label = copy?.getAttribute("data-pre-plain-text") || "";
      return { mine:el.classList.contains("message-out"), label:label.slice(0,180), text:text.length > 3000 ? text.slice(0,3000) + "… [message truncated]" : text || "[Media or non-text message]" };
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
  if (!c.identifiable) throw Error("WhatsApp has not exposed a conversation ID here. Send the first message in WhatsApp Web.");
  if (action === "prepare") return c;
  if (action !== "send") throw Error("Unknown WhatsApp action.");
  const footer = main().querySelector("footer");
  const box = footer?.querySelector('[contenteditable="true"][role="textbox"], [contenteditable="true"][data-lexical-editor="true"]');
  if (!box || clean(box)) throw Error("Finish or clear the draft in WhatsApp Web first.");
  if (footer.querySelector('[data-icon*="reply"], [data-icon*="quoted"], [data-testid*="quoted"], [data-icon*="edit"]'))
    throw Error("Close the reply or edit in WhatsApp Web first.");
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
