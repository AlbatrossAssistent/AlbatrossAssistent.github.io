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
    /** the fastest while skiing: not in the car, not on a lift (Book leaves out the time in a vehicle) */
    val top: Double get() = rides.maxOfOrNull { it.top } ?: 0.0
    var far = 0.0; private set; val runs: Int get() = rides.size; var lifts = 0; private set
    /** seconds between two parts of the day, and in a vehicle: they don't count */
    var away = 0.0; private set; private var fresh = false; private var cut = false; private var partFrom = 0.0; private var partLifts = 0
    /** neither a run nor a lift since the day (or this part of it) began, and by GPS no 60 m up or down either: a barometer can be broken, and a day that was skied is never thrown away */
    val quiet: Boolean get() = lifts == partLifts && rides.none { it.to >= partFrom } && !(gHigh - gLow >= 60)
    private var gps = Double.NaN; private var gLow = Double.NaN; private var gHigh = Double.NaN
    /** what comes next has nothing to do with what was before: another part of the day, or after the car. The way and the height between count for nothing */
    fun part(next: Boolean = false) {
        if (next) { partFrom = to + .1; partLifts = lifts; line.clear(); gps = Double.NaN; gLow = Double.NaN; gHigh = Double.NaN }
        if (fresh || to == 0.0) return; if (way < 0 && !h.isNaN()) { done += max(0.0, mark0 - h); rides.lastOrNull()?.let { it.drop = max(it.drop, it.base + mark0 - h) } }
        way = 0; h = Double.NaN; la = Double.NaN; lo = Double.NaN; sa = Double.NaN; qa = Double.NaN; cand = null; fastAt = 0.0; pre = doubleArrayOf(0.0, 0.0, 0.0, 0.0); preFar = 0.0; preSecs = 0.0; runTop = 0.0; ch = Double.NaN; fresh = true; cut = true
    }
    var high = Double.NaN; private set; var speed = 0.0; private set; var from = 0.0; private set; var to = 0.0; private set
    private var done = 0.0; private var mark = Double.NaN; private var way = 0; private var h = Double.NaN; private var baro = false
    private var la = Double.NaN; private var lo = Double.NaN; private var at = 0.0
    /** the newest position, and since when it stays within 30 m */
    var nowLat = Double.NaN; private set; var nowLon = Double.NaN; private set; var nowAcc = 99.0; private set; var stillFrom = 0.0; private set
    private var sa = Double.NaN; private var so = Double.NaN
    /** since when the position stays within 60 m (a lift queue moves a little), the lowest height of the day, the top speed of this run */
    var slowFrom = 0.0; private set; var dayLow = Double.NaN; private set; var runTop = 0.0; private set
    private var qa = Double.NaN; private var qo = Double.NaN
    /** sudden stops: from 6 m/s or more to standing within 3 s, then still (15 m) for 30 s. Where the last one was */
    var stops = 0; private set; var stopLat = 0.0; private set; var stopLon = 0.0; private set
    private var fastAt = 0.0; private var cand: DoubleArray? = null
    /** metres down so far, with the run that is going on */
    val drop: Double get() = done + if (way < 0 && !h.isNaN()) max(0.0, mark0 - h) else 0.0
    private var mark0 = Double.NaN                                              // where the run that is going on began
    val going: String get() = if (way < 0) "run" else if (way > 0) "lift" else ""
    var line = ArrayList<DoubleArray>(); private set
    /** the runs so far, the newest last. Their length and time only count while moving */
    class Ride(val no: Int, val from: Double) { var to = from; var top = 0.0; var far = 0.0; var secs = 0.0; var drop = 0.0; var base = 0.0; var name = ""; var diff = "" }
    val rides = ArrayList<Ride>()
    val skied: Double get() = rides.sumOf { it.far }
    /** only while skiing: from 2.5 m/s on, so walking to the lift and standing around don't count; not on a lift (analyze.js does the same) */
    val avg: Double get() = if (avgSecs < 1) 0.0 else avgFar / avgSecs
    private var avgFar = 0.0; private var avgSecs = 0.0; private var avgLow = 0.0 to 0.0; private var preFar = 0.0; private var preSecs = 0.0   // avgLow: up to the lowest point, the lift comes after it
    /** what was skied since the last high point (it belongs to a run that is only noticed 25 m below), and this run up to its lowest point (what follows belongs to the lift) */
    private var pre = DoubleArray(4); private var till = DoubleArray(4)
    private fun ride(t: Double, gap: Double, v: Double) {
        if (v < 1 || v >= 60 || gap <= 0) return; val s = min(gap, 5.0); allFar += v * s; allSecs += s
        if (v >= 2.5) { if (way < 0) { avgFar += v * s; avgSecs += s } else { preFar += v * s; preSecs += s } }; if (way < 0) rides.lastOrNull()?.let { it.far += v * s; it.secs += s; it.to = t } else { pre[0] += v * s; pre[1] += s; pre[2] = max(pre[2], v) }
    }
    /** everything skied so far (metres, seconds), and how much of it at the lowest point: a run that goes on after a short climb gets that part too */
    private var allFar = 0.0; private var allSecs = 0.0; private var lowFar = 0.0; private var lowSecs = 0.0
    /** did the way up since the lowest point look like a lift: 0.45 m a second for half a minute (as in analyze.js), or the map says so */
    private var lift = false; private var ct = 0.0; private var ch = Double.NaN
    fun onLift() { if (way > 0) lift = true }
    private fun climb(t: Double) { if (ch.isNaN() || h < ch) { ch = h; ct = t } else if (t - ct >= 30) { if (t - ct < 90 && (h - ch) / (t - ct) >= .45 || t - ct >= 90 && h - ch > 40) lift = true; ch = h; ct = t } }
    private var step = 15.0
    /** the last time somebody skied: after 10 minutes without it the next way down is a new run (analyze.js does the same) */
    private var moved = 0.0
    private fun rested() { if (way < 0) { done += max(0.0, mark0 - h); way = 0; mark = h; mark0 = h; low = h; pre = doubleArrayOf(0.0, 0.0, 0.0, to); preFar = 0.0; preSecs = 0.0; runTop = 0.0 }; cut = true }

    fun add(l: String) {
        val p = l.trim().split(","); if (p.size < 6 || p[0].startsWith("#")) return
        val t = p[0].toDoubleOrNull() ?: return; val a = p[1].toDoubleOrNull() ?: return; val b = p[2].toDoubleOrNull() ?: return; val acc = p[5].toDoubleOrNull() ?: 99.0
        if (acc > 40 || t <= to) return
        if (from == 0.0) from = t; if (fresh) { fresh = false; away += t - to; pre[3] = t; to = 0.0 }; val gap = if (to > 0) t - to else 0.0; to = t
        nowLat = a; nowLon = b; nowAcc = acc; if (sa.isNaN() || meters(sa, so, a, b) > 30) { sa = a; so = b; stillFrom = t }
        if (qa.isNaN() || meters(qa, qo, a, b) > 60) { qa = a; qo = b; slowFrom = t }
        val v0 = p[4].toDoubleOrNull() ?: 0.0
        if (acc < 20 && v0 >= 6 && v0 < 60) fastAt = t
        val c0 = cand
        if (c0 == null) { if (v0 < 1 && fastAt > 0 && t - fastAt <= 3) cand = doubleArrayOf(t, a, b) }
        else if (meters(c0[1], c0[2], a, b) > 15 || v0 > 2) cand = null
        else if (t - c0[0] >= 30) { stops++; stopLat = c0[1]; stopLon = c0[2]; cand = null; fastAt = 0.0 }
        if (acc < 20 && v0 >= 2.5 && v0 < 60) { if (moved > 0 && t - moved >= 600 && !h.isNaN()) rested(); moved = t }
        if (acc < 20 && v0 < 60 && way <= 0) runTop = max(runTop, v0)
        val v = p[4].toDoubleOrNull() ?: 0.0; speed = if (v < 60) v else speed
        if (acc < 20 && v < 60 && way < 0) rides.lastOrNull()?.let { it.top = max(it.top, v) }
        ride(t, gap, if (acc < 20) v else min(v, 25.0))
        if (la.isNaN()) { la = a; lo = b; at = t; line.add(doubleArrayOf(a, b)) } else { val d = meters(la, lo, a, b); if (d > step && d / max(1.0, t - at) < 60) { far += d; la = a; lo = b; at = t; line.add(doubleArrayOf(a, b)) } else if (d > step && t - at > 60) { la = a; lo = b; at = t; if (line.size == 1) line.clear(); line.add(doubleArrayOf(a, b)) } }
        if (line.size > 4000) line = ArrayList(line.filterIndexed { i, _ -> i % 2 == 0 })
        if (acc < 20) p[3].toDoubleOrNull()?.let { gps = if (gps.isNaN()) it else gps + (it - gps) * .1; gLow = if (gLow.isNaN()) gps else min(gLow, gps); gHigh = if (gHigh.isNaN()) gps else max(gHigh, gps) }
        val bar = p.getOrNull(6)?.toDoubleOrNull(); val y = bar ?: p[3].toDoubleOrNull() ?: return
        // the barometer and GPS don't agree on the height: begin again where one takes over from the other
        if (h.isNaN() || (bar != null) != baro) { if (way < 0 && !h.isNaN()) done += max(0.0, mark0 - h); way = 0; h = y; mark = y; mark0 = y; low = y; baro = bar != null } else h += (y - h) * if (baro) .5 else .15
        if (way <= 0 && h <= low) { lift = false; ch = h; ct = t; lowFar = allFar; lowSecs = allSecs } else climb(t)
        high = h; dayLow = if (dayLow.isNaN()) h else min(dayLow, h)
        if (way >= 0 && h >= mark) { mark = h; pre = doubleArrayOf(0.0, 0.0, 0.0, t); preFar = 0.0; preSecs = 0.0 }; if (way <= 0 && h <= low) { low = h; rides.lastOrNull()?.let { if (way < 0) { avgLow = avgFar to avgSecs; till = doubleArrayOf(it.far, it.secs, it.to, it.top); it.drop = it.base + max(0.0, mark0 - h) } } }
        if (way >= 0 && mark - h > 25) { way = -1; avgFar += preFar; avgSecs += preSecs; avgLow = avgFar to avgSecs; mark0 = mark; low = h; val l = rides.lastOrNull()
            // a flat or a short climb on the way down doesn't make a new run, only a lift does
            if (l != null && !lift && !cut) { l.far += allFar - lowFar; l.secs += allSecs - lowSecs; l.top = max(l.top, pre[2]); l.to = t; l.base = l.drop; l.drop += mark - h; till = doubleArrayOf(l.far, l.secs, t, l.top) }
            else { rides += Ride(rides.size + 1, pre[3]).also { it.far = pre[0]; it.secs = pre[1]; it.top = pre[2]; it.to = t; it.drop = mark - h }; till = doubleArrayOf(pre[0], pre[1], t, pre[2]) }; lift = false; cut = false } else if (way <= 0 && h - low > 25) { if (way < 0) { done += max(0.0, mark0 - low); rides.lastOrNull()?.let { it.far = till[0]; it.secs = till[1]; it.to = till[2]; it.top = till[3] }; avgFar = avgLow.first; avgSecs = avgLow.second }; way = 1; preFar = 0.0; preSecs = 0.0; lifts++; pre = doubleArrayOf(0.0, 0.0, 0.0, t); mark = h; runTop = 0.0 }
    }
    private var low = Double.NaN
    /** at most n points of the way */
    fun way(n: Int): List<DoubleArray> { if (line.size <= n) return line.toList(); val s = (line.size - 1).toDouble() / (n - 1); return (0 until n).map { line[Math.round(it * s).toInt()] } }
    companion object { fun meters(a: Double, b: Double, c: Double, d: Double): Double { val r = Math.PI / 180; return 2 * 6371e3 * asin(sqrt(min(1.0, sin((c - a) * r / 2).pow(2) + cos(a * r) * cos(c * r) * sin((d - b) * r / 2).pow(2)))) } }
}

/**
 * Where somebody is now: on a lift, on a slope (diff: its difficulty) or at a hut (diff: restaurant, hut...). Pure, for the tests. A
 * change counts once it is seen twice in a row, so that the edge of a slope doesn't go on and off.
 */
class Spot {
    var now: JSONObject? = null; private set
    private var was = ""; private var seen = ""
    fun clear() { now = null; was = ""; seen = "" }
    /** going: "lift" or "run", from the height; still: seconds within 30 m. True when it changed */
    fun take(s: Slopes, lat: Double, lon: Double, acc: Double, going: String, still: Double): Boolean {
        if (acc >= 60) return false
        val hits = s.near(lat, lon); val lift = hits.find { it.kind == "lift" && Auto.on(it, acc) }; val run = hits.find { it.kind == "run" && it.m < max(30.0, min(45.0, acc + 15)) }
        val hut = s.hut(lat, lon)?.takeIf { still >= 60 && it.m < max(25.0, min(45.0, acc)) }
        val h = hut ?: if (lift != null && run != null) (if (going == "run") run else if (going == "lift") lift else if (run.m < lift.m) run else lift) else lift ?: run
        val k = if (h == null) "" else h.kind + "|" + h.name + "|" + h.diff
        if (k == was) { seen = k; return false }
        if (k != seen) { seen = k; return false }
        was = k; now = h?.let { JSONObject().put("kind", it.kind).put("name", it.name).put("diff", it.diff).put("id", it.id) }; return true
    }
}

/** the slopes skied on this phone ever (their map ids), for "a slope I have never skied" */
object Skied {
    private var ids: HashSet<String>? = null
    /** true when it is new */
    @Synchronized fun add(c: Context, id: String): Boolean {
        val f = File(c.filesDir, "skied.txt"); val s = ids ?: HashSet(runCatching { f.readLines() }.getOrDefault(emptyList())).also { ids = it }
        if (!s.add(id)) return false; runCatching { f.appendText(id + "\n") }; return true
    }
}

/** what Moonbase Shortcuts may know: the day that is recorded, or today's when it is finished. It never touches the files */
object Link {
    const val PERM = "io.github.albatrossassistent.permission.SKI"
    private const val APP = "io.github.albatrossassistent.shortcuts"
    private val work = Executors.newSingleThreadExecutor()
    private var file = ""; private var read = 0L; private var book = Book(); private val today get() = book.today
    private val spot = Spot(); private var slopes: Pair<String, Slopes>? = null

    private fun id(c: Context) = Days.active(c).ifEmpty { LocalDate.now().toString() }
    /** reads on from where it stopped the last time; a line still being written waits for the next time */
    @Synchronized private fun day(c: Context): Today? {
        val f: File = Days.track(c, id(c)); if (!f.exists()) return null
        if (f.path != file || f.length() < read) { file = f.path; read = 0; book = Book().also { it.travel.near = ::near; it.ways.look = ::around }; names.clear(); spot.clear(); stopsSeen = 0; falls = 0; waitLift = "" }
        RandomAccessFile(f, "r").use { r ->
            while (true) { r.seek(read); val b = ByteArray(1 shl 16); val n = r.read(b); if (n <= 0) break; var e = n; while (e > 0 && b[e - 1] != '\n'.code.toByte()) e--; if (e == 0) break; String(b, 0, e, Charsets.US_ASCII).split('\n').forEach { book.add(it) }; read += e }
        }
        return today
    }
    @Synchronized fun state(c: Context): JSONObject {
        val on = Recorder.running && Days.active(c).isNotEmpty(); val rest = on && Breaks.on(c); val t = day(c)
        val j = JSONObject().put("on", on).put("break", rest).put("since", if (on) Days.prefs(c).getLong("began", 0L) else 0L).put("breakSince", if (rest) Breaks.since(c) else 0L).put("mph", Days.prefs(c).getString("mph", "") == "1").put("ready", Recorder.allowed(c))
        if (t != null && t.to > 0) j.put("day", id(c)).put("top", t.top).put("far", t.far).put("drop", t.drop).put("runs", t.runs).put("lifts", t.lifts).put("secs", t.to - t.from - t.away).put("going", if (on && !rest) t.going else "").put("speed", if (on && !rest && System.currentTimeMillis() / 1000.0 - t.to < 15) t.speed else 0.0).put("high", if (t.high.isNaN()) JSONObject.NULL else t.high)
        if (on && !rest && t != null && t.stillFrom > 0) {
            val nowS = System.currentTimeMillis() / 1000.0; j.put("still", max(0.0, nowS - t.stillFrom)); spot.now?.let { j.put("at", it) }
            j.put("wait", if (waitLift.isNotEmpty()) max(0.0, nowS - t.slowFrom) else 0.0).put("waitLift", waitLift).put("runTop", t.runTop).put("falls", falls)
            // minutes down to the lowest point of the day at about 100 m a minute, and the time of day you would be there
            val down = if (t.high.isNaN() || t.dayLow.isNaN()) 0 else max(0, ((t.high - t.dayLow) / 100).toInt()); val n = java.time.LocalTime.now()
            j.put("down", down).put("eta", n.hour * 60 + n.minute + down)
        }
        // a finished day: the exact numbers, once the app has worked them out
        if (!on && t != null) runCatching { val s = JSONObject(File(Days.dir(c), id(c) + ".sum").readText()); if (abs(s.optDouble("end") - t.to) < 120) j.put("top", s.getDouble("max")).put("far", s.getDouble("far")).put("drop", s.getDouble("drop")).put("runs", s.getInt("runs")).put("lifts", s.getInt("lifts")).put("exact", true) }
        return j
    }
    /** what the screen shows when the phone is taken out (Front.kt): the day, the slope somebody is on now ("now") and the last slopes, the newest first */
    @Synchronized fun board(c: Context): JSONObject {
        val j = state(c); val t = day(c); if (t == null) return j.put("doing", "No runs yet today")
        val live = j.optBoolean("on") && !j.optBoolean("break"); val at = spot.now?.takeIf { live && it.optString("kind") != "run" }; val n = at?.optString("name").orEmpty()
        val w = ways(); val known = pieces.values.any { s -> s!!.lines.any { it.kind == "run" } }; val here = w.now(); val drives = book.driving() != null
        if (!j.optBoolean("exact")) j.put("runs", t.rides.size); j.put("avg", t.avg).put("skied", t.skied).put("slopes", JSONArray().also { a -> w.list().takeLast(5).reversed().forEach { r -> a.put(slope(r, known).put("from", r.from).put("top", r.top).put("far", r.far)) } })
        // on a lift: its name. A lift over a slope is only one while nobody skis on that slope
        val lift = at?.optString("kind") == "lift" && (here == null || t.going == "lift"); if (live && !drives && here != null && !lift && at?.optString("kind") != "hut") j.put("now", slope(here, known))
        return j.put("doing", if (j.optBoolean("break")) "Taking a break" else if (n.isNotEmpty() && (lift || at?.optString("kind") == "hut")) (if (lift) "On $n" else n) else if (drives) "In a car, bus or train" else if (j.has("now")) j.getJSONObject("now").getString("title") else if (t.going == "lift") "On a lift" else if (t.going == "run") "Skiing" else "Your day on skis")
    }
    private fun slope(w: Ways.Way, known: Boolean) = JSONObject().put("no", w.no).put("title", Ways.title(w, known)).put("diff", if (w.off) "" else w.diff)
    @Synchronized fun track(c: Context): JSONArray = JSONArray(day(c)?.way(500)?.map { JSONArray().put(it[0]).put(it[1]) } ?: emptyList<JSONArray>())

    /** what somebody is on now, from the map pieces around them (in the world map, or downloaded once) */
    private fun look(c: Context) {
        if (!Recorder.running || Breaks.on(c)) return; val t = day(c) ?: return; val now = System.currentTimeMillis() / 1000.0
        if (t.nowLat.isNaN() || now - t.to > 120) return
        judge(c); val names = Slopes.names(t.nowLat, t.nowLon); val k = names.joinToString()
        val s = slopes?.takeIf { it.first == k }?.second ?: names.mapNotNull { Auto.piece(c, it) }.let { p -> Slopes(p).also { if (p.size == names.size) slopes = k to it } }
        if (t.nowAcc < 60) far = if (s.lines.isEmpty()) null else (s.near(t.nowLat, t.nowLon).minOfOrNull { it.m } ?: Double.MAX_VALUE) to System.currentTimeMillis()
        synchronized(this) {
            if (spot.now?.optString("kind") == "lift") t.onLift()
            if (spot.take(s, t.nowLat, t.nowLon, t.nowAcc, t.going, now - t.stillFrom)) spot.now?.let { o ->
                if (o.optString("kind") == "lift" && !t.high.isNaN()) o.put("h0", t.high)
                if (o.optString("kind") == "run" && t.going == "run") t.rides.lastOrNull()?.let { r -> if (r.name.isEmpty()) { r.name = o.optString("name"); r.diff = o.optString("diff"); this.names += Ride(now, r.name, r.diff) } }
                if (o.optString("kind") == "run" && o.optString("id").isNotEmpty()) o.put("new", Skied.add(c, o.optString("id")))
            }
            // waiting at the bottom of a lift, standing near it; a sudden stop away from lifts and huts counts as a fall
            val b = s.bottom(t.nowLat, t.nowLon); waitLift = if (b != null && b.second < 80 && t.going != "lift" && spot.now?.optString("kind") != "lift") b.first.ifEmpty { "a lift" } else ""
            if (t.stops > stopsSeen) { stopsSeen = t.stops; val q = s.bottom(t.stopLat, t.stopLon); val h = s.hut(t.stopLat, t.stopLon); if ((q == null || q.second > 80) && (h == null || h.m > 40)) falls++ }
        }
    }
    // ---------- car, bus and train (Travel.kt) ----------
    private class Ride(val t: Double, val name: String, val diff: String)
    /** the slopes' names of the runs: when the day is counted again they are put back */
    private val names = ArrayList<Ride>()
    private val pieces = LinkedHashMap<String, Slopes?>(); private val seen = HashMap<Long, DoubleArray>()
    /** metres to the nearest slope, lift and road, from the pieces that are here already (judge() loads them) */
    private fun near(lat: Double, lon: Double): DoubleArray = seen.getOrPut(Math.round(lat * 1e5) * 100_000_000L + Math.round(lon * 1e5)) {
        val o = DoubleArray(3) { Double.POSITIVE_INFINITY }; for (n in Slopes.names(lat, lon)) pieces[n]?.close(lat, lon)?.forEachIndexed { i, d -> o[i] = min(o[i], d) }; o }
    private val tried = HashSet<String>()
    private fun around(lat: Double, lon: Double): List<Ways.Near> = Slopes.names(lat, lon).flatMap { pieces[it]?.around(lat, lon) ?: emptyList() }
    /** the slopes so far, and the one now: only where the map was looked for already (judge()) */
    private fun ways(): Ways = book.ways.also { w -> w.run { a, b -> Slopes.names(a, b).all { it in pieces || it in tried } } }
    /** looks where somebody was driven, and counts the day again when that changes it. Only on work's thread: it may load a piece of the map */
    private fun judge(c: Context) {
        val want = synchronized(this) { day(c) ?: return; book.travel.places() }.filter { it !in pieces }; if (want.isNotEmpty()) { val got = want.map { it to Auto.piece(c, it)?.let { p -> Slopes(listOf(p)) } }; synchronized(this) { var more = false; got.forEach { (k, s) -> if (s != null) { pieces[k] = s; if (tried.remove(k)) more = true } else tried += k }; if (more) book.ways.again(); seen.clear(); if (pieces.size > 12) pieces.keys.first().let { pieces.remove(it); tried += it } } }
        synchronized(this) {
            book.travel.slopes = pieces.values.any { s -> s!!.lines.any { it.kind == "run" } }; book.travel.roads = pieces.values.any { it!!.knowsRoads }
            if (!book.judge()) return
            val b = File(file).readBytes(); var e = b.size; while (e > 0 && b[e - 1] != '\n'.code.toByte()) e--; book.again(String(b, 0, e, Charsets.US_ASCII)); read = e.toLong()
            for (n in names) today.rides.lastOrNull { n.t >= it.from - 30 && n.t <= it.to + 60 }?.let { if (it.name.isEmpty()) { it.name = n.name; it.diff = n.diff } }; stopsSeen = min(stopsSeen, today.stops)
        }
    }
    /** in a car, bus or train now: since when (seconds), else null */
    @Synchronized fun driving(): Double? = book.driving()
    /** the fastest on skis so far; nothing skied and no lift since this part began? */
    @Synchronized fun top(c: Context): Double = day(c)?.top ?: 0.0
    @Synchronized fun quiet(c: Context): Boolean = day(c)?.quiet ?: true
    private var waitLift = ""; private var stopsSeen = 0; private var falls = 0
    @Volatile private var far: Pair<Double, Long>? = null
    /** metres from the nearest lift or slope, a moment ago; null when the map doesn't know */
    fun slopeDistance(): Double? = far?.takeIf { System.currentTimeMillis() - it.second < 90_000 }?.first
    /** on a lift now: the map says so, or the height goes up */
    fun riding(): Boolean = synchronized(this) { spot.now?.optString("kind") == "lift" } || today.going == "lift"
    /** Settings > Test: a made-up event for Moonbase Shortcuts; the shortcuts that wait for it run now. False when Shortcuts isn't there */
    fun test(c: Context, event: String): Boolean = runCatching {
        c.packageManager.getPackageInfo(APP, 0); c.sendBroadcast(Intent().setComponent(ComponentName(APP, "$APP.SkiReceiver")).putExtra("test", JSONObject(event).toString())); true }.getOrDefault(false)
    private var told = ""
    /** says to Moonbase Shortcuts that something is different now; nothing else on the phone can hear it */
    fun tell(c: Context) { val a = c.applicationContext; work.execute { runCatching {
        if (!Recorder.running) judge(a) else look(a); a.packageManager.getPackageInfo(APP, 0); val s = state(a); val k = listOf("on", "break", "runs", "lifts").joinToString { s.optString(it) } + (s.optDouble("top", 0.0) * 3.6).toInt() + "," + (s.optDouble("drop", 0.0) / 50).toInt() + "," + s.optJSONObject("at") + "," + min(600, (s.optDouble("still", 0.0) / 60).toInt()) + "," + min(600, (s.optDouble("wait", 0.0) / 60).toInt()) + "," + (s.optDouble("runTop", 0.0) * 3.6).toInt() + "," + s.optInt("eta") + "," + s.optInt("falls")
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
