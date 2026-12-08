(() => {
  const button = document.querySelector("#waOffer"), status = document.querySelector("#waLocalStatus"), unlink = document.querySelector("#waUnlink");
  async function update(action) {
    try {
      const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
      const result = await chrome.runtime.sendMessage({waLink:action,tabId:tab?.id});
      if (result?.error) throw Error(result.error);
      const state = await chrome.runtime.sendMessage({waLink:"state"});
      button.disabled = state.linked || !tab?.url?.startsWith("https://web.whatsapp.com/");
      unlink.hidden = !state.linked && !state.pending;
      status.textContent = state.linked ? "WhatsApp tab connected." : state.pending ? "Enter " + state.pending + " in Albatross → WhatsApp within five minutes." :
        button.disabled ? "Open WhatsApp Web on this PC to connect it." : "";
    } catch (e) { status.textContent = e.message; }
  }
  button.onclick = () => update("offer"); unlink.onclick = () => update("disconnect");
  chrome.tabs.onUpdated.addListener((_id,change,tab) => { if (tab.active && change.status === "complete") update("state"); });
  chrome.tabs.onActivated.addListener(() => update("state"));
  chrome.storage.onChanged.addListener(changes => { if (changes.whatsappTabLink) update("state"); });
  update("state");
})();