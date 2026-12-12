package io.github.albatrossassistent.gluco

import android.content.Context
import io.github.albatrossassistent.app.Glucose
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs

/**
 * Gathers what Gluco knows for [GlucoPredict] (the history, the entries log, CamAPS's graph and notifications), works out the
 * forecast and saves snapshots for comparison with later sensor readings.
 */
internal object Forecast {
    private const val PREFS = "gluco_forecast"
    private const val MIN = 60_000L
    @Volatile private var cache: Pair<Long, JSONObject?> = 0L to null
    @Volatile private var lastSaved = 0L
    private var review: Pair<Long, Map<Int, ForecastTrace.Series>>? = null
    private val recording = java.util.concurrent.atomic.AtomicBoolean()

    private fun minutesFor(kind: String, at: Long, until: Long?): Int = when (kind) {
        "hypoTreatment" -> 40
        "slowMeal" -> if (until != null && until > at) ((until - at) / MIN).toInt().coerceIn(60, 600) else 300
        else -> 120          // a usual meal: checked against real days, 3 hours made every meal look too small
    }

    fun settings(c: Context): JSONObject {
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return JSONObject().put("isf", p.getFloat("isf", 0f).toDouble()).put("cr", p.getFloat("cr", 0f).toDouble())
    }
    /** 0 = work it out by itself */
    @Synchronized fun set(c: Context, isf: Double, cr: Double) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putFloat("isf", isf.coerceIn(0.0, 400.0).toFloat())
            .putFloat("cr", cr.coerceIn(0.0, 100.0).toFloat()).apply()
        cache = 0L to null
    }

    // Capture forecasts even with the graph closed. Keep computation off the notification thread.
    fun onReading(c: Context, at: Long) {
        if (at - lastSaved in 0 until 5 * MIN || !recording.compareAndSet(false, true)) return
        val app = c.applicationContext
        kotlin.concurrent.thread(name = "Gluco forecast") {
            try { json(app, requiredReading = at) } finally { recording.set(false) }
        }
    }

    @Synchronized fun json(c: Context, now: Long = System.currentTimeMillis(), requiredReading: Long = 0): JSONObject? {
        if (now - cache.first in 0 until MIN && (cache.second?.optLong("from") ?: 0L) >= requiredReading) return cache.second
        val r = runCatching { build(c, now) }.getOrNull()
        cache = now to r
        return r
    }

    /** the forecast [minutes] ahead of the newest reading (for the alarm "heading for a low"), or null */
    fun at(c: Context, minutes: Int): Double? {
        val j = json(c) ?: return null
        val pts = j.optJSONArray("points") ?: return null
        val want = j.getLong("from") + minutes * MIN
        var best: JSONArray? = null
        for (i in 0 until pts.length()) { val p = pts.getJSONArray(i); if (p.getLong(0) <= want) best = p }
        return best?.getDouble(1)
    }

    private fun build(c: Context, now: Long): JSONObject? {
        val readings = GlucoHistory.read(c, now - 6 * 3_600_000L, now)
        val last = readings.lastOrNull() ?: return null
        if (now - last.first > 20 * MIN) return null          // too old to say where it goes
        val wide = CamapsWide.state(c)
        val events = wide.optJSONArray("events") ?: JSONArray()
        val entries = CamapsEntries.state(c, now).optJSONArray("sessions") ?: JSONArray()
        val since = now - 6 * 3_600_000L

        val doses = mutableListOf<GlucoPredict.Dose>()
        val carbs = mutableListOf<GlucoPredict.Carbs>()
        for (i in 0 until events.length()) {
            val e = events.getJSONObject(i); val at = e.getLong("at"); if (at < since) continue
            if (!e.isNull("units")) doses += GlucoPredict.Dose(at, e.getDouble("units"))
            if (!e.isNull("grams")) carbs += GlucoPredict.Carbs(at, e.getDouble("grams"), minutesFor(e.getString("kind"), at, if (e.isNull("until")) null else e.getLong("until")))
        }
        for (i in 0 until entries.length()) {
            val s = entries.getJSONObject(i); if (!s.optBoolean("confirmed")) continue
            val at = if (s.isNull("deliveredAt")) s.getLong("end") else s.getLong("deliveredAt"); if (at < since) continue
            if (!s.isNull("units")) doses += GlucoPredict.Dose(at, s.getDouble("units"))
            if (!s.isNull("carbs")) carbs += GlucoPredict.Carbs(at, s.getDouble("carbs"), minutesFor(s.optString("kind"), at, null))
        }
        for ((t, u) in Glucose.insulinDoses(c)) if (t >= since) doses += GlucoPredict.Dose(t, u)
        val bolusDoses = GlucoPredict.dedupe(doses)
        // the loop's own changes to the basal, also what it has planned ahead, as small doses every 5 minutes
        val changes = CamapsWide.changes(c).toMutableList()
        wide.optJSONObject("chart")?.let { ch -> runCatching {
            fun segs(a: JSONArray) = (0 until a.length()).map { a.getJSONObject(it) }.map { CamapsChart.Segment(it.getLong("start"), it.getLong("end"), it.getDouble("rate"), it.optBoolean("planned")) }
            val d = segs(ch.getJSONArray("delivered")); val u = segs(ch.getJSONArray("usual"))
            if (CamapsBasal.plausible(d, u)) changes += CamapsBasal.analyze(d, u, readings, now).filter { it.planned && it.end > now }
        } }
        // the basal: every minute CamAPS gave more or less than the usual rate (also what it has planned ahead), from the kept rates;
        // without them, the change list as before
        val (given, usualRates) = CamapsWide.rates(c)
        val net = CamapsBasal.netDoses(given.filter { !it.planned || it.end > now }, usualRates, since, now + 3 * 3_600_000L)   // a plan from an old reading is no fact
        val basal = net.ifEmpty { changes.filter { it.end > since }.flatMap { ch ->
            val n = ((ch.end - ch.start) / (5 * MIN)).coerceAtLeast(1)
            (0 until n).map { k -> GlucoPredict.Dose(ch.start + k * 5 * MIN, ch.extra / n) }
        } }
        val basalIob = basal.filter { it.at <= now }.sumOf { it.units * GlucoPredict.iobFrac((now - it.at).toDouble() / MIN) }
        val graphAge = CamapsWide.readAt(c).let { if (it > 0) (now - it) / MIN else -1 }

        // how much 1 U lowers and how many grams 1 U covers: what you set, else CamAPS's calculator lines, else the daily insulin
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val target = CamapsScreen.current(c, "glucoseTarget")?.let { if (it < 35) it * 18 else it } ?: 110.0
        val crs = mutableListOf<Double>(); val isfs = mutableListOf<Double>()
        for (i in 0 until entries.length()) {
            val s = entries.getJSONObject(i); val parts = s.optJSONObject("parts") ?: continue
            for (k in parts.keys()) {
                val a = parts.getJSONArray(k); if (a.isNull(0) || a.isNull(1)) continue
                val amount = a.getDouble(0); val units = a.getDouble(1)
                val label = k.lowercase()
                if ((label.startsWith("kohlenhydrat") || label.startsWith("carb") || label.startsWith("glucide")) && units > 0.1) crs += amount / units
                if ((label.startsWith("glukose") || label.startsWith("glucose") || label.startsWith("blutzucker")) && abs(units) >= 0.2) {
                    val g = if (amount < 35) amount * 18 else amount
                    ((g - target) / units).takeIf { it in 10.0..300.0 }?.let { isfs += it }
                }
            }
        }
        val crSet = p.getFloat("cr", 0f).toDouble(); val isfSet = p.getFloat("isf", 0f).toDouble()
        val crCalc = GlucoPredict.median(crs.filter { it in 2.0..60.0 })
        val daily = CamapsScreen.current(c, "insulinYesterday")
        val (cr, crFrom) = if (crSet > 0) crSet to "set by you" else if (crCalc != null) crCalc to "CamAPS's calculator" else 10.0 to "a usual value (set your own)"
        val isfCalc = GlucoPredict.median(isfs)
        val (isf, isfFrom) = if (isfSet > 0) isfSet to "set by you" else if (isfCalc != null) isfCalc to "CamAPS's calculator"
            else GlucoPredict.isfFromDaily(daily)?.let { it to "yesterday's insulin (1800 rule)" } ?: (50.0 to "a usual value (set your own)")

        val carbList = GlucoPredict.dedupeCarbs(carbs)
        val r = GlucoPredict.predict(readings, bolusDoses + basal, carbList, isf, cr) ?: return null
        fun ahead(m: Int) = r.points.lastOrNull { it.at <= r.from + m * MIN }?.value
        // what moves it over the next hour, in mg/dL: the boluses, the loop's basal against the usual rate, the carbs, the trend
        val h = r.from + 60 * MIN
        val why = JSONObject().put("insulin", Math.round(GlucoPredict.effect(bolusDoses, emptyList(), isf, cr, r.from, h)))
            .put("basal", Math.round(GlucoPredict.effect(basal, emptyList(), isf, cr, r.from, h)))
            .put("carbs", Math.round(GlucoPredict.effect(emptyList(), carbList, isf, cr, r.from, h)))
            .put("trend", Math.round(r.deviation * GlucoPredict.FADE / 2))
        val estimates = ForecastTrace.horizons.map { ahead(it)?.let { v -> Math.round(v).toInt() } }
        val scores = runCatching { compare(c, now, ForecastTrace.Snapshot(r.from, estimates, now)) }.getOrNull()
        return JSONObject().put("from", r.from).put("start", r.start)
            .put("points", JSONArray(r.points.map { JSONArray().put(it.at).put(Math.round(it.value)).put(Math.round(it.spread)) }))
            .put("in30", ahead(30)?.let { Math.round(it) } ?: JSONObject.NULL).put("in60", ahead(60)?.let { Math.round(it) } ?: JSONObject.NULL)
            .put("in120", ahead(120)?.let { Math.round(it) } ?: JSONObject.NULL)
            .put("iob", Math.round(r.iob * 100) / 100.0).put("cob", Math.round(r.cob))
            .put("isf", Math.round(isf)).put("isfFrom", isfFrom).put("cr", Math.round(cr * 10) / 10.0).put("crFrom", crFrom)
            .put("deviation", Math.round(r.deviation * 10) / 10.0).put("why", why)
            .put("camapsIob", CamapsScreen.current(c, "activeInsulin") ?: JSONObject.NULL)
            // warnings only for the next 2 hours: further on, the loop will have changed the insulin anyway
            .put("lowAt", r.points.firstOrNull { it.value < Glucose.UNDER && it.at <= r.from + 120 * MIN }?.at ?: JSONObject.NULL)
            .put("highAt", r.points.firstOrNull { it.value > Glucose.HIGH && it.at <= r.from + 120 * MIN }?.at ?: JSONObject.NULL)
            .put("basalIob", Math.round(basalIob * 100) / 100.0).put("basalFrom", if (net.isNotEmpty()) "rates" else if (basal.isNotEmpty()) "changes" else "none").put("graphAge", graphAge)
            .put("doses", bolusDoses.size).put("carbs", carbList.size).put("loopChanges", changes.size)
            .put("mae30", scores?.get(30)?.meanError?.let { Math.round(it) } ?: JSONObject.NULL)
            .put("mae60", scores?.get(60)?.meanError?.let { Math.round(it) } ?: JSONObject.NULL)
            .put("scored", scores?.get(60)?.count ?: 0)
    }

    private fun compare(c: Context, now: Long, snapshot: ForecastTrace.Snapshot? = null): Map<Int, ForecastTrace.Series> {
        if (snapshot == null) review?.let { if (now - it.first in 0 until MIN) return it.second }
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val log = runCatching { JSONArray(p.getString("log", "[]")) }.getOrDefault(JSONArray())
        val rows = (0 until log.length()).mapNotNull { i ->
            val row = log.optJSONArray(i) ?: return@mapNotNull null
            val from = row.optLong(0)
            if (from <= now - ForecastTrace.KEEP || from > now) return@mapNotNull null
            val values = ForecastTrace.horizons.indices.map { row.optInt(it + 1).takeIf { v -> v in 39..401 } }
            ForecastTrace.Snapshot(from, values, row.optLong(4).takeIf { it > 0 })
        }.toMutableList()
        lastSaved = rows.lastOrNull()?.from ?: 0L
        val pruned = rows.size != log.length()
        val added = snapshot != null && snapshot.from - lastSaved >= 5 * MIN
        if (snapshot != null && added) {
            rows.add(snapshot)
            lastSaved = snapshot.from
        }
        if (pruned || added) {
            val saved = JSONArray()
            for (row in rows) {
                val item = JSONArray().put(row.from)
                for (value in row.values) item.put(value ?: JSONObject.NULL)
                item.put(row.savedAt ?: JSONObject.NULL)
                saved.put(item)
            }
            p.edit().putString("log", saved.toString()).apply()
        }
        val hist = GlucoHistory.read(c, now - ForecastTrace.KEEP, now)
        return ForecastTrace.compare(rows, hist, now).also { review = now to it }
    }

    /** Only the on-device chart receives individual forecasts, even if a fresh forecast is unavailable. */
    @Synchronized fun history(c: Context): JSONObject {
        val out = JSONObject()
        val series = runCatching { compare(c, System.currentTimeMillis()) }.getOrNull() ?: return out
        for ((minutes, data) in series) {
            val points = JSONArray()
            for (pt in data.points) {
                points.put(JSONArray().put(pt.target).put(pt.predicted).put(pt.actual?.first ?: JSONObject.NULL)
                    .put(pt.actual?.second ?: JSONObject.NULL).put(pt.savedAt ?: JSONObject.NULL))
            }
            out.put(minutes.toString(), JSONObject().put("points", points).put("count", data.count)
                .put("mae", data.meanError ?: JSONObject.NULL))
        }
        return out
    }
}
