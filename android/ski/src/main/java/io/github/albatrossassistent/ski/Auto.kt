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

/** The lifts and pistes of the map pieces around a point, enough to tell whether somebody is on one. Pure, for the tests. */
class Slopes(pieces: List<JSONObject>) {
    class Line(val kind: String, val name: String, val area: String, val g: List<DoubleArray>, val diff: String = "", val id: String = "")
    class Hit(val kind: String, val name: String, val area: String, val m: Double, val diff: String = "", val id: String = "")
    val lines = ArrayList<Line>()
    /** restaurants and huts: an outline or one point */
    val huts = ArrayList<Line>()
    init {
        val seen = HashSet<String>()
        for (p in pieces) {
            p.optJSONArray("l")?.let { a -> for (i in 0 until a.length()) { val r = a.optJSONArray(i) ?: continue; if (seen.add("l" + r.opt(0) + r.opt(5))) line(r.optJSONArray(5))?.let { lines += Line("lift", r.optString(2), r.optString(4), it, "", "l" + r.opt(0)) } } }
            p.optJSONArray("r")?.let { a -> for (i in 0 until a.length()) { val r = a.optJSONArray(i) ?: continue; if (seen.add("r" + r.opt(0) + r.opt(5))) line(r.optJSONArray(5))?.let { lines += Line("run", r.optString(1).ifEmpty { r.optString(2) }, "", it, r.optString(3), "r" + r.opt(0)) } } }
            p.optJSONArray("p")?.let { a -> for (i in 0 until a.length()) { val r = a.optJSONArray(i) ?: continue; if (seen.add("p" + r.opt(0))) line(r.optJSONArray(3), 2)?.let { huts += Line(r.optString(2), r.optString(1), "", it) } } }
        }
    }
    private fun line(q: JSONArray?, least: Int = 4): List<DoubleArray>? { if (q == null || q.length() < least) return null; var a = 0L; var b = 0L; val g = ArrayList<DoubleArray>(); var i = 0; while (i + 1 < q.length()) { a += q.optLong(i); b += q.optLong(i + 1); g += doubleArrayOf(a / 1e5, b / 1e5); i += 2 }; return g }
    /** the nearest lift and the nearest piste, metres from the point; the ski area: that of the nearest lift within 3 km */
    fun near(lat: Double, lon: Double): List<Hit> {
        val ky = 111195.0; val kx = ky * cos(Math.toRadians(lat)); var lift: Hit? = null; var run: Hit? = null; var area = ""; var ad = 3000.0
        for (l in lines) {
            var best = Double.MAX_VALUE
            for (k in 1 until l.g.size) {
                val ax = (l.g[k - 1][1] - lon) * kx; val ay = (l.g[k - 1][0] - lat) * ky; val bx = (l.g[k][1] - lon) * kx; val by = (l.g[k][0] - lat) * ky
                val dx = bx - ax; val dy = by - ay; val n = dx * dx + dy * dy; val t = if (n > 0) max(0.0, min(1.0, -(ax * dx + ay * dy) / n)) else 0.0
                best = min(best, hypot(ax + dx * t, ay + dy * t))
            }
            if (l.kind == "lift") { if (best < (lift?.m ?: Double.MAX_VALUE)) lift = Hit("lift", l.name, l.area, best, "", l.id); if (l.area.isNotEmpty() && best < ad) { ad = best; area = l.area } }
            else if (best < (run?.m ?: Double.MAX_VALUE)) run = Hit("run", l.name, "", best, l.diff, l.id)
        }
        return listOfNotNull(lift, run).map { Hit(it.kind, it.name, area, it.m, it.diff, it.id) }.sortedBy { it.m }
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
 * a lift or a piste (within 60 m) the day's recording begins; positions other apps ask for make it look at once. Once a day at most, and not on a day that was
 * recorded already. Android lets it start only with the location allowed all the time.
 */
object Auto {
    private val TIME = Regex("""(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})""")
    private val work = Executors.newSingleThreadExecutor()
    /** the window in minutes of the day, or null */
    fun window(s: String): Pair<Int, Int>? = TIME.matchEntire(s)?.groupValues?.let { g -> val a = g[1].toInt() * 60 + g[2].toInt(); val b = g[3].toInt() * 60 + g[4].toInt(); if (a < b && b <= 24 * 60 && g[2].toInt() < 60 && g[4].toInt() < 60) a to b else null }
    /** when to look the next time: soon within the window (sooner near slopes), else when it opens */
    fun next(s: String, now: ZonedDateTime, near: Boolean): ZonedDateTime? {
        val (a, b) = window(s) ?: return null; val m = now.hour * 60 + now.minute; val day = now.toLocalDate().atStartOfDay(now.zone)
        return when { m < a -> day.plusMinutes(a.toLong()); m < b -> now.plusMinutes(if (near) 2 else 10); else -> day.plusDays(1).plusMinutes(a.toLong()) }
    }
    /** on a lift or piste: closer than the position is sure, and never further than 40 m */
    fun on(h: Slopes.Hit?, acc: Double) = h != null && acc < 60 && h.m < max(20.0, min(40.0, acc))

    fun background(c: Context) = Build.VERSION.SDK_INT < 29 || c.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED
    /** on from 08:00 to 17:00 until it is set otherwise */
    private fun pref(c: Context) = (Days.prefs(c).getString("auto", "") ?: "").ifEmpty { "08:00-17:00" }
    private fun pi(c: Context) = PendingIntent.getBroadcast(c, 7, Intent(c, AutoReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    fun json(c: Context): JSONObject = JSONObject().put("on", window(pref(c)) != null).put("background", background(c)).put("note", Days.prefs(c).getString("autoNote", "") ?: "")

    /** sets the next look, or none when it is off; between the times it also hears the positions other apps ask for */
    fun schedule(c: Context, near: Boolean = false) {
        val am = c.getSystemService(AlarmManager::class.java); val t = next(pref(c), ZonedDateTime.now(), near)
        listen(c, t != null && window(pref(c))!!.let { (a, b) -> val n = ZonedDateTime.now(); (n.hour * 60 + n.minute) in a until b })
        if (t == null) { am.cancel(pi(c)); return }
        alarm(c, t.toInstant().toEpochMilli())
    }
    // an exact alarm also lets Android start the recording from the background
    private fun alarm(c: Context, at: Long) { val am = c.getSystemService(AlarmManager::class.java); if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi(c)) else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi(c)) }
    const val WHERE = "io.github.albatrossassistent.ski.WHERE"
    @SuppressLint("MissingPermission")
    private fun listen(c: Context, on: Boolean) {
        val lm = c.getSystemService(LocationManager::class.java)
        val pi = PendingIntent.getBroadcast(c, 9, Intent(c, AutoReceiver::class.java).setAction(WHERE), PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0))
        runCatching { if (on && Recorder.allowed(c) && background(c)) lm.requestLocationUpdates(LocationManager.PASSIVE_PROVIDER, 60_000L, 50f, pi) else lm.removeUpdates(pi) }
    }
    private fun note(c: Context, s: String) { Days.prefs(c).edit().putString("autoNote", s).apply() }

    /** one look: on the receiver's own thread, within its time */
    fun look(c: Context) {
        var near = false
        try {
            val today = LocalDate.now().toString(); val p = Days.prefs(c)
            val (a, b) = window(pref(c)) ?: return; val n = ZonedDateTime.now(); val m = n.hour * 60 + n.minute; if (m !in a until b) return
            if (Recorder.running || Days.active(c).isNotEmpty() || Days.track(c, today).exists() || p.getString("autoDay", "") == today) return
            if (!Recorder.allowed(c) || !background(c)) { note(c, "Needs the location allowed all the time"); return }
            val l = where(c, p.getBoolean("autoNear", false)) ?: run { note(c, "Looked at ${hm(n)}: the phone didn't know where it is"); return }
            val acc = if (l.hasAccuracy()) l.accuracy.toDouble() else 99.0
            val h = Slopes(Slopes.names(l.latitude, l.longitude).mapNotNull { piece(c, it) }).near(l.latitude, l.longitude).firstOrNull()
            near = h != null && h.m < 3000; p.edit().putBoolean("autoNear", near).apply()
            if (!close(h, acc)) { note(c, "Looked at ${hm(n)}: " + if (h == null) "no lifts or pistes nearby" else "${far(h.m)} to the nearest lift or piste"); return }
            p.edit().putString("autoDay", today).apply()
            val what = (if (h!!.kind == "lift") "at " else "at the piste ") + h.name.ifEmpty { if (h.kind == "lift") "a lift" else "" }.trim()
            try { Recorder.start(c, true); note(c, "Started by itself " + what.trim() + " at " + hm(n)) }
            catch (e: Exception) { refused(c, what) }                                    // Android didn't let it: a tap does
        } finally { schedule(c, near) }
    }
    /** near enough to a lift or piste to begin: 60 m, or as far as the position may be wrong up to 100 m */
    fun close(h: Slopes.Hit?, acc: Double) = h != null && acc < 100 && h.m < max(60.0, min(100.0, acc))
    private fun hm(n: ZonedDateTime) = "%02d:%02d".format(n.hour, n.minute)
    private fun far(m: Double) = if (m < 1000) "${(m / 10).toInt() * 10} m" else "%.1f km".format(m / 1000)
    /** Android didn't let the recording start from the background: one tap on the notification does */
    fun refused(c: Context, what: String = "near a lift or piste") { Days.prefs(c).edit().remove("autoDay").apply(); note(c, "Android didn't let it start in the background, so it asked with a notification"); ask(c, what) }
    /** a position another app asked for: near the slopes, look properly at once (an alarm, so that Android lets it start) */
    fun heard(c: Context, l: Location) {
        val (a, b) = window(pref(c)) ?: return; val n = ZonedDateTime.now(); val m = n.hour * 60 + n.minute; if (m !in a until b) return
        val p = Days.prefs(c); if (Recorder.running || Days.active(c).isNotEmpty() || Days.track(c, LocalDate.now().toString()).exists() || p.getString("autoDay", "") == LocalDate.now().toString()) return
        val h = Slopes(Slopes.names(l.latitude, l.longitude).mapNotNull { piece(c, it) }).near(l.latitude, l.longitude).firstOrNull()
        if (close(h, if (l.hasAccuracy()) l.accuracy.toDouble() else 99.0)) { p.edit().putBoolean("autoNear", true).apply(); alarm(c, System.currentTimeMillis() + 1500) }
    }
    /** Settings > Test: everything starting and finishing by itself depends on, now; checked holds the answer */
    @Volatile var checked: JSONObject? = null
    @SuppressLint("MissingPermission")
    fun check(c: Context) {
        checked = JSONObject().put("busy", true)
        work.execute {
            val o = JSONObject()
            runCatching {
                val p = Days.prefs(c); val today = LocalDate.now().toString(); val w = window(pref(c)); val n = ZonedDateTime.now(); val m = n.hour * 60 + n.minute
                val am = c.getSystemService(AlarmManager::class.java)
                o.put("on", w != null).put("window", pref(c).substringAfter("off:")).put("inside", w != null && m in w.first until w.second).put("location", Recorder.allowed(c)).put("background", background(c))
                    .put("exact", Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()).put("done", Days.track(c, today).exists() || p.getString("autoDay", "") == today).put("recording", Recorder.running).put("note", p.getString("autoNote", "") ?: "")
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
        if (Build.VERSION.SDK_INT >= 30) { val stop = CancellationSignal(); lm.getCurrentLocation(pv, stop, work) { got = it; done.countDown() }; if (!done.await(35, TimeUnit.SECONDS)) stop.cancel() }
        else {
            val ear = object : LocationListener { override fun onLocationChanged(l: Location) { got = l; done.countDown() }; override fun onProviderDisabled(p: String) {}; override fun onProviderEnabled(p: String) {}; @Deprecated("older Androids") override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {} }
            @Suppress("DEPRECATION") lm.requestSingleUpdate(pv, ear, Looper.getMainLooper()); done.await(35, TimeUnit.SECONDS); lm.removeUpdates(ear)
        }
        return got
    }
    /** a piece of the map: from the phone's copy of the world, else from the server (kept for a week) */
    fun piece(c: Context, k: String): JSONObject? = runCatching {
        if (World.lifts.here(c)) return@runCatching World.lifts.get(c, k)?.let { JSONObject(String(it)) }
        val f = File(File(c.cacheDir, "auto").also { it.mkdirs() }, "$k.json")
        if (!f.exists() || System.currentTimeMillis() - f.lastModified() > 7 * 86_400_000L) {
            val h = URL(MainActivity.PIECES + k + ".json.gz").openConnection() as HttpURLConnection; h.connectTimeout = 15_000; h.readTimeout = 20_000; h.setRequestProperty("User-Agent", "MoonbaseSki/${Update.version(c)} (Android; github.com/albatrossassistent)")
            try { if (h.responseCode == 404) { f.writeText("{}"); return@runCatching null }; val b = h.inputStream.use { it.readBytes() }; f.writeBytes(if (b.size > 1 && b[0] == 0x1f.toByte() && b[1] == 0x8b.toByte()) GZIPInputStream(ByteArrayInputStream(b)).use { it.readBytes() } else b) } finally { h.disconnect() }
        }
        JSONObject(f.readText())
    }.getOrNull()
    /** for Moonbase Shortcuts: the ski area here, and whether this is a lift or a piste */
    fun here(c: Context, lat: Double, lon: Double, acc: Double): JSONObject {
        val hits = Slopes(Slopes.names(lat, lon).mapNotNull { piece(c, it) }).near(lat, lon); val h = hits.firstOrNull(); val o = JSONObject()
        o.put("area", if (h != null && h.m < 1500) h.area else "").put("on", if (on(h, acc)) h!!.kind else "").put("name", if (on(h, acc)) h!!.name else ""); return o
    }
}

class AutoReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val a = c.applicationContext
        if (i.action == Intent.ACTION_BOOT_COMPLETED || i.action == Intent.ACTION_MY_PACKAGE_REPLACED) { Auto.schedule(a); return }
        @Suppress("DEPRECATION") val l = if (i.action == Auto.WHERE) i.getParcelableExtra<Location>(LocationManager.KEY_LOCATION_CHANGED) else null
        if (i.action == Auto.WHERE && l == null) return
        val done = goAsync(); Thread { try { runCatching { if (l != null) Auto.heard(a, l) else Auto.look(a) } } finally { done.finish() } }.start()
    }
}
