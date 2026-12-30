package io.github.albatrossassistent.gluco

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Bundle
import io.github.albatrossassistent.app.Glucose
import io.github.albatrossassistent.app.GlucoseHost
import io.github.albatrossassistent.app.GlucoseLive
import org.json.JSONObject

// How Albatross mirrors Gluco: it reads the state and changes settings through call() on this provider. Only apps signed with
// the same key get in (the GLUCO signature permission in the manifest). No tables: call() only.
class GlucoProvider : ContentProvider() {
    override fun onCreate() = true
    override fun call(method: String, arg: String?, extras: Bundle?): Bundle {
        val c = context!!
        val out = Bundle()
        when (method) {
            // "more" (Moonbase Shortcuts): the forecast and a longer look back too
            "state" -> out.putString("json", Gluco.state(c).also { if (arg == "more") Gluco.more(c, it) }.toString())
            "live" -> out.putString("json", GlucoseLive.status(c).toString())
            "set" -> { try { Glucose.set(c, JSONObject(arg ?: "{}")); Glucose.resume(c) } catch (_: Exception) {}; out.putString("json", Gluco.state(c).toString()) }
            "test" -> Glucose.test(c)
            "testLow" -> Glucose.test(c, low = true)
            "stop" -> Glucose.stop(c)
            // the new Gluco (Move) has taken over: this one switches itself off
            "retire" -> if (!Move.isNew(c)) Move.retire(c)
        }
        return out
    }
    // the new Gluco takes over everything this one keeps (Move): content://<this app>.link/export
    override fun openFile(uri: Uri, mode: String): android.os.ParcelFileDescriptor? {
        val c = context!!
        if (uri.lastPathSegment != "export" || Move.isNew(c)) return null
        val (read, write) = android.os.ParcelFileDescriptor.createPipe()
        Thread { try { android.os.ParcelFileDescriptor.AutoCloseOutputStream(write).use { Move.export(c, it) } } catch (_: Exception) {} }.start()
        return read
    }
    override fun query(u: Uri, p: Array<String>?, s: String?, a: Array<String>?, o: String?): Cursor? = null
    override fun getType(u: Uri): String? = null
    override fun insert(u: Uri, v: ContentValues?): Uri? = null
    override fun delete(u: Uri, s: String?, a: Array<String>?) = 0
    override fun update(u: Uri, v: ContentValues?, s: String?, a: Array<String>?) = 0
}

// everything about Gluco in one JSON: the engine's state, what it may do, the lock-screen notification, the always-on number
object Gluco {
    /** the forecast, the last 12 hours, and how today, yesterday and the last 7 days went. Only worked out from what is kept; nothing is changed */
    fun more(c: android.content.Context, j: JSONObject) { runCatching { Forecast.json(c)?.let { j.put("forecast", it) } }; runCatching {
        val now = System.currentTimeMillis(); val zone = java.time.ZoneId.systemDefault(); fun day(back: Long) = java.time.LocalDate.now(zone).minusDays(back).atStartOfDay(zone).toInstant().toEpochMilli()
        val l = GlucoHistory.read(c, now - 8 * 86_400_000L, now)
        j.put("curve", org.json.JSONArray(l.filter { now - it.first < 12 * 3_600_000L }.map { org.json.JSONArray().put(it.first).put(it.second) }))
        j.put("stats", JSONObject().put("today", JSONObject(GlucoStats.of(l, day(0), now))).put("yesterday", JSONObject(GlucoStats.of(l, day(1), day(0)))).put("week", JSONObject(GlucoStats.of(l, now - 7 * 86_400_000L, now)))) } }
    fun state(c: android.content.Context): JSONObject = Glucose.state(c).put("perms", GlucoseHost.perms(c)).put("lock", GlucoseLive.status(c))
        .put("location", JSONObject().put("allowed", Places.allowed(c)).put("background", Places.background(c)))
        .put("screenShare", Glucose.prefs(c).let { p -> val hook = p.getString("hook", ""); !hook.isNullOrEmpty() && p.getString("screenShareHook", "") == hook })
        .put("notificationShare", Glucose.prefs(c).let { p -> val hook = p.getString("hook", ""); !hook.isNullOrEmpty() && p.getString("notificationShareHook", "") == hook })
        .put("camapsScreen", CamapsScreen.state(c))
        .put("carbs", Carbs.state(c)).put("care", Caretaker.state(c))
        .put("app", "gluco").put("pkg", c.packageName).put("version", try { c.packageManager.getPackageInfo(c.packageName, 0).versionName } catch (_: Exception) { "" })
}
