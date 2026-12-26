package io.github.albatrossassistent.ski

import android.content.ComponentName
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.time.LocalDate
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * A rough count of the day while it goes on: speed, runs, lifts, height. It only reads the lines the Recorder has written (analyze.js
 * works out the exact numbers afterwards, with the lifts on the map). A run begins 25 m below the last high point, a lift 25 m above
 * the last low one.
 */
class Today {
    var top = 0.0; private set; var far = 0.0; private set; var runs = 0; private set; var lifts = 0; private set
    var high = Double.NaN; private set; var speed = 0.0; private set; var from = 0.0; private set; var to = 0.0; private set
    private var done = 0.0; private var mark = Double.NaN; private var way = 0; private var h = Double.NaN; private var baro = false
    private var la = Double.NaN; private var lo = Double.NaN; private var at = 0.0
    /** metres down so far, with the run that is going on */
    val drop: Double get() = done + if (way < 0 && !h.isNaN()) max(0.0, mark0 - h) else 0.0
    private var mark0 = Double.NaN                                              // where the run that is going on began
    val going: String get() = if (way < 0) "run" else if (way > 0) "lift" else ""
    var line = ArrayList<DoubleArray>(); private set
    private var step = 15.0

    fun add(l: String) {
        val p = l.trim().split(","); if (p.size < 6 || p[0].startsWith("#")) return
        val t = p[0].toDoubleOrNull() ?: return; val a = p[1].toDoubleOrNull() ?: return; val b = p[2].toDoubleOrNull() ?: return; val acc = p[5].toDoubleOrNull() ?: 99.0
        if (acc > 40 || t <= to) return
        if (from == 0.0) from = t; to = t
        val v = p[4].toDoubleOrNull() ?: 0.0; speed = if (v < 60) v else speed
        if (acc < 20 && v < 60) top = max(top, v)
        if (la.isNaN()) { la = a; lo = b; at = t; line.add(doubleArrayOf(a, b)) } else { val d = meters(la, lo, a, b); if (d > step && d / max(1.0, t - at) < 60) { far += d; la = a; lo = b; at = t; line.add(doubleArrayOf(a, b)) } else if (d > step && t - at > 60) { la = a; lo = b; at = t; if (line.size == 1) line.clear(); line.add(doubleArrayOf(a, b)) } }
        if (line.size > 4000) line = ArrayList(line.filterIndexed { i, _ -> i % 2 == 0 })
        val bar = p.getOrNull(6)?.toDoubleOrNull(); val y = bar ?: p[3].toDoubleOrNull() ?: return
        // the barometer and GPS don't agree on the height: begin again where one takes over from the other
        if (h.isNaN() || (bar != null) != baro) { if (way < 0 && !h.isNaN()) done += max(0.0, mark0 - h); way = 0; h = y; mark = y; mark0 = y; low = y; baro = bar != null } else h += (y - h) * if (baro) .5 else .15
        high = h
        if (way >= 0) mark = max(mark, h); if (way <= 0) low = min(low, h)
        if (way >= 0 && mark - h > 25) { way = -1; runs++; mark0 = mark; low = h } else if (way <= 0 && h - low > 25) { if (way < 0) done += max(0.0, mark0 - low); way = 1; lifts++; mark = h }
    }
    private var low = Double.NaN
    /** at most n points of the way */
    fun way(n: Int): List<DoubleArray> { if (line.size <= n) return line.toList(); val s = (line.size - 1).toDouble() / (n - 1); return (0 until n).map { line[Math.round(it * s).toInt()] } }
    companion object { fun meters(a: Double, b: Double, c: Double, d: Double): Double { val r = Math.PI / 180; return 2 * 6371e3 * asin(sqrt(min(1.0, sin((c - a) * r / 2).pow(2) + cos(a * r) * cos(c * r) * sin((d - b) * r / 2).pow(2)))) } }
}

/** what Moonbase Shortcuts may know: the day that is recorded, or today's when it is finished. It never touches the files */
object Link {
    const val PERM = "io.github.albatrossassistent.permission.SKI"
    private const val APP = "io.github.albatrossassistent.shortcuts"
    private val work = Executors.newSingleThreadExecutor()
    private var file = ""; private var read = 0L; private var today = Today()

    private fun id(c: Context) = Days.active(c).ifEmpty { LocalDate.now().toString() }
    /** reads on from where it stopped the last time; a line still being written waits for the next time */
    @Synchronized private fun day(c: Context): Today? {
        val f: File = Days.track(c, id(c)); if (!f.exists()) return null
        if (f.path != file || f.length() < read) { file = f.path; read = 0; today = Today() }
        RandomAccessFile(f, "r").use { r ->
            while (true) { r.seek(read); val b = ByteArray(1 shl 16); val n = r.read(b); if (n <= 0) break; var e = n; while (e > 0 && b[e - 1] != '\n'.code.toByte()) e--; if (e == 0) break; String(b, 0, e, Charsets.US_ASCII).split('\n').forEach { today.add(it) }; read += e }
        }
        return today
    }
    @Synchronized fun state(c: Context): JSONObject {
        val on = Recorder.running && Days.active(c).isNotEmpty(); val rest = on && Breaks.on(c); val t = day(c)
        val j = JSONObject().put("on", on).put("break", rest).put("since", if (on) Days.prefs(c).getLong("began", 0L) else 0L).put("breakSince", if (rest) Breaks.since(c) else 0L).put("mph", Days.prefs(c).getString("mph", "") == "1").put("ready", Recorder.allowed(c))
        if (t != null && t.to > 0) j.put("day", id(c)).put("top", t.top).put("far", t.far).put("drop", t.drop).put("runs", t.runs).put("lifts", t.lifts).put("secs", t.to - t.from).put("going", if (on && !rest) t.going else "").put("speed", if (on && !rest && System.currentTimeMillis() / 1000.0 - t.to < 15) t.speed else 0.0).put("high", if (t.high.isNaN()) JSONObject.NULL else t.high)
        // a finished day: the exact numbers, once the app has worked them out
        if (!on && t != null) runCatching { val s = JSONObject(File(Days.dir(c), id(c) + ".sum").readText()); if (abs(s.optDouble("end") - t.to) < 120) j.put("top", s.getDouble("max")).put("far", s.getDouble("far")).put("drop", s.getDouble("drop")).put("runs", s.getInt("runs")).put("lifts", s.getInt("lifts")).put("exact", true) }
        return j
    }
    @Synchronized fun track(c: Context): JSONArray = JSONArray(day(c)?.way(500)?.map { JSONArray().put(it[0]).put(it[1]) } ?: emptyList<JSONArray>())

    private var told = ""
    /** says to Moonbase Shortcuts that something is different now; nothing else on the phone can hear it */
    fun tell(c: Context) { val a = c.applicationContext; work.execute { runCatching {
        a.packageManager.getPackageInfo(APP, 0); val s = state(a); val k = listOf("on", "break", "runs", "lifts").joinToString { s.optString(it) } + (s.optDouble("top", 0.0) * 3.6).toInt() + "," + (s.optDouble("drop", 0.0) / 50).toInt()
        if (k != told) { told = k; a.sendBroadcast(Intent().setComponent(ComponentName(APP, "$APP.SkiReceiver")).putExtra("json", s.toString())) } } } }
}

/** only apps with the same signature get in (the permission); call() only */
class LinkProvider : ContentProvider() {
    override fun onCreate() = true
    override fun call(method: String, arg: String?, extras: Bundle?): Bundle {
        val c = context!!.applicationContext; if (context!!.checkCallingOrSelfPermission(Link.PERM) != PackageManager.PERMISSION_GRANTED) throw SecurityException("not allowed")
        val id = android.os.Binder.clearCallingIdentity()
        try { val o = Bundle(); when (method) {
            "state" -> o.putString("json", Link.state(c).toString())
            "track" -> o.putString("json", Link.track(c).toString())
            // only for a day that is going on; beginning one needs the app itself (Android gives it the position only then)
            "pause" -> { if (Recorder.running) Recorder.pause(c, (arg?.toIntOrNull() ?: 0).coerceIn(0, 600)); o.putBoolean("ok", Recorder.running) }
            "go" -> { if (Recorder.running) Recorder.goOn(c); o.putBoolean("ok", Recorder.running) }
            "stop" -> { val on = Recorder.running; if (on) Recorder.stop(c); o.putBoolean("ok", on) }
            // the ski area at a point ("lat,lon,accuracy"), from the map pieces: {area, on: lift, run or "", name}
            "where" -> { val p = (arg ?: "").split(",").mapNotNull { it.trim().toDoubleOrNull() }; if (p.size >= 2 && p[0] in -90.0..90.0 && p[1] in -180.0..180.0) o.putString("json", Auto.here(c, p[0], p[1], p.getOrElse(2) { 30.0 }).toString()) }
        }; return o } finally { android.os.Binder.restoreCallingIdentity(id) }
    }
    override fun query(u: Uri, p: Array<String>?, s: String?, a: Array<String>?, o: String?) = null
    override fun getType(u: Uri): String? = null
    override fun insert(u: Uri, v: ContentValues?): Uri? = null
    override fun delete(u: Uri, s: String?, a: Array<String>?) = 0
    override fun update(u: Uri, v: ContentValues?, s: String?, a: Array<String>?) = 0
}
