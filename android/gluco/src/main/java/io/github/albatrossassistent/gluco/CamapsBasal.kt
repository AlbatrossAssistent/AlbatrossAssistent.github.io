package io.github.albatrossassistent.gluco

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.max

/**
 * Where did CamAPS add or take away insulin, and what was the glucose doing then?
 *
 * The graph has two basal lines: the usual rate (dotted) and what the pump was told to give (solid). Where the solid line is above
 * the dotted one the algorithm added insulin; below it, it took some away; at zero it stopped the pump. [analyze] cuts the time into
 * pieces, finds those stretches, adds up the extra (or missing) units and looks up the glucose at the start and the end of each.
 * The reason shown is only the glucose beside it ("glucose 214 and rising"); CamAPS does not say why, the algorithm's own
 * reasoning is not visible.
 */
internal object CamapsBasal {
    /** kind: more | less | off. extra: units added (negative: taken away) over the stretch. Rates in U/h. Glucose in mg/dL. */
    data class Change(val start: Long, val end: Long, val kind: String, val extra: Double, val rate: Double, val usual: Double,
                      val glucoseStart: Int?, val glucoseEnd: Int?, val trend: Int, val planned: Boolean)

    private const val MIN = 60_000L
    private fun rateAt(l: List<CamapsChart.Segment>, t: Long) = l.firstOrNull { t >= it.start && t < it.end }
    private fun glucoseNear(g: List<Pair<Long, Int>>, t: Long, within: Long = 7 * MIN) =
        g.minByOrNull { abs(it.first - t) }?.takeIf { abs(it.first - t) <= within }?.second

    /** -1 falling, 0 steady, 1 rising: change over about 15 minutes before t, at least 1 mg/dL a minute either way. */
    private fun trendAt(g: List<Pair<Long, Int>>, t: Long): Int {
        val now = glucoseNear(g, t) ?: return 0
        val before = g.filter { it.first in (t - 25 * MIN)..(t - 8 * MIN) }.minByOrNull { abs(it.first - (t - 15 * MIN)) } ?: return 0
        val per = (now - before.second).toDouble() / ((t - before.first).toDouble() / MIN)
        return if (per >= 1.0) 1 else if (per <= -1.0) -1 else 0
    }

    fun analyze(delivered: List<CamapsChart.Segment>, usual: List<CamapsChart.Segment>, glucose: List<Pair<Long, Int>>, now: Long): List<Change> {
        val cuts = (delivered + usual).flatMap { listOf(it.start, it.end) }.distinct().sorted()
        if (cuts.size < 2) return emptyList()
        data class Piece(val a: Long, val b: Long, val kind: String, val d: Double, val u: Double, val planned: Boolean)
        val pieces = mutableListOf<Piece>()
        for ((a, b) in cuts.zipWithNext()) {
            if (b - a < 30_000) continue
            val mid = (a + b) / 2
            val d = rateAt(delivered, mid) ?: continue
            val u = rateAt(usual, mid) ?: continue
            val tol = max(0.05, 0.15 * u.rate)
            val diff = d.rate - u.rate
            val kind = if (d.rate < 0.025 && u.rate > 0.05) "off" else if (diff > tol) "more" else if (diff < -tol) "less" else continue
            pieces += Piece(a, b, kind, d.rate, u.rate, d.planned || mid > now)
        }
        // neighbouring pieces of the same kind are one change (gaps up to a minute are the graph's rounding)
        val groups = mutableListOf<MutableList<Piece>>()
        for (p in pieces) {
            val last = groups.lastOrNull()
            if (last != null && last.last().kind == p.kind && p.a - last.last().b <= MIN) last += p else groups += mutableListOf(p)
        }
        return groups.mapNotNull { g ->
            val a = g.first().a; val b = g.last().b
            if (b - a < 5 * MIN) return@mapNotNull null
            val hours = { p: Piece -> (p.b - p.a).toDouble() / 3_600_000.0 }
            val extra = g.sumOf { (it.d - it.u) * hours(it) }
            val span = g.sumOf { hours(it) }
            Change(a, b, g.first().kind, extra, g.sumOf { it.d * hours(it) } / span, g.sumOf { it.u * hours(it) } / span,
                glucoseNear(glucose, a), glucoseNear(glucose, b), trendAt(glucose, a), g.any { it.planned })
        }
    }

    /** units added and taken away by CamAPS since [since], planned (future) stretches left out */
    fun totals(l: List<Change>, since: Long, now: Long): Pair<Double, Double> {
        var added = 0.0; var removed = 0.0
        for (c in l) {
            if (c.planned || c.end < since) continue
            val from = max(c.start, since); val to = minOf(c.end, now)
            if (to <= from) continue
            val part = c.extra * (to - from).toDouble() / (c.end - c.start)
            if (part > 0) added += part else removed -= part
        }
        return added to removed
    }

    /** how long (minutes) the change that is still going on at [now] has lasted, 0 if none of that kind is */
    fun runningMinutes(l: List<Change>, kinds: Set<String>, now: Long): Int =
        l.filter { it.kind in kinds && it.start <= now && (it.end >= now - 6 * MIN) }.maxOfOrNull { ((minOf(it.end, now) - it.start) / MIN).toInt() } ?: 0

    fun toJson(c: Change) = JSONObject().put("start", c.start).put("end", c.end).put("kind", c.kind).put("extra", round(c.extra))
        .put("rate", round(c.rate)).put("usual", round(c.usual)).put("glucoseStart", c.glucoseStart ?: JSONObject.NULL)
        .put("glucoseEnd", c.glucoseEnd ?: JSONObject.NULL).put("trend", c.trend).put("planned", c.planned)

    fun fromJson(o: JSONObject) = Change(o.getLong("start"), o.getLong("end"), o.getString("kind"), o.getDouble("extra"), o.getDouble("rate"),
        o.getDouble("usual"), o.optInt("glucoseStart", -1).takeIf { it > 0 }, o.optInt("glucoseEnd", -1).takeIf { it > 0 }, o.optInt("trend"), o.optBoolean("planned"))

    private fun round(v: Double) = Math.round(v * 100) / 100.0

    /** the stored changes, merged with new ones: a new reading replaces what it covers, older ones stay for [keep] */
    fun merge(old: List<Change>, fresh: List<Change>, from: Long, to: Long, now: Long, keep: Long): List<Change> {
        val kept = mutableListOf<Change>()
        val news = fresh.filter { !it.planned }.toMutableList()
        for (o in old.filter { now - it.end < keep }) {
            if (!(o.start < to && o.end > from)) { kept += o; continue }
            // it began before the graph's left edge: keep that part and join it to the same change in the new reading
            if (o.start < from) {
                val i = news.indexOfFirst { it.kind == o.kind && it.start <= from + MIN }
                if (i >= 0) {
                    val before = o.extra * (from - o.start).toDouble() / (o.end - o.start)
                    news[i] = news[i].copy(start = o.start, extra = news[i].extra + before)
                } else kept += o
            }
        }
        return (kept + news).sortedBy { it.start }
    }

    // Insulin rates a pump really gives (U/h). A reading of CamAPS's graph whose scale came out wrong (it happens: a label read as
    // another) gives rates far outside this, even negative ones: such a reading is not used at all, rather than trusted.
    const val MAX_RATE = 15.0
    fun plausibleRate(r: Double) = r >= 0.0 && r <= MAX_RATE
    fun plausible(delivered: List<CamapsChart.Segment>, usual: List<CamapsChart.Segment>) =
        delivered.isNotEmpty() && delivered.all { plausibleRate(it.rate) } && usual.all { plausibleRate(it.rate) && it.rate <= 8.0 }

    /**
     * The rate history (what was given, or the usual rate) kept across readings of the graph: a new reading replaces the time it
     * shows, what came before stays for [keep], cut where the new reading begins. Planned pieces come only from the newest reading.
     */
    fun mergeRates(old: List<CamapsChart.Segment>, fresh: List<CamapsChart.Segment>, from: Long, now: Long, keep: Long): List<CamapsChart.Segment> {
        val kept = old.filter { !it.planned && now - it.end < keep && it.start < from }.map { if (it.end > from) it.copy(end = from) else it }
        return (kept + fresh).filter { it.end > it.start }.sortedBy { it.start }
    }

    /**
     * Insulin given more (or less) than the usual rate, as small doses every [step] ms between [since] and [until]: what the loop
     * really did, also the small steps the change list leaves out. Where the graph showed nothing, nothing is assumed.
     */
    fun netDoses(delivered: List<CamapsChart.Segment>, usual: List<CamapsChart.Segment>, since: Long, until: Long, step: Long = 5 * MIN): List<GlucoPredict.Dose> {
        if (delivered.isEmpty() || usual.isEmpty()) return emptyList()
        // the usual rate at a time: the piece there, else the nearest one (it only changes on the hour)
        fun usualAt(t: Long) = (rateAt(usual, t) ?: usual.minByOrNull { minOf(kotlin.math.abs(it.start - t), kotlin.math.abs(it.end - t)) })!!.rate
        val out = mutableListOf<GlucoPredict.Dose>()
        var a = since - Math.floorMod(since, step)
        while (a < until) {
            val b = a + step
            var u = 0.0
            for (d in delivered) {
                val s = maxOf(a, d.start, since); val e = minOf(b, d.end, until); if (e <= s) continue
                u += (d.rate - usualAt((s + e) / 2)) * (e - s) / 3_600_000.0
            }
            if (kotlin.math.abs(u) >= 0.0005) out += GlucoPredict.Dose(a, u)
            a = b
        }
        return out
    }
}
