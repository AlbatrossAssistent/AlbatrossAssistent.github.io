// The 3D workflow: the hidden second skin is taken away before the surface is unfolded and coloured, when the PC's engine has that step.
const { test } = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const T = require("../host/threed");
test("the hidden skin goes before normals, unfolding and colours", () => {
  for (const model of [T.NAME, T.PIXAL.NAME]) {
    const w = T.workflow({ image: "a.png", model, quality: "standard" });
    const id = Object.keys(w).find((k) => w[k].class_type === T.SKIN_NODE);
    assert.ok(id); assert.equal(w[w[id].inputs.mesh[0]].class_type, "DecimateMesh"); assert.deepEqual(w[42].inputs.mesh, [id, 0]);
    for (const n of Object.values(w)) for (const v of Object.values(n.inputs)) if (Array.isArray(v) && typeof v[0] === "string") assert.ok(w[v[0]], "missing node " + v[0]);
  }
});
test("an engine without that step still makes models", () => {
  const w = T.workflow({ image: "a.png", model: T.PIXAL.NAME, skin: false });
  assert.ok(!Object.values(w).some((n) => n.class_type === T.SKIN_NODE)); assert.deepEqual(w[42].inputs.mesh, ["41", 0]);
});
test("the steps the app asks for are in its add-on", () => {
  const py = fs.readFileSync(path.join(__dirname, "../host/comfy_nodes/albatross_nodes/__init__.py"), "utf8");
  for (const n of [T.SKIN_NODE, T.PROJECT_NODE]) assert.match(py, new RegExp(`"${n}":`));
});
test("Pixal3D paints the picture on, close to its own colours", () => {
  const w = T.workflow({ image: "a.png", model: T.PIXAL.NAME, project: true });
  const id = Object.keys(w).find((k) => w[k].class_type === T.PROJECT_NODE);
  assert.ok(id); assert.ok(w[id].inputs.match <= 0.25); assert.deepEqual(w[47].inputs.base_color, [id, 0]);
  assert.match(fs.readFileSync(path.join(__dirname, "../host/comfy.js"), "utf8"), /T3\.PIXAL\.NAME && body\.project !== false && await hasNode\(T3\.PROJECT_NODE\)/);
});
test("the viewer has a fur button, drawn only in the full view and with fewer layers on phones", () => {
  const js = fs.readFileSync(path.join(__dirname, "../public/viewer3d.js"), "utf8");
  assert.match(js, /FUR_NAMES = \["Fur: off", "Fur: short", "Fur: long"\]/); assert.match(js, /st\.fur > 0 && !st\.mode/); assert.match(js, /pointer: coarse\)"\)\.matches \? 14/);
});
