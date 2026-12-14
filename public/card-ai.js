"use strict";
// One request per seat. No shared transcript or session between opponents.
(function () {
  const offline = "offline",
    key = "albatross.cardModel";
  let preferred = "",
    models = [],
    loaded = false;
  try {
    preferred = localStorage.getItem(key) || "";
  } catch {}
  function selected() {
    if (preferred === offline || models.includes(preferred)) return preferred;
    return (
      models.find((m) => /^gemma4:e4b/i.test(m)) ||
      models.find((m) => m === document.querySelector("#model")?.value) ||
      models[0] ||
      offline
    );
  }
  const local = typeof document === "undefined" || !!document.querySelector("[data-quartett-page]");
  const request = (path, opts) => (local ? fetch("http://127.0.0.1:11434" + path, opts) : api(path, opts));
  function picker() {
    return '<div class="brain"><label><span>AI model</span><select data-model translate="no"></select></label><button type="button" data-refresh title="Refresh models" aria-label="Refresh models">↻</button></div>';
  }
  function mount(root, change) {
    const select = root.querySelector("[data-model]");
    if (!select) return;
    const refresh = root.querySelector("[data-refresh]");
    if (document.documentElement.lang === "de") {
      refresh.title = "Modelle aktualisieren";
      refresh.setAttribute("aria-label", refresh.title);
    }
    function paint() {
      select.replaceChildren(
        ...models.map((m) => new Option(m, m)),
        new Option(document.documentElement.lang === "de" ? "Offline · Regeln" : "Offline · rules", offline),
      );
      select.value = selected();
      change(select.value);
    }
    async function load() {
      const start = root.querySelector('[data-do="solo"],[data-a="start"]');
      if (start) start.disabled = true;
      refresh.disabled = true;
      select.disabled = true;
      try {
        const r = await request("/api/tags", { signal: AbortSignal.timeout(7000) });
        if (!r.ok) throw Error();
        let list = (await r.json()).models || [];
        if (!local) list = cleanModels(list).filter((m) => ["text", "vision"].includes(guessKind(m)));
        models = list
          .filter((m) => !m.remote_host && !m.remote_model && !/cloud|embed|:comfyui|:speech|:video/i.test(m.name))
          .map((m) => m.name);
        loaded = models.length > 0;
      } catch {
        models = [];
        loaded = false;
      } finally {
        if (start) start.disabled = false;
        refresh.disabled = false;
        select.disabled = false;
        refresh.textContent = loaded
          ? "↻"
          : document.documentElement.lang === "de"
            ? "Erneut suchen"
            : "Retry Ollama";
        if (root.querySelector("[data-model]") === select) paint();
      }
    }
    select.onchange = () => {
      preferred = select.value;
      try {
        localStorage.setItem(key, preferred);
      } catch {}
      change(preferred);
    };
    refresh.onclick = load;
    paint();
    if (!loaded && !local) load();
    else if (local && !loaded)
      refresh.textContent = document.documentElement.lang === "de" ? "Ollama verbinden" : "Connect Ollama";
  }
  async function choose(model, task, view, choices, signal, gestures) {
    const properties = { move: { type: "string", enum: choices } };
    if (gestures) properties.gesture = { type: "string", enum: ["none", ...gestures] };
    if (!model || model === offline || !choices.length) throw Error("No model or legal moves");
    const body = {
      model,
      stream: false,
      think: false,
      options: { num_ctx: 4096, num_predict: 72, temperature: 0.45 },
      messages: [
        {
          role: "system",
          content:
            task +
            " You can see only your own cards and observations. Choose exactly one listed move." +
            (gestures
              ? " Choose your own public gesture or none. Return JSON with move and gesture."
              : " Return JSON with one field named move."),
        },
        { role: "user", content: JSON.stringify({ view, choices }) },
      ],
      format: {
        type: "object",
        properties,
        required: Object.keys(properties),
        additionalProperties: false,
      },
    };
    const response = await request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
    });
    const packet = await response.json();
    if (!response.ok || packet.error) throw Error(packet.error || "Model unavailable");
    const { move, gesture } = JSON.parse(packet.message.content);
    if (!choices.includes(move)) throw Error("Invalid move");
    if (gestures) {
      if (gesture !== "none" && !gestures.includes(gesture)) throw Error("Invalid gesture");
      return { move, gesture: gesture === "none" ? null : gesture };
    }
    return move;
  }
  const lib = { picker, mount, choose, selected, offline };
  if (typeof module !== "undefined" && module.exports) module.exports = lib;
  else window.CardAI = lib;
})();
