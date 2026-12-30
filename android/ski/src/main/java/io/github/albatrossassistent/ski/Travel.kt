package io.github.albatrossassistent.ski

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * Car, bus and train against skiing while a day is recorded: the same as assets/travel.js, which explains how it works. Change both; the
 * tracks in test/ski-tracks hold them together. Pure, for the tests: near(lat, lon) gives the metres to the nearest slope, lift and road
 * or railway (infinite: none close), slopes and roads whether the map knows any at all.
 */
class Travel(var near: ((Double, Double) -> DoubleArray)? = null, var slopes: Boolean = false, var roads: Boolean = false, val moves: HashMap<Long, DoubleArray> = HashMap()) {
    class Span(val a: Double, val b: Double, val sure: Boolean, val open: Boolean = false, val own: Boolean = false)
    private class Bin(val from: Double) { var n = 0; var t = 0.0; var x = 0.0; var y = 0.0; var la = 0.0; var lo = 0.0; var hb = 0.0; var nb = 0; var ha = 0.0; var na = 0; var v = 0.0; var nv = 0; var acc = 0.0; var swing = 0.0; var turn = 0.0; var s0 = 0.0; var s1 = 0.0 }
    private class Sample(val t: Double, val x: Double, val y: Double, val la: Double, val lo: Double, val hb: Double, val ha: Double, val v: Double, val acc: Double, val w: Double, val s: Double, val s0: Double, val s1: Double) { var m: DoubleArray? = null }
    private var eng = BooleanArray(0); private var on = ByteArray(0); private var lift = BooleanArray(0)   // on: 1 on a road, 2 far from everything the map has; lift: going up on one
    private val q = ArrayList<Sample>(); private var bin: Bin? = null
    private var lt = Double.NaN; private var lx = 0.0; private var ly = 0.0; private var kx = 0.0; private var la0 = 0.0; private var lo0 = 0.0; private var head = Double.NaN
    val size get() = q.size
    /** the map's pieces its samples are in */
    fun places(): Set<String> = q.mapNotNullTo(LinkedHashSet()) { if (it.m == null) it else null }.flatMapTo(LinkedHashSet()) { Slopes.names(it.la, it.lo) }

    private fun close() {
        val b = bin ?: return; bin = null; if (b.n == 0) return; val x = b.x / b.n; val y = b.y / b.n; val t = b.t / b.n; val p = q.lastOrNull()
        q += Sample(t, x, y, b.la / b.n, b.lo / b.n, if (b.nb == b.n) b.hb / b.nb else Double.NaN, if (b.na > 0) b.ha / b.na else Double.NaN, if (b.nv > 0) b.v / b.nv else 0.0, b.acc / b.n, b.swing - abs(b.turn),
            if (p == null) 0.0 else p.s + if (t - p.t > 15) 0.0 else hypot(x - p.x, y - p.y), b.s0, b.s1)
    }
    /** a line of the recorder */
    fun add(l: String) {
        val p = l.trim().split(","); if (p.size < 7 || p[0].startsWith("#")) return; fun n(i: Int) = p[i].toDoubleOrNull() ?: Double.NaN
        val t = n(0); val a = n(1); val b = n(2); val acc = n(5); if (!(t > 0) || a.isNaN() || b.isNaN() || !(acc <= 40) || t <= lt) return
        add(t, a, b, n(3), n(4), acc, n(6))
    }
    fun add(t: Double, la: Double, lo: Double, alt: Double, v0: Double, acc: Double, baro: Double) {
        if (kx == 0.0) { la0 = la; lo0 = lo; kx = KY * cos(la * PI / 180) }
        val x = (lo - lo0) * kx; val y = (la - la0) * KY; val dt = if (lt.isNaN()) 0.0 else t - lt; val d = if (lt.isNaN()) 0.0 else hypot(x - lx, y - ly)
        bin?.let { if (t - it.from >= STEP) close() }; val b = bin ?: Bin(t).also { bin = it }
        val v = if (v0 >= 0 && v0 < 60) v0 else if (dt > 0 && dt < 20 && d / dt < 60) d / dt else Double.NaN
        b.n++; b.t += t; b.x += x; b.y += y; b.la += la; b.lo += lo; b.acc += acc; if (!baro.isNaN()) { b.hb += baro; b.nb++ }; if (!alt.isNaN()) { b.ha += alt; b.na++ }; if (!v.isNaN()) { b.v += v; b.nv++; if (v < .5) { if (b.s0 == 0.0) b.s0 = t; b.s1 = t } }
        if (d > 3 && dt < 4) { val h = atan2(x - lx, y - ly) * 180 / PI; if (!head.isNaN()) { val c = ((h - head + 540) % 360) - 180; b.swing += abs(c); b.turn += c }; head = h } else if (dt >= 4) head = Double.NaN
        lt = t; lx = x; ly = y
    }
    /** the motion sensors around a sample: -1 skis, 1 a smooth ride, 0 nobody knows (Motion) */
    private fun moved(t: Double): Int {
        var r = 0.0; var g = 0.0; var n = 0; var k = floor((t - STEP / 2) / 2).toLong() * 2
        while (k <= t + STEP / 2) { moves[k]?.let { r += it[1]; g += it[2]; n++ }; k += 2 }
        return if (n == 0) 0 else if (Motion.lively(r / n, g / n)) -1 else if (Motion.calm(r / n, g / n)) 1 else 0
    }
    private fun engines(): BooleanArray {
        val n = q.size; val on = BooleanArray(n)
        for (w in doubleArrayOf(400.0, 1200.0)) { var i = 0; var hole = 0
            for (k in 1 until n) {
                if (q[k].t - q[k - 1].t > 15) hole = k; if (i < hole) i = hole; while (i < k && q[k].s - q[i + 1].s >= w) i++
                val d = q[k].s - q[i].s; if (d < w || d / (q[k].t - q[i].t) < 6) continue
                val dv = q[i].v * q[i].v - q[k].v * q[k].v; val speed = dv / G2; val need = .012 * d; val b = q[i].hb - q[k].hb + speed; val a = q[i].ha - q[k].ha + speed
                if (if (!b.isNaN()) b < need - 5 - .04 * abs(dv) && !(a > need + 2) else a < need - 15) on.fill(true, i, k + 1)
            } }
        return on
    }
    private fun weigh(): DoubleArray {
        val n = q.size; eng = engines(); on = ByteArray(n); lift = BooleanArray(n); val o = DoubleArray(n); val none = doubleArrayOf(Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY)
        for (k in 0 until n) {
            val c = q[k]; if (c.v < 1.5) continue; val m = c.m ?: (near?.invoke(c.la, c.lo) ?: none).also { c.m = it }; val (s, l, r) = m; val tol = min(c.acc, 20.0) * .4; val road = r < 8 + tol; val slope = s < 45 && !(road && s > r + 12)
            var i = k; while (i > 0 && c.s - q[i].s < 80 && c.t - q[i - 1].t < 60) i--
            val d = c.s - q[i].s; val hb = !q[i].hb.isNaN() && !c.hb.isNaN(); val dh = if (hb) q[i].hb - c.hb else q[i].ha - c.ha; val g = if (d >= 60) dh / d else 0.0; val up = if (c.t > q[i].t) -dh / (c.t - q[i].t) else 0.0
            if (l < 14 + tol && l <= r + 5) { o[k] = -.5; if (up > .5) lift[k] = true; continue }
            if (eng[k] && !road && up >= .45) continue
            on[k] = if (r < 14 + tol && !(s < 12)) 1 else if (s > FAR && r > FAR) 2 else 0
            var e = if (road && !slope) { if (eng[k]) 2.0 else 1.2 } else if (s < 45) -1.2 else if (roads && r <= FAR) { if (r > 60) -.8 else if (r > 14 + tol) -.4 else 0.0 } else if (eng[k]) .8 else 0.0
            if (abs(g) > .17) e -= 2 else if (s < 45 && g > .1) e -= .4
            if (c.v > 4 && c.w + (if (k > 0) q[k - 1].w else 0.0) > 120 && c.acc < 10) e -= .8
            // the sensors only help: they never outweigh the map or steep ground
            if (c.v > 3) when (moved(c.t)) { -1 -> e -= .8; 1 -> if (c.v > 4 && e > 0) e += .4 }
            o[k] = e
        }
        return o
    }
    /** the stretches in a vehicle so far */
    fun spans(): List<Span> {
        bin?.let { if (lt - it.from >= STEP - 1.5) close() }; val o = weigh(); val n = q.size; val toCar = BooleanArray(n); val toSki = BooleanArray(n); val gate = gates(); var c0 = 0.0; var c1 = FIRST; var top = -1e9
        for (k in 0 until n) {
            if (lift[k]) top = q[k].t; val g = k > 0 && gate[k]; val into = (if (g) IN else ONWAY) + if (q[k].t - top < 600) LIFTED else 0.0; val back = if (g) OUT else BACK
            val a = c1 + back < c0; val b = c0 + into < c1; toSki[k] = a; toCar[k] = b
            val x = (if (a) c1 + back else c0) + max(0.0, o[k]); val y = (if (b) c0 + into else c1) + max(0.0, -o[k]); c0 = x; c1 = y
        }
        val out = ArrayList<Span>(); var car = c1 < c0; var to = n - 1
        for (k in n - 1 downTo 0) { val turn = if (car) toCar[k] else toSki[k]; if (turn || k == 0) { if (car) span(o, k, to, n)?.let { out.add(0, it) }; to = k - 1; if (turn) car = !car } }
        return out
    }
    private fun span(o: DoubleArray, from: Int, to: Int, n: Int): Span? {
        var i = from; var j = to; while (i < j && q[i].v < 1.5) i++; while (j > i && q[j].v < 1.5) j--
        val a = q[i].t - STEP / 2; val b = q[j].t + STEP / 2; if (b - a < LONG || q[j].s - q[i].s < 500 || !driven(i, j)) return null
        var s = 0.0; var m = 0; for (k in i..j) if (q[k].v >= 1.5) { s += o[k]; m++ }
        val open = to == n - 1; return Span(edge(o, i, -1), if (open) b else edge(o, j, 1), s >= 25 && s / max(1, m) >= .6, open)
    }
    /** where one may have changed: after 15 seconds of standing or walking, or a hole of more than a minute */
    private fun gates(): BooleanArray {
        val g = BooleanArray(q.size); var slow = 0
        for (k in q.indices) { if (k > 0 && q[k].t - q[k - 1].t > 60) { g[k] = true; slow = 0 }; if (slow >= 3) g[k] = true; slow = if (q[k].v < 2) slow + 1 else if (q[k].v < 4 && slow >= 3) slow else 0 }
        return g
    }
    /** was it driven? Mostly on roads, where the map has them; else mostly by an engine and away from the slopes */
    private fun driven(i: Int, j: Int): Boolean {
        var n = 0; var road = 0; var off = 0; var by = 0
        for (k in i..j) { if (q[k].v < 1.5) continue; n++; when (on[k].toInt()) { 1 -> road++; 2 -> {}; else -> off++ }; if (eng[k]) by++ }
        return if (near != null && roads && road + off > 0) road >= .6 * (road + off) && (road >= 8 || by >= .4 * n) else if (near != null && slopes) by >= .5 * n && off <= .4 * n else by >= .85 * n && q[j].s - q[i].s >= 1500
    }
    /** one gets in and out standing: the second at which a stretch begins and ends at the nearest stop up to a minute away, if nothing on the way there looks like skis */
    private fun edge(o: DoubleArray, k: Int, by: Int): Double {
        var i = k; var p = k + by
        while (p in q.indices && abs(q[p].t - q[k].t) <= 60 && abs(q[p].t - q[i].t) <= 15) { val z = if (by < 0) q[p].s1 else q[p].s0; if (z > 0) return z; if (q[p].v < 1.5) return q[i].t + by * STEP / 2; if (o[p] <= -.8) break; i = p; p += by }
        return q[k].t + by * STEP / 2
    }
    companion object {
        private const val STEP = 5.0; private const val IN = 14.0; private const val ONWAY = 45.0; private const val LIFTED = 12.0; private const val OUT = 5.0; private const val BACK = 16.0; private const val FIRST = 6.0; private const val LONG = 100.0; private const val FAR = 90.0; private const val KY = 111195.0; private const val G2 = 19.62
        /** what somebody corrected by hand goes over the guess: "c" a vehicle, "s" skis; the later one counts */
        fun correct(spans: List<Span>, fixes: List<Triple<Double, Double, String>>): List<Span> {
            var out = spans
            for ((a, b, k) in fixes) { out = out.flatMap { q -> if (q.b <= a || q.a >= b) listOf(q) else listOf(Span(q.a, a, q.sure, false, q.own), Span(b, q.b, q.sure, q.open, q.own)).filter { it.b - it.a > 1 } }; if (k == "c") out = out + Span(a, b, true, false, true) }
            return out.sortedBy { it.a }
        }
    }
}

/**
 * A day's file, read as analyze.js reads it: its parts (#e), what was corrected by hand (#k), and the count (Today) without the time in a
 * vehicle. New lines go to add(); judge() looks for vehicles again and says whether the count has to be made again from the whole file (again()).
 */
class Book {
    var today = Today(); private set
    var travel = Travel(); private set
    /** the slopes one after the other (Ways.kt) */
    var ways = Ways(); private set
    private val fixes = ArrayList<Triple<Double, Double, String>>(); private var done = false; private var last = 0.0
    var spans: List<Travel.Span> = emptyList(); private set
    /** a line came that changes what was counted before it */
    var stale = false; private set
    private fun away(t: Double) = spans.any { t >= it.a && (it.open || t <= it.b) }
    fun add(l: String) {
        if (l.startsWith("#m")) { Motion.read(l)?.let { travel.moves[it[0].toLong()] = it }; return }
        if (l.startsWith("#")) { E.matchEntire(l.trim())?.let { if (last > it.groupValues[1].toDouble()) stale = true; done = true }; K.matchEntire(l.trim())?.let { stale = true }; return }
        val t = l.substringBefore(',').toDoubleOrNull() ?: return; if (t <= last) return
        if (done) { done = false; if (today.to > 0) today.part(true); ways.part(); travel = Travel(travel.near, travel.slopes, travel.roads, travel.moves); kept = kept + spans.map { Travel.Span(it.a, if (it.open) last else it.b, it.sure, false, it.own) } }
        last = t; travel.add(l); if (away(t)) { today.part(); ways.part() } else { today.add(l); ways.add(l) }
    }
    /** the vehicles of the finished parts */
    private var kept: List<Travel.Span> = emptyList()
    /** true: something is different now, count again */
    fun judge(): Boolean {
        val s = Travel.correct(kept.filter { !it.own } + travel.spans(), fixes); val key = { l: List<Travel.Span> -> l.map { it.a.toLong() to if (it.open) -1L else it.b.toLong() } }
        val differs = key(s) != key(spans); spans = s; return differs || stale
    }
    /** in a vehicle now? since when (seconds), else null */
    fun driving(): Double? = spans.lastOrNull()?.takeIf { it.open }?.a
    /** counts the whole file again. known: use these stretches; else they are looked for first */
    fun again(text: String) {
        val near = travel.near; val sl = travel.slopes; val ro = travel.roads; val mo = travel.moves; for (l in text.lineSequence()) if (l.startsWith("#m")) Motion.read(l)?.let { mo[it[0].toLong()] = it }; val parts = parts(text); fixes.clear(); fixes += corrections(text); stale = false; kept = emptyList(); var all = emptyList<Travel.Span>()
        parts.forEachIndexed { i, p -> travel = Travel(near, sl, ro, mo); p.forEach { travel.add(it) }; val s = travel.spans(); if (i < parts.size - 1) kept = kept + s; all = all + s.map { if (i < parts.size - 1) Travel.Span(it.a, it.b, it.sure) else it } }
        spans = Travel.correct(all, fixes); today = Today(); ways = Ways(ways.look); last = 0.0
        parts.forEachIndexed { i, p -> if (i > 0) { today.part(true); ways.part() }; for (l in p) { val t = l.substringBefore(',').toDoubleOrNull() ?: continue; if (t <= last) continue; last = t; if (away(t)) { today.part(); ways.part() } else { today.add(l); ways.add(l) } } }
        done = ended(text)
    }
    companion object {
        private val E = Regex("""#e,(\d+(?:\.\d+)?)"""); private val K = Regex("""#k,(\d+(?:\.\d+)?),(\d+(?:\.\d+)?),([cs])""")
        fun corrections(text: String) = text.lineSequence().filter { it.startsWith("#k") }.mapNotNull { K.matchEntire(it.trim())?.groupValues }.map { Triple(it[1].toDouble(), it[2].toDouble(), it[3]) }.toList()
        /** the lines with positions, part by part, without what was written after a part's end */
        fun parts(text: String): List<List<String>> {
            val out = ArrayList<MutableList<String>>(); var now = ArrayList<String>(); var last = 0.0; var done = false
            for (l in text.lineSequence()) {
                if (l.startsWith("#")) { val e = E.matchEntire(l.trim())?.groupValues?.get(1)?.toDouble() ?: continue; while (now.isNotEmpty() && now.last().substringBefore(',').toDouble() > e) now.removeAt(now.size - 1); last = now.lastOrNull()?.substringBefore(',')?.toDouble() ?: out.lastOrNull()?.last()?.substringBefore(',')?.toDouble() ?: 0.0; done = true; continue }
                if (l.count { it == ',' } < 6) continue; val t = l.substringBefore(',').toDoubleOrNull() ?: continue; if (t <= last) continue
                if (done) { done = false; if (now.isNotEmpty()) { out += now; now = ArrayList() } }; now.add(l); last = t
            }
            if (now.isNotEmpty()) out += now; return out
        }
        private fun ended(text: String): Boolean { var e = false; for (l in text.lineSequence()) if (l.startsWith("#e")) e = true else if (l.count { it == ',' } >= 6) e = false; return e }
    }
}
