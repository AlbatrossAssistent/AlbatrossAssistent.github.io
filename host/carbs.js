// Carbs from a photo (Gluco → "Carbs from photo" on CamAPS's meal screen). The phone sends a small JPEG of the meal through
// its Gluco link (…/hook/<code>/<key>/carbs, shortcuts.js); a model on this PC that can see (Ollama) lists what is on the plate,
// how much of each it thinks there is (grams) and the carbohydrates in it. The link has to answer within 7 seconds, which a
// model can't, so a POST starts a job and answers its id at once; the phone then asks GET …/carbs/<id> until it is done.
// Nothing is kept: jobs live in memory for 10 minutes.
const crypto = require("crypto");

const OLLAMA = (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");
const jobs = new Map();          // id -> { at, state: "working" | "done" | "error", result?, error? }
const KEEP = 10 * 60e3;

// The same instructions as Gluco's cloud fallback (Carbs.kt), so both answer alike.
const PROMPT = `You estimate the carbohydrates in a meal for a person with type 1 diabetes, from one photo.
1. First work out what the meal is as a whole (the dish, the cuisine, how it is usually made: e.g. "spaghetti bolognese", "döner kebab in flatbread", "muesli with milk"). Use everything in view: packaging, labels, the restaurant, the person's hint. Name it in "dish".
2. Then list every food and drink in it separately (e.g. "spaghetti", "bolognese sauce", "parmesan"), including what is likely hidden (the bread under the filling, sugar in the sauce).
3. For each, estimate the weight in grams (or millilitres for drinks) from the plate, cutlery, packaging and hands in view.
4. For each, estimate the carbohydrates in grams from typical nutrition values for that amount.
Foods without carbohydrates (meat, fish, eggs, cheese, most vegetables in small amounts) are listed with carbs 0.
Be realistic, not cautious in either direction. Never leave a food out because you are unsure: give your best educated guess. Say in "notes" what makes the estimate uncertain (hidden sauce, portion hard to judge, unknown recipe).
Answer only with JSON of this shape: {"dish":"…","items":[{"food":"…","grams":0,"carbs":0}],"notes":"…"}`;

const SCHEMA = {
  type: "object",
  properties: {
    dish: { type: "string" },          // first, so the model names the dish before it splits it up
    items: { type: "array", items: { type: "object", properties: { food: { type: "string" }, grams: { type: "number" }, carbs: { type: "number" } }, required: ["food", "grams", "carbs"] } },
    notes: { type: "string" },
  },
  required: ["dish", "items", "notes"],
};

const capsCache = new Map();
async function caps(model) {
  if (capsCache.has(model)) return capsCache.get(model);
  let c = [];
  try { c = (await (await fetch(OLLAMA + "/api/show", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model }), signal: AbortSignal.timeout(5000) })).json()).capabilities || []; } catch {}
  capsCache.set(model, c);
  return c;
}
// the biggest installed model that can see (they know dishes and judge portions far better; a small one already in memory, like
// llava, guessed badly), up to 14 GB so it fits on the graphics card
async function visionModel() {
  try {
    const tags = await (await fetch(OLLAMA + "/api/tags", { signal: AbortSignal.timeout(4000) })).json();
    const all = (tags.models || []).filter((m) => !/embed/i.test(m.name) && (m.size || 0) <= 14e9).sort((a, b) => (b.size || 0) - (a.size || 0));
    for (const m of all) if ((await caps(m.name)).includes("vision")) return m.name;
  } catch {}
  return "";
}

// what any model answered, made safe to show: numbers, rounded, within sense; the total is added up here, never taken from it
function clean(j) {
  const num = (v, max) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.min(max, Math.round(n)) : 0; };
  const items = (Array.isArray(j && j.items) ? j.items : []).slice(0, 20)
    .map((i) => ({ food: String((i && i.food) || "").trim().slice(0, 80), grams: num(i && i.grams, 5000), carbs: num(i && i.carbs, 500) }))
    .filter((i) => i.food);
  return { items, total: items.reduce((s, i) => s + i.carbs, 0), notes: [String((j && j.dish) || "").trim().slice(0, 80), String((j && j.notes) || "").trim().slice(0, 400)].filter(Boolean).join(". ") };
}

async function analyse(img, note) {
  const model = await visionModel();
  if (!model) throw new Error("No model on the PC can look at pictures");
  const text = PROMPT + (note ? `\nThe person says about this meal: ${note}` : "");
  const r = await fetch(OLLAMA + "/api/chat", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(180e3),
    body: JSON.stringify({ model, stream: false, format: SCHEMA, keep_alive: "5m", options: { temperature: 0.2, num_ctx: 4096 },   // a small context: one photo needs no more, and it fits next to other models
      messages: [{ role: "user", content: text, images: [img] }] }),
  });
  if (!r.ok) throw new Error("The model on the PC failed (" + r.status + ")");
  const out = await r.json();
  let j; try { j = JSON.parse(String(out.message && out.message.content || "").replace(/^```(?:json)?\s*|\s*```$/g, "")); } catch { throw new Error("The model's answer wasn't readable"); }
  const res = clean(j);
  if (!res.items.length) throw new Error("The model didn't recognise any food");
  return { ...res, by: "PC · " + model };
}

function sweep() { const now = Date.now(); for (const [id, j] of jobs) if (now - j.at > KEEP) jobs.delete(id); }

// POST …/carbs {img: base64 JPEG, note?}: starts; GET …/carbs/<id>: how it is going
function hook(method, id, body) {
  sweep();
  if (method === "POST") {
    let j; try { j = JSON.parse(body || "{}"); } catch { return [400, { error: "Not JSON" }]; }
    const img = String(j.img || "");
    if (!/^[A-Za-z0-9+/=]{1000,600000}$/.test(img)) return [400, { error: "No photo, or it is too big" }];
    if ([...jobs.values()].filter((x) => x.state === "working").length >= 2) return [429, { error: "The PC is still on the last photo" }];
    const job = { id: crypto.randomUUID(), at: Date.now(), state: "working" };
    jobs.set(job.id, job);
    analyse(img, String(j.note || "").trim().slice(0, 300))
      .then((result) => Object.assign(job, { state: "done", result }))
      .catch((e) => Object.assign(job, { state: "error", error: e.message || String(e) }));
    return [200, { id: job.id }];
  }
  const job = jobs.get(String(id || ""));
  if (!job) return [404, { error: "That photo is gone" }];
  return [200, job.state === "done" ? { state: "done", ...job.result } : job.state === "error" ? { state: "error", error: job.error } : { state: "working" }];
}

module.exports = { hook, clean, PROMPT, SCHEMA };
