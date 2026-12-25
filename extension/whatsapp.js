// The link belongs to one signed-in Moonbase account and one explicitly chosen Chrome tab.
const waOrigin = url => { try { return new URL(url).origin === "https://web.whatsapp.com"; } catch { return false; } };
const waBridge = (() => {
  const field = "whatsappTabLink";
  let queue = Promise.resolve();
  function serial(fn) {
    const next = queue.then(fn);
    queue = next.catch(() => {});
    return next;
  }
  const get = async () => (await chrome.storage.session.get(field))[field];
  const save = link => chrome.storage.session.set({ [field]:link });
  const forget = () => chrome.storage.session.remove(field);
  async function local(action, tabId) {
    return serial(async () => {
      const link = await get();
      if (action === "state") return { linked:!!link?.owner, pending:link?.until > Date.now() ? link.code : "", tab:link?.tab };
      if (action === "disconnect") { await forget(); return {}; }
      if (action !== "offer" || !ready || !st.key) throw Error("Pair this extension in Moonbase Settings → Tools → My Chrome first.");
      if (link?.owner) throw Error("Disconnect the current link first.");
      const tab = await chrome.tabs.get(tabId);
      if (!tab.active || !waOrigin(tab.url) || tab.pendingUrl && !waOrigin(tab.pendingUrl)) throw Error("Open WhatsApp Web in the active tab first.");
      const code = crypto.randomUUID().replace(/-/g,"").slice(0,12).toUpperCase();
      await save({tab:tabId,code,until:Date.now()+300000});
      return {code};
    });
  }
  async function remote(user, q) {
    return serial(async () => {
      if (!ready || !user) throw Error("Reconnect the paired Chrome extension.");
      const link = await get();
      if (q.action === "status") return !!link && link.owner === user ? { linked:true, media:true } : { linked:false };
      if (q.action === "link") {
        if (!link || link.owner || link.until < Date.now() || link.code !== q.code) throw Error("That link code is invalid or expired.");
        const tab = await chrome.tabs.get(link.tab);
        if (!waOrigin(tab.url) || tab.pendingUrl && !waOrigin(tab.pendingUrl)) throw Error("Open WhatsApp Web on the PC again.");
        await save({ tab:link.tab, owner:user });
        return {linked:true};
      }
      if (!link || link.owner !== user) throw Error("Link your own WhatsApp tab first.");
      if (q.action === "disconnect") { await forget(); return {}; }
      const tab = await chrome.tabs.get(link.tab);
      if (!waOrigin(tab.url) || tab.pendingUrl && !waOrigin(tab.pendingUrl)) { await forget(); throw Error("The linked tab left WhatsApp Web."); }
      async function page(action,input) {
        const [response] = await chrome.scripting.executeScript({target:{tabId:link.tab},func:async (op,args) => {
          if (location.origin !== "https://web.whatsapp.com") return {error:"The linked tab left WhatsApp Web."};
          try { return {value:await whatsappPage(op,args)}; } catch (e) { return {error:e.message}; }
        },args:[action,input]});
        if (!response?.result || response.result.error) throw Error(response?.result?.error || "Refresh WhatsApp Web on your PC.");
        return response.result.value;
      }
      // A file injection and the operation both run in the extension's isolated world.
      await chrome.scripting.executeScript({target:{tabId:link.tab},files:["whatsapp-page.js"]});
      if (["list","scroll","open","read","earlier","pictures","photo","stickers"].includes(q.action)) return page(q.action,q);
      if (q.action === "prepare") {
        // Exactly one of: text, a picture from the sender's device, or one of the tab's own stickers (by its fingerprint).
        const text = typeof q.text === "string" ? q.text.replace(/\r\n/g,"\n").trim() : "";
        if ([text,q.image,q.sticker].filter(Boolean).length > 1) throw Error("Send text, a picture and a sticker separately.");
        const content = {};
        if (q.image) {
          if (typeof q.image !== "string" || q.image.length > 6e6 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(q.image)) throw Error("This picture could not be read.");
          content.image = q.image;
        } else if (q.sticker) {
          if (!/^[\da-f]{64}$/.test(q.sticker)) throw Error("Open the stickers again and choose one.");
          content.sticker = q.sticker;
        } else {
          if (!text || text.length > 4000) throw Error("Enter a reply of 1–4000 characters.");
          content.text = text;
        }
        const c = await page("prepare",{chat:q.chat});
        const draft = { ticket:crypto.randomUUID(), chat:c.chat, name:c.name, ...content, until:Date.now()+180000 };
        await save({...link,draft});
        return {ticket:draft.ticket,chat:c.chat,name:c.name,address:c.address || "",text};
      }
      if (q.action === "cancel") {
        if (link.draft?.ticket === q.ticket) { delete link.draft; await save(link); }
        return {};
      }
      if (q.action === "confirm") {
        const d = link.draft;
        if (!d || d.ticket !== q.ticket || Date.now() > d.until) throw Error("This approval expired or was already used. Review a new draft.");
        delete link.draft;
        await save(link); // consume before dispatch, including on an uncertain or interrupted response
        return page(d.image ? "sendpicture" : d.sticker ? "sendsticker" : "send",{chat:d.chat,text:d.text,image:d.image,sticker:d.sticker});
      }
      throw Error("Unknown WhatsApp action.");
    });
  }
  function removed(id) { return serial(async () => { if ((await get())?.tab === id) await forget(); }); }
  chrome.tabs.onRemoved.addListener(id => removed(id));
  chrome.tabs.onUpdated.addListener((id, change) => { if (change.url && !waOrigin(change.url)) removed(id); });
  return { local, remote, clear:() => serial(forget) };
})();
