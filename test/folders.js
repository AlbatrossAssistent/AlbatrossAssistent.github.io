// Downloads moved to another drive: Albatross saves there, but keeps the old folder while it still holds files (host/folders.js).
//   node --test test/folders.js
const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), path = require("path"), os = require("os");
const f = require("../host/folders");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mb-folders-"));

test("reads moved and normal folders from the registry text", () => {
  const got = f._parse("\r\nHKEY_CURRENT_USER\\x\r\n    {374DE290-123F-4565-9164-39C4925E467B}    REG_EXPAND_SZ    E:\\Downloads\r\n    My Pictures    REG_EXPAND_SZ    %USERPROFILE%\\Pictures\r\n    My Video    REG_SZ    E:\\My Videos\r\n    Desktop    REG_SZ    C:\\d\r\n", { UserProfile: "C:\\Users\\a" });
  assert.deepEqual(got, { Downloads: "E:\\Downloads", Pictures: "C:\\Users\\a\\Pictures", Videos: "E:\\My Videos" });
});
test("the old folder stays while it holds a file, then the new one is used", () => {
  const old = path.join(tmp, "old", "Albatross"), now = path.join(tmp, "new", "Albatross");
  assert.equal(f._pick(old, now), now, "no old folder");
  fs.mkdirSync(path.join(old, "Accounts", "a", "Pictures"), { recursive: true });
  assert.equal(f._pick(old, now), now, "only empty folders left");
  const pic = path.join(old, "Accounts", "a", "Pictures", "x.png"); fs.writeFileSync(pic, "x");
  assert.equal(f._pick(old, now), old, "a picture deep inside must not vanish from the app");
  fs.rmSync(pic); assert.equal(f._pick(old, now), now);
});
test("ALBATROSS_FILES still wins", () => { process.env.ALBATROSS_FILES = tmp; assert.equal(f.albatross(), tmp); delete process.env.ALBATROSS_FILES; });
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
