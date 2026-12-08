// The Albatross sidebar: the Albatross app (chat and all) in Chrome's side panel, plus the controls for the AI in this Chrome.
// The app gets told which tab you're looking at, and with "Follow my tab" on, the AI's browser tools work in that tab.
// the app comes from the Albatross host on this PC: a page from 127.0.0.1 may reach Ollama and the host there without Chrome's
// "local network access" permission, which a sidebar can't ask for
const APP_ORIGIN = "http://127.0.0.1:4747", APP = APP_ORIGIN + "/app/?embed=chrome";
let appReady = false;
const $ = (s) => document.querySelector(s);
const ask = (msg) => chrome.runtime.sendMessage(msg);
const frame = $("#app");
let state = null, winId = null, toolsOpen = false;     // toolsOpen: the "My tools" screen (mytools.js) is in front of the chat

// the background script knows the panel is open while this port is connected (follow mode ends when it closes)
chrome.windows.getCurrent().then((w) => { winId = w.id; chrome.runtime.connect({ name: "panel:" + w.id }); refresh(); sendTab(); });

function paint(s) {
  state = s;
  if (!s || s.error) { $("#st").textContent = (s && s.error) || "Something went wrong"; return; }
  $("#dot").className = "dot" + (s.connected ? (s.paused ? " warn" : " ok") : "");
  $("#st").textContent = !s.hostUp ? "Albatross isn't running on this PC" : !s.paired ? "Not connected yet" : !s.connected ? "Connecting…"
    : s.paused ? "Paused: the AI can't use Chrome" : s.follow ? "The AI works in the tab you're on" : s.tab ? "The AI's tab: " + (s.tab.title || s.tab.url) : "Connected";
  $("#pause").hidden = !s.connected;
  $("#pause").textContent = s.paused ? "Resume" : "Pause";
  $("#pause").className = s.paused ? "primary" : "";
  $("#follow").textContent = s.follow ? "Follow my tab: on" : "Follow my tab: off";
  $("#follow").className = s.follow ? "primary" : "";
  $("#show").disabled = $("#closeTab").disabled = !s.tab || s.follow;
  $("#pair").hidden = !s.hostUp || s.paired || toolsOpen;
  $("#down").hidden = s.hostUp || toolsOpen;
  const showApp = s.hostUp && s.paired;
  if (showApp && !frame.src) frame.src = APP;
  frame.hidden = !showApp || toolsOpen;
}
async function refresh(msg = {}) { paint(await ask({ ...msg, windowId: winId })); }

// the tab you're looking at, for the app ("this page")
async function sendTab() {
  if (winId == null) return;
  const [t] = await chrome.tabs.query({ active: true, windowId: winId });
  if (!t || !frame.contentWindow || !appReady) return;     // only once the app has loaded (before that the frame is still empty)
  const whatsapp = t.url?.startsWith("https://web.whatsapp.com/");
  try { frame.contentWindow.postMessage({ type: "albatross-tab", tab: { title: whatsapp ? "WhatsApp Web" : t.title || "", url: whatsapp ? "https://web.whatsapp.com/" : t.url || "", follow: !whatsapp && !!state?.follow } }, APP_ORIGIN); } catch {}
}
chrome.tabs.onActivated.addListener((i) => { if (i.windowId === winId) { sendTab(); setTimeout(refresh, 300); } });
chrome.tabs.onUpdated.addListener((id, info, t) => { if (t.windowId === winId && t.active && (info.title || info.url || info.status === "complete")) sendTab(); });
frame.addEventListener("load", () => { appReady = !!frame.src; setTimeout(() => { sendTab(); sendTools(); }, 1500); });
// the app asks for the tab again when it needs it (a new chat, the page reloaded); the user's own tools (mytools.js) go along with it
addEventListener("message", (e) => { if (e.source === frame.contentWindow && e.origin === APP_ORIGIN && e.data && e.data.type === "albatross-tab?") { appReady = true; sendTab(); sendTools(); } });

$("#moreBtn").onclick = () => { const m = $("#more"); m.hidden = !m.hidden; $("#moreBtn").setAttribute("aria-expanded", String(!m.hidden)); };
$("#pause").onclick = () => refresh({ action: state && state.paused ? "resume" : "pause" });
$("#follow").onclick = async () => { await refresh({ action: "follow", on: !(state && state.follow) }); sendTab(); };
$("#show").onclick = () => refresh({ action: "show" });
$("#closeTab").onclick = () => refresh({ action: "closetab" });
$("#reload").onclick = () => { appReady = false; frame.src = APP; };
// YouTube ads (youtube.js): skip them, have a hidden second copy watch them ahead and swap, or leave them; each click goes on
const YT = { skip: ["skip", "Ads are muted, sped through and skipped"], swap: ["watch ahead, swap", "A hidden, muted copy of the video watches the ads ahead; when yours gets to one, you're switched to that copy, past the ad (the ad at the very start stays)"], off: ["leave them", "Albatross does nothing on YouTube"] };
const ytNow = (v) => v.ytMode || (v.ytAds === false ? "off" : "skip");
const paintYt = (m) => { $("#ytAds").textContent = "YouTube ads: " + YT[m][0]; $("#ytAds").title = YT[m][1]; $("#ytAds").className = m === "off" ? "" : "primary"; };
chrome.storage.local.get(["ytMode", "ytAds"], (v) => paintYt(ytNow(v)));
// to try the setting: the video you're watching jumps to just before its next ad (youtube.js)
$("#ytJump").onclick = async () => {
  const say = (t) => { const m = $("#ytJumpMsg"); m.hidden = false; m.textContent = t; clearTimeout(say.t); say.t = setTimeout(() => (m.hidden = true), 8000); };
  const [t] = await chrome.tabs.query({ active: true, windowId: winId });
  if (!t || !/^https:\/\/(www|m)\.youtube\.com\//.test(t.url || "")) return say("Open a YouTube video in this window first.");
  const r = await chrome.tabs.sendMessage(t.id, { yt: "jumpAd" }).catch(() => null);
  say(!r ? "The YouTube page doesn't answer: reload it once (it was open before the extension was updated)." : r.error || r.text);
};
// the page's answer a little later: did an ad really come at that place, and what the setting did with it
chrome.runtime.onMessage.addListener((m) => {
  if (!m || !m.ytNote) return;
  const el = $("#ytJumpMsg"); el.hidden = false; el.textContent = m.ytNote;
  $("#more").hidden = false; $("#moreBtn").setAttribute("aria-expanded", "true");
  clearTimeout(el._t); el._t = setTimeout(() => (el.hidden = true), 20000);
});
$("#ytAds").onclick = () => chrome.storage.local.get(["ytMode", "ytAds"], (v) => { const m = { skip: "swap", swap: "off", off: "skip" }[ytNow(v)]; chrome.storage.local.set({ ytMode: m }); paintYt(m); });
$("#openApp").onclick = () => chrome.tabs.create({ url: "https://albatrossassistent.github.io/public/" });
// the code is shown as "123 456": spaces and anything else that isn't a digit are ignored, and the field shows it with the gap
const codeDigits = () => $("#code").value.replace(/\D/g, "").slice(0, 6);
const showCode = () => { const c = codeDigits(); $("#code").value = c.length > 3 ? c.slice(0, 3) + " " + c.slice(3) : c; };
let lastTried = "";
$("#code").oninput = () => { showCode(); if (codeDigits().length === 6) $("#pairGo").click(); };
// the app copies the new code when you make it: pick it up from the clipboard (only a lone 6-digit code, only while not paired)
async function takeCodeFromClipboard() {
  if (!state || !state.hostUp || state.paired || $("#pair").hidden || $("#code").value) return;
  try {
    const m = (await navigator.clipboard.readText()).trim().match(/^(\d{3})\s?(\d{3})$/);
    if (m && m[1] + m[2] !== lastTried) { $("#code").value = m[1] + m[2]; showCode(); $("#pairGo").click(); }
  } catch {}
}
addEventListener("focus", takeCodeFromClipboard);
document.addEventListener("visibilitychange", () => { if (!document.hidden) takeCodeFromClipboard(); });
setInterval(takeCodeFromClipboard, 2500);
$("#pairGo").onclick = async () => {
  const code = codeDigits();
  if (code.length !== 6) { $("#pairErr").textContent = "The code has 6 digits."; return; }
  if ($("#pairGo").disabled) return;
  lastTried = code; $("#pairGo").disabled = true; $("#pairErr").textContent = "";
  const r = await ask({ pair: code });
  $("#pairGo").disabled = false;
  if (!r.ok) { $("#pairErr").textContent = r.error || "That didn't work."; $("#code").value = ""; }
  refresh();
};
$("#code").onkeydown = (e) => { if (e.key === "Enter") $("#pairGo").click(); };
setInterval(refresh, 2500);
