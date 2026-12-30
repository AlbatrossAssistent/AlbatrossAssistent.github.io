package io.github.albatrossassistent.ski

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * Which slopes somebody skied, one after the other, while a day is recorded: the same as assets/ways.js, which explains how it works. Change
 * both; test/ski-ways.js holds them together. Pure, for the tests: look gives the slopes and lifts of the map within 70 m of a point.
 */
class Ways(var look: ((Double, Double) -> List<Near>)? = null) {
    /** a slope as the map has it: its number, its name (the first of several), every word it is known by. kind: slope, lift, off or up */
    class Slope(val kind: String, var no: String, var name: String, val diff: String, val words: HashSet<String>, val key: String) { fun copy() = Slope(kind, no, name, diff, HashSet(words), key) }
    class Near(val s: Slope, val d: Double)
    /** a slope that was skied. off: away from the slopes of the map */
    class Way(val no: String, val name: String, val diff: String, val off: Boolean, val from: Double, val to: Double, val far: Double, val top: Double)
    private class Sample(val t: Double, val la: Double, val lo: Double, val acc: Double, val v: Double, val h: Double, val cut: Boolean, val jump: Boolean) { var s: Slope? = null }
    private class Score(val v: Double, val from: Int, val s: Slope)
    private val q = ArrayList<Sample>(); private var done = 0; private var cur: Slope? = null; private var at = -1; private var free = 0.0; private var score = LinkedHashMap<String, Score>()
    private var rising = false; private var top = 0; private var cut = false; private var baro = false

    private fun metres(a: Sample, b: Sample) = hypot((a.la - b.la) * KY, (a.lo - b.lo) * KY * cos(b.la * PI / 180))
    /** what comes next has nothing to do with what was before: another part of the day, or after the car */
    fun part() { cut = true }
    /** a line of the recorder */
    fun add(l: String) {
        val p = l.trim().split(","); if (p.size < 7 || p[0].startsWith("#")) return; fun n(i: Int) = p[i].toDoubleOrNull() ?: Double.NaN
        val t = n(0); val la = n(1); val lo = n(2); val acc = n(5); if (!(t > 0) || la.isNaN() || lo.isNaN() || !(acc <= 40)) return
        val z = q.lastOrNull(); if (z != null && t <= z.t) return
        val b = !n(6).isNaN(); val y = if (b) n(6) else n(3); val fresh = cut || z == null || t - z.t >= BREAK || t - z.t >= 20 && b == baro && y - z.h >= if (b) 20 else 40; cut = false; val dt = if (z == null) 0.0 else t - z.t
        val v = if (n(4) >= 0 && n(4) < 60) n(4) else if (!fresh && dt > 0 && dt < 20) min(60.0, hypot((la - z!!.la) * KY, (lo - z.lo) * KY * cos(z.la * PI / 180)) / dt) else 0.0
        val h = if (fresh) Double.NaN else z!!.h; val jump = !y.isNaN() && !fresh && (b != baro || abs(y - h) > 60 && dt < 20)
        q += Sample(t, la, lo, acc, v, if (y.isNaN()) h else if (h.isNaN() || jump) y else h + (y - h) * if (b) .5 else .15, fresh, jump); if (!y.isNaN()) baro = b
    }
    /** the map changed: from the beginning again */
    fun again() { for (s in q) s.s = null; done = 0; rising = false; reset(-1) }
    private fun reset(i: Int) { cur = null; at = i; free = 0.0; score = LinkedHashMap() }
    private fun weigh(i: Int) {
        val c = q[i]; c.s = cur; val w = min(60.0, metres(c, q[at])); if (w < EVERY) return; val from = at + 1; at = i; free += w
        val seen = look?.invoke(c.la, c.lo) ?: emptyList(); val wide = max(0.0, c.acc - 10) * .5; val far = OFF + wide; fun cost(n: Near) = n.d + if (n.s.kind == "lift") 12.0 else if (n.s.words.isNotEmpty()) 0.0 else 3.0
        val now0 = cur; var d = far
        if (now0 != null && now0 !== off) { d = SEE + wide; for (n in seen) if (same(now0, n.s)) { val k = cost(n); if (k < d) { d = k; if (now0.kind == "slope") { if (now0.no.isEmpty()) now0.no = n.s.no; if (now0.name.isEmpty()) now0.name = n.s.name; now0.words += n.s.words } } } }
        val now = LinkedHashMap<String, Pair<Double, Slope>>(); for (n in seen) { if (now0 != null && same(now0, n.s)) continue; val k = if (n.s.kind == "lift") "lift" else n.s.key; val o = now[k]; if (o == null || cost(n) < o.first) now[k] = cost(n) to n.s }
        if (now0 != null && now0 !== off) now["off"] = far to off
        for ((k, o) in score) if (k !in now) now[k] = SEE + wide to o.s
        var best: Score? = null; val next = LinkedHashMap<String, Score>()
        for ((k, o) in now) { val was = score[k]; val s = (was?.v ?: 0.0) + (d - o.first - 4).coerceIn(-20.0, if (now0 == null) 45.0 else 20.0) * w; if (s <= 0) continue; val n = Score(s, was?.from ?: from, o.second); next[k] = n; if (best == null || s > best.v) best = n }
        score = next
        var two = 0.0; if (now0 == null && best != null) for (o in next.values) if (!same(o.s, best.s) && o.v > two) two = o.v; val sure = SURE * max(1.0, c.acc / 8)
        if (best != null && best.v > sure && (best.v > two * 1.25 || best.v > 5 * sure)) { val s = if (best.s.kind == "slope") best.s.copy() else if (best.s.kind == "lift") lift else off; cur = s; score = LinkedHashMap(); for (k in best.from..i) q[k].s = s }
        else if (now0 == null && free >= 150 && best == null) { cur = off; var k = i; while (k >= 0 && q[k].s == null) { q[k].s = off; if (q[k].cut) break; k-- } }
    }
    /** goes on with the samples that came since; ready: is the map there already? */
    fun run(ready: ((Double, Double) -> Boolean)? = null) {
        while (done < q.size) {
            val i = done; val c = q[i]; if (ready != null && !ready(c.la, c.lo)) return; if (c.cut) { rising = false; reset(i) }
            var j = i; while (j > 0 && !q[j].cut && !q[j].jump && c.t - q[j].t < 40) j--
            if (!rising) {
                if (c.t - q[j].t >= 40 && c.h - q[j].h >= max(12.0, .3 * (c.t - q[j].t))) {
                    var low = i; var k = i; while (k > 0 && !q[k].cut && !q[k].jump && c.t - q[k].t < 120) { k--; if (q[k].s === up) break; if (q[k].h < q[low].h) low = k }
                    rising = true; top = i; for (n in low + 1..i) q[n].s = up
                } else weigh(i)
            } else {
                c.s = up; if (c.jump || c.h >= q[top].h) top = i else if (c.h <= q[top].h - 5) { rising = false; reset(top); for (k in top + 1..i) weigh(k) }
            }
            done++
        }
    }
    private class Part(val s: Slope, var a: Int, var b: Int, val cut: Boolean, var part: ArrayList<Slope>) { var far = 0.0; var top = 0.0 }
    private fun count(p: Part): Part {
        var far = 0.0; var t = 0.0; while (p.a < p.b && q[p.a].v < 1) p.a++; while (p.b > p.a && q[p.b].v < 1) p.b--
        var z = p.a; for (i in p.a..p.b) { if (q[i].t - q[z].t >= 3 || i == p.b) { val m = metres(q[i], q[z]); if (m > 3) far += m; z = i }; if (q[i].acc < 20 && q[i].v > t) t = q[i].v }; p.far = far; p.top = t; return p
    }
    /** the slopes so far, the oldest first */
    fun list(): List<Way> {
        val all = ArrayList<Part>(); for (i in 0 until done) { val s = q[i].s ?: off; val p = all.lastOrNull(); if (p != null && !q[i].cut && (p.s === s || same(p.s, s))) { p.b = i; p.part.add(s) } else all += Part(s, i, i, q[i].cut, arrayListOf(s)) }
        val out = ArrayList<Part>(); var wall = true
        for (o in all) {
            if (o.cut) wall = true; val s = o.s; count(o)
            if (if (s.kind == "up") q[o.b].h - q[o.a].h >= 20 else s.kind == "lift" && o.far >= 100) { wall = true; continue }
            if (s.kind == "up" || s.kind == "lift" || o.top < 3 || (if (s.kind == "off") o.far < WIDE else o.far < SHORT || q[o.b].t - q[o.a].t < 8)) continue
            val p = out.lastOrNull(); if (p != null && !wall && same(p.s, s) && q[o.a].t - q[p.b].t < BREAK) { p.b = o.b; p.part.addAll(o.part); count(p) } else out += o; wall = false
        }
        return out.map { p ->
            val n = LinkedHashMap<String, Int>(); var no = ""; var name = ""; for (s in p.part) if (s.kind == "slope") { if (no.isEmpty()) no = s.no; if (name.isEmpty()) name = s.name; n[s.diff] = (n[s.diff] ?: 0) + 1 }
            Way(no, name, n.maxByOrNull { it.value }?.key ?: "", p.s.kind == "off", q[p.a].t, q[p.b].t, p.far, p.top)
        }
    }
    /** where somebody is now: a slope, off = away from all of them, null = on a lift, or not clear yet */
    fun now(): Way? { val s = cur; return if (done == 0 || rising || s == null || s.kind == "lift") null else Way(s.no, s.name, s.diff, s === off, 0.0, 0.0, 0.0, 0.0) }

    companion object {
        private const val EVERY = 8.0; private const val SEE = 70.0; private const val OFF = 45.0; private const val SURE = 700.0; private const val KY = 111195.0; private const val SHORT = 80.0; private const val WIDE = 300.0; private const val BREAK = 600.0
        private val NUMBER = Regex("[a-z]{0,2}\\d{1,3}[a-z]?", RegexOption.IGNORE_CASE); private val COMMA = Regex("\\s*[,;]\\s*")
        private fun plain(k: String) = Slope(k, "", "", "", HashSet(), k)
        private val off = plain("off"); private val up = plain("up"); val lift = plain("lift")
        fun slope(name: String, ref: String, diff: String): Slope {
            val all = name.split(COMMA).filter { it.isNotEmpty() }; val no = ref.trim().ifEmpty { all.find { NUMBER.matches(it) } ?: "" }
            return Slope("slope", no, all.find { !NUMBER.matches(it) } ?: "", diff, HashSet(all).also { if (no.isNotEmpty()) it += no }, "$name|$ref|$diff")
        }
        /** the same slope? A number or a name in common, and no two different numbers; without any, the same colour */
        fun same(a: Slope, b: Slope): Boolean {
            if (a.kind != b.kind) return false; if (a.kind != "slope") return true; if (a.words.isEmpty() || b.words.isEmpty()) return a.words.isEmpty() && b.words.isEmpty() && a.diff == b.diff
            if (a.no.isNotEmpty() && b.no.isNotEmpty()) return a.no == b.no; return b.words.any { it in a.words }
        }
        /** in words */
        fun title(w: Way, known: Boolean = true) = if (w.off) (if (known) "Off the slopes" else "Slope not known") else w.name.ifEmpty { if (w.no.isNotEmpty()) "Slope ${w.no}" else "Slope without a name" }
    }
}
