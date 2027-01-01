package io.github.albatrossassistent.shortcuts

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

/** The day on skis as Moonbase Ski tells it (its Link.kt). Pure, for the tests. */
class SkiDay(val j: JSONObject) {
    private val mph = j.optBoolean("mph")
    private fun v(k: String) = j.optDouble(k, 0.0)
    private fun has() = j.has("runs")
    private fun kmh(x: Double) = x * if (mph) 2.23694 else 3.6
    private fun high(x: Double) = x * if (mph) 3.28084 else 1.0
    val on get() = j.optBoolean("on"); val rest get() = j.optBoolean("break")
    /** in the units chosen in Moonbase Ski. Empty when it isn't known, never a zero */
    fun value(n: String): String = when (n) {
        "ski_on" -> "$on"; "ski_break" -> "$rest"
        "ski_speed" -> if (on && has()) "${kmh(v("speed")).roundToInt()}" else ""; "ski_going" -> if (on) j.optString("going") else ""
        "ski_height" -> if (on && !j.isNull("high")) "${high(v("high")).roundToInt()}" else ""
        "ski_unit" -> if (mph) "mph" else "km/h"
        else -> if (!has()) "" else when (n) {
            "ski_top" -> "${kmh(v("top")).roundToInt()}"; "ski_drop" -> "${high(v("drop")).roundToInt()}"; "ski_far" -> Text.show(((v("far") / if (mph) 1609.34 else 1000.0) * 10).roundToInt() / 10.0)
            "ski_runs" -> "${j.optInt("runs")}"; "ski_lifts" -> "${j.optInt("lifts")}"; "ski_mins" -> "${(v("secs") / 60).toInt()}"; else -> "" }
    }
    companion object {
        val STATES = listOf("ski_on", "ski_break")
        val NAMES = listOf("ski_speed", "ski_top", "ski_runs", "ski_lifts", "ski_drop", "ski_far", "ski_height", "ski_mins", "ski_going", "ski_unit")
        val WORDS = Regex("ski_|\"k\":\"map\"")
        /** what is new since the last time: the event, and from where to where for the numbers */
        fun news(a: SkiDay, b: SkiDay): List<Triple<String, String, String>> { val o = ArrayList<Triple<String, String, String>>()
            if (!a.on && b.on) o += Triple("start", "", ""); if (a.on && !b.on) o += Triple("end", "", ""); if (!a.rest && b.rest) o += Triple("break", "", ""); if (a.rest && !b.rest && b.on) o += Triple("goon", "", "")
            if (b.on && a.on && a.has() && b.has() && a.j.optString("day") == b.j.optString("day")) {
                if (b.j.optInt("runs") > a.j.optInt("runs")) o += Triple("run", "", ""); if (b.j.optInt("lifts") > a.j.optInt("lifts")) o += Triple("lift", "", "")
                for (k in listOf("top", "drop", "runs")) if (b.j.optDouble(k) > a.j.optDouble(k)) o += Triple(if (k == "runs") "count" else k, a.value("ski_$k"), b.value("ski_$k")) }
            // on a lift, a piste or at a hut (from Ski's map): the name, and the piste's level or the kind of hut
            if (b.on && a.on && !b.rest && a.j.optString("day") == b.j.optString("day")) {
                val x = a.j.optJSONObject("at"); val y = b.j.optJSONObject("at"); fun k(s: JSONObject?) = s?.let { it.optString("kind") + "|" + it.optString("name") + "|" + it.optString("diff") } ?: ""
                if (k(x) != k(y)) { x?.let { s -> OFF[s.optString("kind")]?.let { o += Triple(it, s.optString("name"), s.optString("diff")) } }; y?.let { s -> ON[s.optString("kind")]?.let { o += Triple(it, s.optString("name"), s.optString("diff")) } } }
                val m0 = (a.v("still") / 60).toInt(); val m1 = (b.v("still") / 60).toInt(); if (m1 > m0) o += Triple("still", "$m0", "$m1")
                // the top of a lift that went up, a piste never skied, waiting at a lift, the top speed of this run, the time you'd be down, sudden stops
                if (x?.optString("kind") == "lift" && k(x) != k(y) && x.has("h0") && !b.j.isNull("high") && b.v("high") > x.optDouble("h0") + 30) o += Triple("summit", x.optString("name"), b.value("ski_height"))
                if (y?.optString("kind") == "run" && k(x) != k(y) && y.optBoolean("new")) o += Triple("newpiste", y.optString("name"), y.optString("diff"))
                val q0 = (a.v("wait") / 60).toInt(); val q1 = (b.v("wait") / 60).toInt(); if (q1 > q0) o += Triple("queue", "$q0", "$q1")
                val f0 = a.kmh(a.v("runTop")).roundToInt(); val f1 = b.kmh(b.v("runTop")).roundToInt(); if (f1 > f0) o += Triple("fast", "$f0", "$f1")
                if (a.j.has("eta") && b.j.has("eta") && a.j.optInt("eta") != b.j.optInt("eta")) o += Triple("clock", "${a.j.optInt("eta")}", "${b.j.optInt("eta")}")
                if (b.j.optInt("falls") > a.j.optInt("falls")) o += Triple("fall", "", "") }
            return o }
        private val ON = mapOf("lift" to "lifton", "run" to "pisteon", "hut" to "hut"); private val OFF = mapOf("lift" to "liftoff", "run" to "pisteoff", "hut" to "hutoff")
        val SPOTS = ON.values + OFF.values
        /** what the steps get with the newer events */
        fun more(what: String, a: String, b: String, s: SkiDay): Map<String, String> = when (what) {
            "summit" -> mapOf("name" to a, "height" to b); "newpiste" -> mapOf("name" to a, "piste" to level(b), "slope" to level(b)); "queue" -> mapOf("name" to s.j.optString("waitLift"), "mins" to b)
            "clock" -> mapOf("down" to "${s.j.optInt("down")}"); "fast" -> mapOf("speed" to b); else -> emptyMap() }
        /** a piste's difficulty as the trigger names it */
        fun level(d: String) = when (d) { "novice" -> "beginner"; "easy" -> "easy"; "intermediate" -> "medium"; "advanced", "expert", "extreme" -> "difficult"; "freeride" -> "route"; else -> "" }
    }
}

/** Moonbase Ski on this phone. Reads the day and can begin, rest and end one. Android lets only apps with the same signature in; nothing leaves the phone. */
object Ski {
    const val PKG = "io.github.albatrossassistent.ski"; private const val PERM = "io.github.albatrossassistent.permission.SKI"
    private fun here(c: Context) = runCatching { c.packageManager.getPackageInfo(PKG, 0) }.isSuccess
    fun ok(c: Context) = here(c) && c.checkSelfPermission(PERM) == PackageManager.PERMISSION_GRANTED
    fun say(c: Context, what: String, arg: String? = null) = if (!ok(c)) null else runCatching { c.contentResolver.acquireUnstableContentProviderClient(Uri.parse("content://$PKG.link"))?.use { it.call(what, arg, null) } }.getOrNull()

    @Volatile private var got: Pair<Long, SkiDay>? = null
    fun now(c: Context): SkiDay? { val t = System.currentTimeMillis(); got?.let { if (t - it.first in 0..2_000) return it.second }
        val s = say(c, "state")?.getString("json")?.let { SkiDay(JSONObject(it)) }; got = s?.let { t to it }; return s }
    fun value(c: Context, n: String) = now(c)?.value(n) ?: ""
    fun start(c: Context, n: String): Long? = now(c)?.j?.optLong(if (n == "ski_break") "breakSince" else "since")?.takeIf { it > 0 }
    fun track(c: Context): JSONArray? = say(c, "track")?.getString("json")?.let { JSONArray(it) }?.takeIf { it.length() > 1 }
    fun door() = Intent().setComponent(ComponentName(PKG, "$PKG.StartDay"))

    /** Ski said that something changed, or the app has just started: starts what fits */
    @Synchronized fun look(c: Context, s: SkiDay? = now(c)) {
        if (s == null) return; got = System.currentTimeMillis() to s
        val p = Engine.prefs(); val old = p.getString("ski", null)?.let { SkiDay(JSONObject(it)) }; p.edit().putString("ski", s.j.toString()).commit()
        if (old != null) for ((what, a, b) in SkiDay.news(old, s)) Engine.event("ski", mapOf("on" to what, "from" to a, "to" to b) + (if (what in SkiDay.SPOTS) mapOf("name" to a, "piste" to if (what.startsWith("piste")) SkiDay.level(b) else "", "slope" to if (what.startsWith("piste")) SkiDay.level(b) else "", "kind" to if (what.startsWith("hut")) b else "") else emptyMap()) + SkiDay.more(what, a, b, s) + mapOf("runs" to s.value("ski_runs"), "lifts" to s.value("ski_lifts"), "top" to s.value("ski_top"), "drop" to s.value("ski_drop")))
        States.ski(s) { start(c, it) }; if (Home.shows(c, SkiDay.WORDS)) Home.refresh(c)
    }
    fun act(c: Context, s: JSONObject, run: Run, open: (Intent) -> Unit) {
        if (!here(c)) throw Problem("Moonbase Ski isn't on this phone"); val d = s.optString("do", "start")
        if (d == "open") return open(c.packageManager.getLaunchIntentForPackage(PKG) ?: throw Problem("Moonbase Ski isn't on this phone"))
        if (!ok(c)) throw Problem("This needs the newest Moonbase Ski")
        if (d == "start") { if (now(c)?.on != true) open(door()); return }
        val r = say(c, when (d) { "break" -> "pause"; "goon" -> "go"; else -> "stop" }, if (d == "break") "${run.num(s, "mins", 0.0).toInt()}" else null)
        got = null; if (r?.getBoolean("ok") != true) throw Problem("No day on skis is being recorded")
    }
}
class SkiReceiver : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) {
    // Moonbase Ski's test page: one made-up event, as if it had happened
    i.getStringExtra("test")?.let { t -> val done = goAsync(); Engine.soon { try { runCatching { val o = JSONObject(t); Engine.event("ski", o.keys().asSequence().associateWith { o.optString(it) } + ("test" to "1")) } } finally { done.finish() } }; return }
    val j = i.getStringExtra("json") ?: return; val done = goAsync(); Engine.soon { try { runCatching { Ski.look(c.applicationContext, SkiDay(JSONObject(j))) } } finally { done.finish() } } } }
