const form = document.querySelector("form"), output = document.querySelector("#result");
const inspected = chrome.devtools.inspectedWindow;
const evaluate = (code, options) => new Promise((resolve, reject) => {
  inspected.eval(code, options, (value, error) => {
    if (chrome.runtime.lastError) reject(Error(chrome.runtime.lastError.message));
    else if (error?.isError || error?.isException) reject(Error(error.value || error.description || "The expression failed."));
    else resolve(value);
  });
});
let navigation = 0;
chrome.devtools.network.onNavigated.addListener(() => { navigation++; output.textContent = ""; });
form.addEventListener("submit", async event => {
  event.preventDefault();
  const code = document.querySelector("#command").value, page = navigation;
  if (!event.isTrusted || !code.trim()) return;
  form.querySelector("button").disabled = true;
  try {
    const url = new URL(await evaluate("location.href", {}));
    if (!["http:", "https:"].includes(url.protocol) || url.hostname === "web.whatsapp.com") throw Error("Select a regular website tab.");
    if (page !== navigation) return;
    const value = await evaluate(code, { frameURL: url.href });
    if (page === navigation) output.textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? "undefined";
  } catch (e) { if (page === navigation) output.textContent = e.message; }
  finally { form.querySelector("button").disabled = false; }
});
