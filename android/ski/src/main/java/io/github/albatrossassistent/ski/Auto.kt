package io.github.albatrossassistent.ski

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.time.ZonedDateTime
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.zip.GZIPInputStream
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/** The lifts and slopes of the map pieces around a point, enough to tell whether somebody is on one. Pure, for the tests. */
class Slopes(pieces: List<JSONObject>) {
    class Line(val kind: String, val name: String, val area: String, val g: List<DoubleArray>, val diff: String = "", val id: String = "", val shut: Boolean = false, val slope: Ways.Slope? = null) {
        private val a = g.minOf { it[0] }; private val b = g.minOf { it[1] }; private val c = g.maxOf { it[0] }; private val d = g.maxOf { it[1] }
        /** may it be within m metres? */
        fun maybe(lat: Double, lon: Double, m: Double, kx: Double): Boolean { val y = m / 111195.0; val x = m / kx; return lat > a - y && lat < c + y && lon > b - x && lon < d + x }
        fun metres(lat: Double, lon: Double, kx: Double): Double {
            var best = Double.MAX_VALUE
            for (k in 1 until g.size) {
                val ax = (g[k - 1][1] - lon) * kx; val ay = (g[k - 1][0] - lat) * 111195.0; val dx = (g[k][1] - g[k - 1][1]) * kx; val dy = (g[k][0] - g[k - 1][0]) * 111195.0; val n = dx * dx + dy * dy
                val t = if (n > 0) max(0.0, min(1.0, -(ax * dx + ay * dy) / n)) else 0.0; best = min(best, hypot(ax + dx * t, ay + dy * t))
            }
            return best
        }
        fun inside(lat: Double, lon: Double): Boolean { var on = false; var j = g.size - 1; for (i in g.indices) { val p = g[i]; val q = g[j]; if ((p[0] > lat) != (q[0] > lat) && lon < (q[1] - p[1]) * (lat - p[0]) / (q[0] - p[0]) + p[1]) on = !on; j = i }; return on }
    }
    class Hit(val kind: String, val name: String, val area: String, val m: Double, val diff: String = "", val id: String = "")
    val lines = ArrayList<Line>()
    /** roads and railways ("t" of the pieces: [1 road or 2 railway, line]); knowsRoads: these pieces have them, so "none near" means something */
    val roads = ArrayList<Line>(); var knowsRoads = false; private set
    /** restaurants and huts: an outline or one point */
    val huts = ArrayList<Line>()
    init {
        val seen = HashSet<String>()
        for (p in pieces) {
            p.optJSONArray("l")?.let { a -> for (i in 0 until a.length()) { val r = a.optJSONArray(i) ?: continue; if (seen.add("l" + r.opt(0) + r.opt(5))) line(r.optJSONArray(5))?.let { lines += Line("lift", r.optString(2), r.optString(4), it, "", "l" + r.opt(0)) } } }
            p.optJSONArray("r")?.let { a -> for (i in 0 until a.length()) { val r = a.optJSONArray(i) ?: continue; if (seen.add("r" + r.opt(0) + r.opt(5))) line(r.optJSONArray(5))?.let { lines += Line("run", r.optString(1).ifEmpty { r.optString(2) }, "", it, r.optString(3), "r" + r.opt(0), r.optInt(4) == 1, Ways.slope(r.optString(1), r.optString(2), r.optString(3))) } } }
            p.optJSONArray("t")?.let { a -> knowsRoads = true; for (i in 0 until a.length()) { val r = a.optJSONArray(i) ?: continue; line(r.optJSONArray(1))?.let { if (seen.add("t" + it[0][0] + it[0][1] + it[1][0] + it[1][1])) roads += Line(r.optString(0), "", "", it) } } }
            p.optJSONArray("p")?.let { a -> for (i in 0 until a.length()) { val r = a.optJSONArray(i) ?: continue; if (seen.add("p" + r.opt(0))) line(r.optJSONArray(3), 2)?.let { huts += Line(r.optString(2), r.optString(1), "", it) } } }
        }
    }
    private fun line(q: JSONArray?, least: Int = 4): List<DoubleArray>? { if (q == null || q.length() < least) return null; var a = 0L; var b = 0L; val g = ArrayList<DoubleArray>(); var i = 0; while (i + 1 < q.length()) { a += q.optLong(i); b += q.optLong(i + 1); g += doubleArrayOf(a / 1e5, b / 1e5); i += 2 }; return g }
    /** the nearest lift and the nearest slope, metres from the point; the ski area: that of the nearest lift within 3 km */
    fun near(lat: Double, lon: Double): List<Hit> {
        val ky = 111195.0; val kx = ky * cos(Math.toRadians(lat)); var lift: Hit? = null; var run: Hit? = null; var area = ""; var ad = 3000.0
        for (l in lines) {
            // far lines only matter while nothing nearer is known
            if (!l.maybe(lat, lon, if (l.kind == "lift") max(3000.0, min(lift?.m ?: 1e7, 1e7)) else min(run?.m ?: 1e7, 1e7), kx)) continue
            val best = l.metres(lat, lon, kx)
            if (l.kind == "lift") { if (best < (lift?.m ?: Double.MAX_VALUE)) lift = Hit("lift", l.name, l.area, best, "", l.id); if (l.area.isNotEmpty() && best < ad) { ad = best; area = l.area } }
            else if (best < (run?.m ?: Double.MAX_VALUE)) run = Hit("run", l.name, "", best, l.diff, l.id)
        }
        return listOfNotNull(lift, run).map { Hit(it.kind, it.name, area, it.m, it.diff, it.id) }.sortedBy { it.m }
    }
    /** metres to the nearest slope, lift and road or railway; infinite when none is within about 100 m (Travel.kt) */
    fun close(lat: Double, lon: Double): DoubleArray {
        val kx = 111195.0 * cos(Math.toRadians(lat)); val o = DoubleArray(3) { Double.POSITIVE_INFINITY }
        for (l in lines) if (l.maybe(lat, lon, 100.0, kx)) { val i = if (l.kind == "run") 0 else 1; o[i] = min(o[i], if (l.shut && l.inside(lat, lon)) 0.0 else l.metres(lat, lon, kx)) }
        for (l in roads) if (l.maybe(lat, lon, 100.0, kx)) o[2] = min(o[2], l.metres(lat, lon, kx)); return o
    }
    /** every slope and lift within 70 m, for Ways.kt. A slope drawn as an area has no middle: inside it counts like 12 m beside a line */
    fun around(lat: Double, lon: Double): List<Ways.Near> {
        val kx = 111195.0 * cos(Math.toRadians(lat)); val o = ArrayList<Ways.Near>()
        for (l in lines) if (l.maybe(lat, lon, 70.0, kx)) { val d = if (l.shut) 12 + (if (l.inside(lat, lon)) 0.0 else l.metres(lat, lon, kx)) else l.metres(lat, lon, kx); if (d <= 70) o += Ways.Near(l.slope ?: Ways.lift, d) }; return o
    }
    /** the nearest bottom station of a lift: its name and metres */
    fun bottom(lat: Double, lon: Double): Pair<String, Double>? {
        val ky = 111195.0; val kx = ky * cos(Math.toRadians(lat)); var best: Pair<String, Double>? = null
        for (l in lines) if (l.kind == "lift") { val m = hypot((l.g[0][1] - lon) * kx, (l.g[0][0] - lat) * ky); if (m < (best?.second ?: Double.MAX_VALUE)) best = l.name to m }
        return best
    }
    /** the nearest restaurant or hut, metres from the point (0 inside its outline); diff is its kind */
    fun hut(lat: Double, lon: Double): Hit? {
        val ky = 111195.0; val kx = ky * cos(Math.toRadians(lat)); var best: Hit? = null
        for (h in huts) {
            val p = h.g.map { doubleArrayOf((it[1] - lon) * kx, (it[0] - lat) * ky) }; var m = hypot(p[0][0], p[0][1]); var inside = false
            if (p.size > 2) for (k in p.indices) {
                val a = p[if (k == 0) p.size - 1 else k - 1]; val b = p[k]; val dx = b[0] - a[0]; val dy = b[1] - a[1]; val n = dx * dx + dy * dy
                val t = if (n > 0) max(0.0, min(1.0, -(a[0] * dx + a[1] * dy) / n)) else 0.0; m = min(m, hypot(a[0] + dx * t, a[1] + dy * t))
                if ((a[1] > 0) != (b[1] > 0) && a[0] - a[1] * dx / dy > 0) inside = !inside
            }
            if (inside) m = 0.0
            if (m < (best?.m ?: Double.MAX_VALUE)) best = Hit("hut", h.name, "", m, h.kind)
        }
        return best
    }
    companion object {
        /** the pieces (of half a degree) within about 2 km of a point */
        fun names(lat: Double, lon: Double): List<String> { val r = .02; val o = LinkedHashSet<String>(); for (a in listOf(lat - r, lat + r)) for (b in listOf(lon - r * 1.5, lon + r * 1.5)) o += "${floor(a / .5).toInt()}_${floor(b / .5).toInt()}"; return o.toList() }
    }
}

/**
 * Starting by itself: between two times of the day ("auto" setting, "08:30-16:30") the phone looks where it is every few minutes, and on
 * a lift or a slope the day's recording begins (judge() keeps cars on the road beside a slope out); positions other apps ask for make it look
 * at once. How the day finished ("fin") decides what comes after it (after()): the ski area was left = it watches on, and the next lift or run, there
 * or in another area, goes on with the day as a new part; finished by hand = the same, but only once somebody was a kilometre away from all lifts and
 * slopes; at the chosen hour or with a low battery = not again on that day. Android lets it start only with the location allowed all the time.
 */
object Auto {
    private val TIME = Regex("""(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})""")
    private val work = Executors.newSingleThreadExecutor()
    /** the window in minutes of the day, or null */
    fun window(s: String): Pair<Int, Int>? = TIME.matchEntire(s)?.groupValues?.let { g -> val a = g[1].toInt() * 60 + g[2].toInt(); val b = g[3].toInt() * 60 + g[4].toInt(); if (a < b && b <= 24 * 60 && g[2].toInt() < 60 && g[4].toInt() < 60) a to b else null }
    /** when to look the next time: soon within the window (sooner near slopes), else when it opens */
    fun next(s: String, now: ZonedDateTime, near: Boolean, soon: Boolean = false): ZonedDateTime? {
        val (a, b) = window(s) ?: return null; val m = now.hour * 60 + now.minute; val day = now.toLocalDate().atStartOfDay(now.zone)
        return when { m < a -> day.plusMinutes(a.toLong()); m < b -> now.plusMinutes(if (soon) 1 else if (near) 2 else 10); else -> day.plusDays(1).plusMinutes(a.toLong()) }
    }
    /** on a lift or slope: closer than the position is sure, and never further than 40 m */
    fun on(h: Slopes.Hit?, acc: Double) = h != null && acc < 60 && h.m < max(20.0, min(40.0, acc))

    fun background(c: Context) = Build.VERSION.SDK_INT < 29 || c.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED
    fun on(c: Context) = window(pref(c)) != null && background(c)
    /** on from 08:00 to 17:00 until it is set otherwise */
    private fun pref(c: Context) = (Days.prefs(c).getString("auto", "") ?: "").ifEmpty { "08:00-17:00" }
    private fun pi(c: Context) = PendingIntent.getBroadcast(c, 7, Intent(c, AutoReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    fun json(c: Context): JSONObject = JSONObject().put("on", window(pref(c)) != null).put("background", background(c)).put("note", Days.prefs(c).getString("autoNote", "") ?: "")

    /** sets the next look, or none when it is off; between the times it also hears the positions other apps ask for */
    fun schedule(c: Context, near: Boolean = false, soon: Boolean = false) = plan(c, next(pref(c), ZonedDateTime.now(), near, soon))
    /** the app was opened or updated, or a setting changed: this never puts a look off, and makes one soon when the last was a while ago */
    fun again(c: Context) {
        val p = Days.prefs(c); val now = System.currentTimeMillis(); val old = now - p.getLong("lookedAt", 0L) !in 0..600_000L; val t = next(pref(c), ZonedDateTime.now(), p.getBoolean("autoNear", false), old)
        plan(c, t?.let { ZonedDateTime.ofInstant(java.time.Instant.ofEpochMilli(sooner(it.toInstant().toEpochMilli(), p.getLong("nextLook", 0L), now)), it.zone) })
    }
    /** the look already planned, when it is still to come and before the new one */
    fun sooner(new: Long, planned: Long, now: Long) = if (planned in now until new) planned else new
    private fun plan(c: Context, t: ZonedDateTime?) {
        val am = c.getSystemService(AlarmManager::class.java)
        listen(c, t != null && window(pref(c))!!.let { (a, b) -> val n = ZonedDateTime.now(); (n.hour * 60 + n.minute) in a until b })
        if (t == null) { am.cancel(pi(c)); Days.prefs(c).edit().remove("nextLook").apply(); return }
        alarm(c, t.toInstant().toEpochMilli())
    }
    // an exact alarm also lets Android start the recording from the background
    private fun alarm(c: Context, at: Long) { Days.prefs(c).edit().putLong("nextLook", at).apply(); val am = c.getSystemService(AlarmManager::class.java); if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi(c)) else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi(c)) }
    const val WHERE = "io.github.albatrossassistent.ski.WHERE"
    @SuppressLint("MissingPermission")
    private fun listen(c: Context, on: Boolean) {
        val lm = c.getSystemService(LocationManager::class.java)
        val pi = PendingIntent.getBroadcast(c, 9, Intent(c, AutoReceiver::class.java).setAction(WHERE), PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0))
        runCatching { if (on && Recorder.allowed(c) && background(c)) lm.requestLocationUpdates(LocationManager.PASSIVE_PROVIDER, 60_000L, 50f, pi) else lm.removeUpdates(pi) }
    }
    private fun note(c: Context, s: String) { Days.prefs(c).edit().putString("autoNote", s).apply() }

    // ---------- after a finished day ----------
    const val LEFT = "left"; const val HAND = "hand"; const val OVER = "over"
    /** how today's day finished: LEFT (the ski area, or nobody moved for hours), HAND, OVER (the hour, the battery) */
    fun finished(c: Context, how: String) { Days.prefs(c).edit().putString("fin", LocalDate.now().toString() + "," + how).commit(); schedule(c, true) }
    /** what the watching may do: "" = begin the day, LEFT = go on with it on a lift or while skiing, HAND = first somebody has to go away, OVER = nothing more today */
    fun after(fin: String, today: String, recorded: Boolean): String { val p = fin.split(","); return if (p.size == 2 && p[0] == today) p[1] else if (recorded) HAND else "" }
    private fun after(c: Context): String { val d = LocalDate.now().toString(); return after(Days.prefs(c).getString("fin", "") ?: "", d, Days.track(c, d).length() > 0) }

    /** near the slopes, and a day could begin: worth a look with a position every second (Looker) */
    fun closely(c: Context): Boolean {
        val p = Days.prefs(c); val (a, b) = window(pref(c)) ?: return false; val n = ZonedDateTime.now()
        return p.getBoolean("autoNear", false) && n.hour * 60 + n.minute in a until b && !Recorder.running && Days.active(c).isEmpty() && after(c) != OVER && Recorder.allowed(c) && background(c)
    }
    /** one look: on the thread of the receiver or of Looker */
    fun look(c: Context) {
        var near = false; var soon = false
        try {
            val p = Days.prefs(c); val (a, b) = window(pref(c)) ?: return; val n = ZonedDateTime.now(); val m = n.hour * 60 + n.minute; if (m !in a until b) return
            var how = after(c); if (Recorder.running || Days.active(c).isNotEmpty() || how == OVER) return
            if (!Recorder.allowed(c) || !background(c)) { note(c, "Needs the location allowed all the time"); return }
            p.edit().putLong("lookedAt", System.currentTimeMillis()).apply()
            val l = where(c, p.getBoolean("autoNear", false)) ?: run { note(c, "Looked at ${hm(n)}: the phone didn't know where it is"); return }
            val s = Slopes(Slopes.names(l.latitude, l.longitude).mapNotNull { piece(c, it) }); val h = s.near(l.latitude, l.longitude).firstOrNull(); val acc = if (l.hasAccuracy()) l.accuracy.toDouble() else 99.0
            near = h != null && h.m < 3000; p.edit().putBoolean("autoNear", near).apply()
            if (how == HAND) { if (acc < 200 && gone(h)) { how = LEFT; finished(c, LEFT) } else { note(c, "Looked at ${hm(n)}: you finished today yourself, so it waits until you have been 1 km away from the lifts and slopes"); return } }
            if (!close(h, acc)) { p.edit().remove("autoSeen").apply(); note(c, "Looked at ${hm(n)}: " + if (h == null) "no lifts or slopes nearby" else "${far(h.m)} to the nearest lift or slope"); return }
            // near one: a few seconds of positions tell a lift ride, skiing, standing and driving past apart
            val shaken = java.util.Collections.synchronizedList(ArrayList<Motion.Window>()); val way = follow(c, 18, shaken).ifEmpty { listOf(l) }; val was = (p.getString("autoSeen", "") ?: "").split(",").let { q -> if (q.size == 2) q[1] to (System.currentTimeMillis() - (q[0].toLongOrNull() ?: 0L)) / 1000 else null }
            val lively = synchronized(shaken) { shaken.size >= 4 && shaken.count { Motion.lively(it.rough, if (it.yaw == null) -1.0 else it.tilt) } * 3 >= shaken.size * 2 }
            val j = judge(way.map { doubleArrayOf(it.time / 1000.0, it.latitude, it.longitude, if (it.hasSpeed()) it.speed.toDouble() else Double.NaN, if (it.hasAccuracy()) it.accuracy.toDouble() else 99.0) }, s, how == LEFT, was, lively)
            if (!j.go) { soon = j.kind.isNotEmpty(); if (soon) p.edit().putString("autoSeen", System.currentTimeMillis().toString() + "," + j.kind).apply() else p.edit().remove("autoSeen").apply(); note(c, "Looked at ${hm(n)}: ${j.why}"); return }
            p.edit().remove("autoSeen").apply(); val what = (if (h!!.kind == "lift") "at " else "at the slope ") + h.name.ifEmpty { if (h.kind == "lift") "a lift" else "" }.trim()
            try { Recorder.start(c, true); note(c, (if (how == LEFT) "Went on by itself " else "Started by itself ") + what.trim() + " at " + hm(n)) }
            catch (e: Exception) { refused(c, what) }                                    // Android didn't let it: a tap does
        } finally { schedule(c, near, soon) }
    }
    /** away from the ski area: no lift or slope within a kilometre */
    fun gone(h: Slopes.Hit?) = h == null || h.m > 1000
    /** go: begin; else kind = what was seen, for the look a minute later ("lift", "run", "stand"; empty: nothing that could become a day), and why in words */
    class Judged(val go: Boolean, val kind: String, val why: String)
    /**
     * way: some seconds of [seconds, lat, lon, speed, accuracy] near a lift or slope. again: today was recorded already, so that only a ride or a run
     * counts, not standing near a lift. was: what the look before saw, and how many seconds ago. lively: the motion sensors feel skis, which makes the
     * second look unnecessary; a phone that lies still never keeps a day from beginning. Pure, for the tests
     */
    fun judge(way: List<DoubleArray>, s: Slopes, again: Boolean, was: Pair<String, Long>?, lively: Boolean = false): Judged {
        val l = way.filter { it[4] < 60 }.ifEmpty { way }; val a = l.first(); val z = l.last(); val span = z[0] - a[0]; fun mid(q: List<Double>) = q.sorted()[q.size / 2]
        val gone = Today.meters(a[1], a[2], z[1], z[2]); val v = mid(l.map { it[3] }.filter { !it.isNaN() }.ifEmpty { listOf(if (span > 0) gone / span else 0.0) }); val tol = min(mid(l.map { it[4] }), 20.0) * .4
        val d = l.map { s.close(it[1], it[2]) }; val run = mid(d.map { it[0] }); val lift = mid(d.map { it[1] }); val road = mid(d.map { it[2] }); val seen = was != null && was.second in 40..900
        if (v < 2.5) {
            if (again) return Judged(false, "", "near a lift or slope. Today was recorded already, so it goes on once you ride a lift or ski")
            return if (seen && was!!.first in setOf("stand", "lift", "run")) Judged(true, "stand", "") else Judged(false, "stand", "near a lift or slope, it looks again in a minute")
        }
        if (road < 10 + tol && min(lift, run) > road + 8) return Judged(false, "", "driving on a road or railway near the slopes")
        if (lift < 15 + tol && v < 15 && lift <= road + 5 && span >= 8) {
            // along the cable, not across it: still beside it at both ends and moved on
            if (gone > 12 && max(d.first()[1], d.last()[1]) < 18 + tol && (road > 25 || s.knowsRoads.not() && seen && was!!.first == "lift" || seen && was!!.first == "lift")) return Judged(true, "lift", "")
            return Judged(false, "lift", "on or beside a lift, it looks again in a minute")
        }
        if (run < 30 + tol && v < 35) {
            if (road > 25 && (s.knowsRoads || lively && v > 3) && span >= 8 && gone > 25 || seen && was!!.first == "run") return Judged(true, "run", "")
            return Judged(false, "run", "moving along a slope, it looks again in a minute")
        }
        return Judged(false, "", "moving near the slopes, but not on one")
    }
    /** a position every second for some seconds */
    @SuppressLint("MissingPermission")
    private fun follow(c: Context, secs: Long, shaken: MutableList<Motion.Window>): List<Location> {
        val lm = c.getSystemService(LocationManager::class.java); val out = java.util.Collections.synchronizedList(ArrayList<Location>()); val t = android.os.HandlerThread("look").also { it.start() }; val full = CountDownLatch(15)
        val ear = object : LocationListener { override fun onLocationChanged(l: Location) { out += l; full.countDown() }; override fun onProviderDisabled(p: String) {}; override fun onProviderEnabled(p: String) {}; @Deprecated("older Androids") override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {} }
        val shake = Shake(c, android.os.Handler(t.looper)) { shaken += it }; shake.start(quick = true)
        runCatching { lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, ear, t.looper); full.await(secs, TimeUnit.SECONDS) }; lm.removeUpdates(ear); shake.stop(); t.quitSafely(); return synchronized(out) { ArrayList(out) }
    }
    /** near enough to a lift or slope to begin: 60 m, or as far as the position may be wrong up to 100 m */
    fun close(h: Slopes.Hit?, acc: Double) = h != null && acc < 100 && h.m < max(60.0, min(100.0, acc))
    private fun hm(n: ZonedDateTime) = "%02d:%02d".format(n.hour, n.minute)
    private fun far(m: Double) = if (m < 1000) "${(m / 10).toInt() * 10} m" else "%.1f km".format(m / 1000)
    /** Android didn't let the recording start from the background: one tap on the notification does */
    fun refused(c: Context, what: String = "near a lift or slope") { val p = Days.prefs(c); note(c, "Android didn't let it start in the background, so it asked with a notification"); if (System.currentTimeMillis() - p.getLong("askedAt", 0L) > 20 * 60_000L) { p.edit().putLong("askedAt", System.currentTimeMillis()).apply(); ask(c, what) } }
    /** a position another app asked for: near the slopes, look properly at once (an alarm, so that Android lets it start) */
    fun heard(c: Context, l: Location) {
        val (a, b) = window(pref(c)) ?: return; val n = ZonedDateTime.now(); val m = n.hour * 60 + n.minute; if (m !in a until b) return
        val p = Days.prefs(c); val how = after(c); if (Recorder.running || Days.active(c).isNotEmpty() || how == OVER || System.currentTimeMillis() - p.getLong("lookedAt", 0L) in 0..45_000) return
        val h = Slopes(Slopes.names(l.latitude, l.longitude).mapNotNull { piece(c, it) }).near(l.latitude, l.longitude).firstOrNull()
        val acc = if (l.hasAccuracy()) l.accuracy.toDouble() else 99.0; if (how == HAND) { if (acc < 200 && gone(h)) finished(c, LEFT); return }
        if (close(h, acc)) { p.edit().putBoolean("autoNear", true).apply(); alarm(c, System.currentTimeMillis() + 1500) }
    }
    /** Settings > Test: everything starting and finishing by itself depends on, now; checked holds the answer */
    @Volatile var checked: JSONObject? = null
    @SuppressLint("MissingPermission")
    fun check(c: Context) {
        checked = JSONObject().put("busy", true)
        work.execute {
            val o = JSONObject()
            runCatching {
                val p = Days.prefs(c); val w = window(pref(c)); val n = ZonedDateTime.now(); val m = n.hour * 60 + n.minute
                val am = c.getSystemService(AlarmManager::class.java)
                o.put("on", w != null).put("window", pref(c).substringAfter("off:")).put("inside", w != null && m in w.first until w.second).put("location", Recorder.allowed(c)).put("background", background(c))
                    .put("exact", Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()).put("after", after(c)).put("recording", Recorder.running).put("note", p.getString("autoNote", "") ?: "")
                    .put("leave", p.getString("leave", "") != "0")
                val l = where(c, true)
                if (l != null) {
                    val acc = if (l.hasAccuracy()) l.accuracy.toDouble() else 99.0; val s = Slopes(Slopes.names(l.latitude, l.longitude).mapNotNull { piece(c, it) }); val h = s.near(l.latitude, l.longitude).firstOrNull()
                    o.put("acc", acc).put("kind", h?.kind ?: "").put("name", h?.name ?: "").put("m", h?.m ?: -1.0).put("close", close(h, acc)).put("lines", s.lines.size).put("area", h?.area ?: "")
                }
            }.onFailure { o.put("error", it.message ?: "failed") }
            checked = o
        }
    }
    /** a notification that begins the day with one tap */
    private fun ask(c: Context, what: String) {
        val nm = c.getSystemService(NotificationManager::class.java); nm.createNotificationChannel(NotificationChannel("auto", "Starting by itself", NotificationManager.IMPORTANCE_HIGH))
        val open = PendingIntent.getActivity(c, 8, Intent(c, MainActivity::class.java).setAction(MainActivity.BEGIN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)
        val b = android.app.Notification.Builder(c, "auto").setSmallIcon(R.drawable.ic_stat).setContentTitle("Start recording?").setContentText("You are $what. Tap to start the day.").setContentIntent(open).setAutoCancel(true)
        runCatching { nm.notify(3, b.build()) }
    }

    /** a recent position, else a new one: the network's far from the slopes, GPS near them */
    @SuppressLint("MissingPermission")
    private fun where(c: Context, near: Boolean): Location? {
        val lm = c.getSystemService(LocationManager::class.java); val now = System.currentTimeMillis()
        val fresh = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER).mapNotNull { runCatching { lm.getLastKnownLocation(it) }.getOrNull() }
            .filter { now - it.time < 90_000 && it.accuracy < 40 }.maxByOrNull { it.time }; if (fresh != null) return fresh
        val net = runCatching { lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }.getOrDefault(false); val gps = runCatching { lm.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false)
        val pv = if ((near || !net) && gps) LocationManager.GPS_PROVIDER else if (net) LocationManager.NETWORK_PROVIDER else return null
        var got: Location? = null; val done = CountDownLatch(1)
        if (Build.VERSION.SDK_INT >= 30) { val stop = CancellationSignal(); lm.getCurrentLocation(pv, stop, work) { got = it; done.countDown() }; if (!done.await(30, TimeUnit.SECONDS)) stop.cancel() }
        else {
            val ear = object : LocationListener { override fun onLocationChanged(l: Location) { got = l; done.countDown() }; override fun onProviderDisabled(p: String) {}; override fun onProviderEnabled(p: String) {}; @Deprecated("older Androids") override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {} }
            @Suppress("DEPRECATION") lm.requestSingleUpdate(pv, ear, Looper.getMainLooper()); done.await(35, TimeUnit.SECONDS); lm.removeUpdates(ear)
        }
        return got
    }
    /** a piece of the map: from the phone's copy of Europe, else from the server (kept for a week) */
    fun piece(c: Context, k: String): JSONObject? = runCatching {
        World.piece(c, k)?.let { return@runCatching JSONObject(String(it)) }; if (World.lifts.here(c) && World.inEurope(k)) return@runCatching null
        val f = File(File(c.cacheDir, "auto").also { it.mkdirs() }, "$k.json")
        if (!f.exists() || System.currentTimeMillis() - f.lastModified() > 7 * 86_400_000L) {
            val h = URL(MainActivity.PIECES + k + ".json.gz").openConnection() as HttpURLConnection; h.connectTimeout = 15_000; h.readTimeout = 20_000; h.setRequestProperty("User-Agent", "MoonbaseSki/${Update.version(c)} (Android; github.com/albatrossassistent)")
            try { if (h.responseCode == 404) { f.writeText("{}"); return@runCatching null }; val b = h.inputStream.use { it.readBytes() }; f.writeBytes(if (b.size > 1 && b[0] == 0x1f.toByte() && b[1] == 0x8b.toByte()) GZIPInputStream(ByteArrayInputStream(b)).use { it.readBytes() } else b) } finally { h.disconnect() }
        }
        JSONObject(f.readText())
    }.getOrNull()
    /** for Moonbase Shortcuts: the ski area here, and whether this is a lift or a slope */
    fun here(c: Context, lat: Double, lon: Double, acc: Double): JSONObject {
        val hits = Slopes(Slopes.names(lat, lon).mapNotNull { piece(c, it) }).near(lat, lon); val h = hits.firstOrNull(); val o = JSONObject()
        o.put("area", if (h != null && h.m < 1500) h.area else "").put("on", if (on(h, acc)) h!!.kind else "").put("name", if (on(h, acc)) h!!.name else ""); return o
    }
}

/**
 * A look near the slopes. Android gives an app in the background a new position only every ten minutes or so, which is too few to tell a lift from a
 * car and to begin in time; as a service with a quiet notification, for some seconds, the look gets one every second.
 */
class Looker : android.app.Service() {
    override fun onBind(i: Intent?): android.os.IBinder? = null
    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        val ok = runCatching {
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel("look", "Looking for lifts and slopes", NotificationManager.IMPORTANCE_MIN).apply { description = "Shown for some seconds while the phone looks whether you ski"; setShowBadge(false) })
            val n = android.app.Notification.Builder(this, "look").setSmallIcon(R.drawable.ic_stat).setContentTitle("Looking whether you ski").setOngoing(true).build()
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, n, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION) else startForeground(NOTE, n)
        }.isSuccess
        if (busy) { if (!ok) stopSelf(id); return START_NOT_STICKY }
        val a = applicationContext; val wake = getSystemService(android.os.PowerManager::class.java).newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "ski:look").apply { setReferenceCounted(false); acquire(90_000L) }
        busy = true; Thread { try { runCatching { Auto.look(a) } } finally { busy = false; runCatching { wake.release() }; stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() } }.start()
        return START_NOT_STICKY
    }
    companion object { private const val NOTE = 8; @Volatile private var busy = false }
}

class AutoReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val a = c.applicationContext
        if (i.action == Intent.ACTION_BOOT_COMPLETED || i.action == Intent.ACTION_MY_PACKAGE_REPLACED) { Auto.again(a); return }
        @Suppress("DEPRECATION") val l = if (i.action == Auto.WHERE) i.getParcelableExtra<Location>(LocationManager.KEY_LOCATION_CHANGED) else null
        if (i.action == Auto.WHERE && l == null) return
        if (l == null && Auto.closely(a) && runCatching { a.startForegroundService(Intent(a, Looker::class.java)) }.isSuccess) return
        val done = goAsync(); Thread { try { runCatching { if (l != null) Auto.heard(a, l) else Auto.look(a) } } finally { done.finish() } }.start()
    }
}
