"use strict";
// After electron-builder packs the app, before the installer is made: switch on Electron's cookie encryption fuse, so Moonbase
// Browser's cookies and sign-ins on disk are encrypted with Windows' key for your account (DPAPI) and other accounts can't read them.
// (electron-builder 25 has no option for fuses, so it's done here.)
const path = require("path");
module.exports = async function afterPack(context) {
  const { flipFuses, FuseVersion, FuseV1Options } = await import("@electron/fuses");
  const exe = path.join(context.appOutDir, context.packager.appInfo.productFilename + ".exe");
  await flipFuses(exe, { version: FuseVersion.V1, [FuseV1Options.EnableCookieEncryption]: true });
};
