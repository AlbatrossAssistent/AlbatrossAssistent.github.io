package io.github.albatrossassistent.app

import android.content.Context
import android.content.Intent
import android.provider.Settings
import org.json.JSONObject

// The link to Gluco Albatross (android/gluco), the small companion app that draws the glucose value on the always-on display.
// Albatross installs and updates it (Updater.install(gluco = true)) and sends it every reading and the look picked here, as a
// broadcast only apps signed with the same key may receive or send (the GLUCO signature permission in both manifests).
object GlucoLink {
    const val PKG = "io.github.albatrossassistent.gluco"
    @Volatile var state = ""; @Volatile var note = ""; @Volatile var progress = -1; @Volatile var latest = ""

    fun installed(c: Context) = version(c) != null
    fun version(c: Context): String? = try { c.packageManager.getPackageInfo(PKG, 0).versionName } catch (_: Exception) { null }
    fun code(c: Context): Long = try { c.packageManager.getPackageInfo(PKG, 0).longVersionCode } catch (_: Exception) { 0 }
    fun enabled(c: Context): Boolean = try {
        (Settings.Secure.getString(c.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: "").split(':').any { it.startsWith("$PKG/") }
    } catch (_: Exception) { false }

    // the current value and settings to Gluco (nothing happens when it isn't installed)
    fun send(c: Context, preview: Boolean = false) {
        if (!installed(c)) return
        val p = Glucose.prefs(c)
        val i = Intent("$PKG.READING").setPackage(PKG)
            .putExtra("show", p.getBoolean("aod", true)).putExtra("size", p.getString("aodSize", "medium")).putExtra("y", p.getInt("aodY", 62))
            .putExtra("colour", p.getBoolean("aodColour", true)).putExtra("low", Glucose.UNDER).putExtra("high", Glucose.HIGH).putExtra("stale", Glucose.STALE_MIN)
            .putExtra("preview", preview)
        if (!Glucose.on(c)) i.putExtra("off", true)
        else if (p.contains("last")) i.putExtra("v", p.getInt("last", 0)).putExtra("at", p.getLong("lastAt", 0)).putExtra("arrow", GlucoseLive.trend(Glucose.readings(c)))
        try { c.sendBroadcast(i, "io.github.albatrossassistent.permission.GLUCO") } catch (_: Exception) {}
    }

    fun status(c: Context): JSONObject = JSONObject().put("installed", installed(c)).put("version", version(c) ?: "").put("enabled", enabled(c))
        .put("state", state).put("note", note).put("progress", progress).put("latest", latest)

    // is there a newer Gluco than the one installed (gluco.json next to albatross.apk)
    fun check(c: Context) {
        Thread {
            try {
                val j = JSONObject(java.net.URL(Updater.BASE + "gluco.json").openConnection().apply { connectTimeout = 15000; readTimeout = 15000 }.getInputStream().bufferedReader().use { it.readText() })
                latest = if (j.optLong("code") > code(c)) j.optString("name") else ""
            } catch (_: Exception) {}
        }.start()
    }
}
