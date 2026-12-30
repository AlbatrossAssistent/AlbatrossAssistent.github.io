package io.github.albatrossassistent.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import org.json.JSONObject

// The link to Albatross Gluco (android/gluco), the companion app that runs the diabetes alarm and draws the value on the
// always-on display. Albatross installs and updates it (Updater.install(gluco = true)), mirrors it (its state and settings,
// through Gluco's provider; only apps signed with the same key get in) and hands it the phone's link to the PC.
object GlucoLink {
    // Gluco moved to a new package name (Google's developer verification): the new one is installed and updated from here;
    // an old one still on the phone is mirrored until it has handed over (Gluco's Move.kt)
    const val NEW = "io.github.albatrossassistent.glucoapp"
    const val OLD = "io.github.albatrossassistent.gluco"
    private fun has(c: Context, p: String) = try { c.packageManager.getPackageInfo(p, 0); true } catch (_: Exception) { false }
    fun pkg(c: Context) = if (has(c, NEW) || !has(c, OLD)) NEW else OLD
    private fun uri(c: Context) = Uri.parse("content://${pkg(c)}.link")
    @Volatile var state = ""; @Volatile var note = ""; @Volatile var progress = -1; @Volatile var latest = ""

    fun installed(c: Context) = version(c) != null
    fun version(c: Context): String? = try { c.packageManager.getPackageInfo(pkg(c), 0).versionName } catch (_: Exception) { null }
    fun code(c: Context): Long = try { c.packageManager.getPackageInfo(pkg(c), 0).longVersionCode } catch (_: Exception) { 0 }
    // Gluco 1.1+ runs the alarm itself (1.0 only drew the number)
    fun engine(c: Context) = code(c) >= 2

    fun call(c: Context, method: String, arg: String? = null): String? =
        // "unstable": otherwise Android closes Moonbase too whenever Gluco stops, for example while Gluco is being updated
        try { c.contentResolver.acquireUnstableContentProviderClient(uri(c))?.use { it.call(method, arg, null) }?.getString("json") } catch (_: Exception) { null }
    fun state(c: Context): JSONObject? = call(c, "state")?.let { try { JSONObject(it) } catch (_: Exception) { null } }

    // has Gluco taken over: installed, alarm on, and it reads CamAPS (asked at most once a minute)
    @Volatile private var readyAt = 0L; @Volatile private var isReady = false
    fun ready(c: Context): Boolean {
        if (!engine(c)) return false
        val now = System.currentTimeMillis()
        if (now - readyAt < 60_000) return isReady
        val j = state(c); isReady = j != null && j.optBoolean("on") && j.optBoolean("listening"); readyAt = now
        return isReady
    }

    // Albatross opened: Gluco gets the phone's link to the PC, and once (the first time) the alarm settings made here
    fun sync(c: Context) {
        if (!engine(c)) return
        val p = Glucose.prefs(c)
        val j = JSONObject().put("hookOffer", Store.rules(c).optString("hook"))
        if (!p.getBoolean("seededGluco", false)) { j.put("seed", org.json.JSONArray(Glucose.readings(c).map { org.json.JSONArray().put(it.first).put(it.second) })); p.edit().putBoolean("seededGluco", true).apply() }
        if (!p.getBoolean("handedToGluco", false)) {
            j.put("on", Glucose.on(c)).put("dnd", p.getBoolean("dnd", true)).put("live", p.getBoolean("live", true)).put("aod", p.getBoolean("aod", true))
                .put("aodSize", p.getString("aodSize", "medium")).put("aodY", p.getInt("aodY", 62)).put("aodColour", p.getBoolean("aodColour", true))
            p.edit().putBoolean("handedToGluco", true).apply()
        }
        call(c, "set", j.toString()); readyAt = 0
    }

    fun ask(a: Activity, what: String) {
        val p = pkg(a)
        try { a.startActivity(Intent().setClassName(p, "io.github.albatrossassistent.gluco.AskActivity").putExtra("what", what)) }
        catch (_: Exception) { a.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$p"))) }
    }

    fun status(c: Context): JSONObject = JSONObject().put("installed", installed(c)).put("version", version(c) ?: "").put("engine", engine(c))
        .put("ready", ready(c)).put("state", state).put("note", note).put("progress", progress).put("latest", latest)

    // is there a newer Gluco than the one installed (gluco.json next to albatross.apk)
    fun check(c: Context) {
        Thread {
            try {
                val j = JSONObject(java.net.URL(Updater.BASE + "glucoapp.json").openConnection().apply { connectTimeout = 15000; readTimeout = 15000 }.getInputStream().bufferedReader().use { it.readText() })
                latest = if (j.optLong("code") > code(c)) j.optString("name") else ""
            } catch (_: Exception) {}
        }.start()
    }
}
