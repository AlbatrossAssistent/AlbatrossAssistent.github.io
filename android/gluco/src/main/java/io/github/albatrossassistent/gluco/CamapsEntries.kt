package io.github.albatrossassistent.gluco

import android.content.Context
import io.github.albatrossassistent.app.GlucoseLive
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

/** One time the patient used CamAPS's meal/bolus screens: what was typed, what CamAPS suggested and what was finally set. */
internal class EntrySession(val start: Long) {
    var last = start
    var end = start
    var carbsKey: String? = null
    var carbsFirst: Double? = null
    var carbs: Double? = null
    var calculated: Double? = null     // the units CamAPS worked out for the carbs shown at that moment
    var units: Double? = null          // the units on the screen last (calculator or bolus review)
    var delivering: Double? = null     // the delivery screen's number (counts while CamAPS gives it)
    var confirmed = false              // the Information panel or the graph later showed it as given
    var deliveredAt: Long? = null
    var awaitCalc = true
    val seen = mutableMapOf<String, Double>()
    val trail = mutableListOf<Triple<Long, String, Double>>()   // every change of a number, in order
    /** the calculator's lines as last shown: label -> (amount, units), e.g. "Glukose" -> (180, -1.0) */
    val parts = LinkedHashMap<String, Pair<Double?, Double?>>()

    val kind: String get() = when {
        units != null && carbs != null -> "meal"
        units != null -> "correction"
        carbsKey == "hypoTreatmentFormGrams" -> "hypoTreatment"
        carbsKey == "slowMealFormGrams" -> "slowMeal"
        else -> "meal"
    }
    /** Units the patient changed on top of CamAPS's suggestion (negative: took some off). Null when no suggestion was seen. */
    val addedByPatient: Double? get() {
        val u = units ?: return null; val c = calculated ?: return null
        return ((u - c) * 20).roundToInt() / 20.0
    }
    /** How many times a number was changed after it first appeared. */
    val corrections: Int get() = trail.filter { ':' !in it.second && it.second != "deliveryUnits" }.groupBy { it.second }.values.sumOf { (it.size - 1).coerceAtLeast(0) }
}

/** Follows the entry screens while the patient types, and keeps what came out of each use. Pure logic, no Android. */
internal class EntryLog {
    var current: EntrySession? = null
    val done = mutableListOf<EntrySession>()

    companion object {
        val carbKeys = listOf("calculatorCarbsGrams", "mealFormGrams", "mealOrSnackFormGrams", "hypoTreatmentFormGrams", "slowMealFormGrams")
        val unitKeys = listOf("calculatorTotalUnits", "bolusReviewUnits", "deliveryUnits")
        val keys = carbKeys + unitKeys
        fun wanted(key: String) = key in keys || key.startsWith("calcA:") || key.startsWith("calcU:")
        const val IDLE = 6_000L

        /**
         * What CamAPS's calculator used, read off its lines: "cr" = grams one unit covers (carbs line: amount / units) and
         * "isf" = how far one unit lowers (glucose line: (glucose - target) / units). CamAPS can set both per time of day.
         */
        fun ratios(s: EntrySession, target: Double): List<Pair<String, Double>> = s.parts.mapNotNull { (k, p) ->
            val amount = p.first ?: return@mapNotNull null; val units = p.second ?: return@mapNotNull null
            val label = k.lowercase()
            when {
                (label.startsWith("kohlenhydrat") || label.startsWith("carb") || label.startsWith("glucide")) && units > 0.1 ->
                    (amount / units).takeIf { it in 2.0..60.0 }?.let { "cr" to Math.round(it * 2) / 2.0 }
                (label.startsWith("glukose") || label.startsWith("glucose") || label.startsWith("blutzucker")) && abs(units) >= 0.2 -> {
                    val g = if (amount < 35) amount * 18 else amount
                    ((g - target) / units).takeIf { it in 10.0..300.0 }?.let { "isf" to Math.round(it / 5) * 5.0 }
                }
                else -> null
            }
        }
        data class Block(val from: Int, val to: Int, val value: Double, val count: Int)
        /** hour of day (0-23) -> values seen then; the middle value of each hour, and hours next to each other with the same value as one block */
        fun profile(seen: List<Pair<Int, Double>>): List<Block> {
            val byHour = seen.groupBy({ it.first }, { it.second })
            val hours = (0..23).mapNotNull { h -> byHour[h]?.let { v -> Triple(h, v.sorted()[v.size / 2], v.size) } }
            val out = mutableListOf<Block>()
            for ((h, v, n) in hours) {
                val last = out.lastOrNull()
                if (last != null && last.to == h - 1 && last.value == v) out[out.size - 1] = last.copy(to = h, count = last.count + n)
                else out += Block(h, h, v, n)
            }
            return out
        }

        private fun num(v: Double, loc: Locale) = String.format(loc, if (Math.round(v * 100) % 10 == 0L) "%.1f" else "%.2f", v)
        private fun signed(v: Double, loc: Locale) = (if (v > 0) "+" else if (v < 0) "−" else "±") + num(Math.abs(v), loc)

        /**
         * What the live bar says while CamAPS's meal/bolus screens are open: (chip, line). The chip is short (the units, else
         * the grams, else "…"); the line says what was recognised: carbs, CamAPS's suggestion, what the patient set and the
         * difference, the delivery. Nothing recognised yet: "wait".
         */
        fun live(s: EntrySession?, unit: String = "IE", loc: Locale = Locale.getDefault()): Pair<String, String> {
            if (s == null || (s.carbs == null && s.units == null && s.calculated == null && s.delivering == null))
                return "…" to "CamAPS entry · wait, nothing recognised yet"
            val bits = mutableListOf<String>()
            val grams = s.carbs?.let { "${num(it, loc).removeSuffix(if (loc.language == "de") ",0" else ".0")} g" }
            grams?.let { bits += "$it carbs" }
            // the calculator's own lines: what the carbs, the glucose (correction) and the active insulin each add or take off
            for ((name, au) in s.parts) { val pu = au.second ?: continue; if (Math.abs(pu) >= 0.005) bits += "$name ${signed(pu, loc)} $unit" }
            s.calculated?.let { bits += "CamAPS ${num(it, loc)} $unit" }
            val u = s.units
            if (u != null && (s.calculated == null || Math.abs(u - s.calculated!!) >= 0.05)) bits += "set ${num(u, loc)} $unit"
            s.addedByPatient?.takeIf { Math.abs(it) >= 0.05 }?.let { bits += "you ${signed(it, loc)} $unit" }
            s.delivering?.let { bits += if (it > 0) "giving ${num(it, loc)} $unit" else "delivery about to start" }
            val chip = listOfNotNull(grams, (u ?: s.calculated)?.let { "${num(it, loc)} $unit" }).joinToString(" · ").ifEmpty { "…" }
            return chip to "CamAPS entry · " + bits.joinToString(" · ")
        }
        const val KEEP = 48 * 3_600_000L
    }

    /** [form] holds the form numbers read from one screen. Returns true when something changed. */
    fun feed(now: Long, form: Map<String, Double>): Boolean {
        var changed = endIfIdle(now)
        val values = form.filterKeys { wanted(it) }
        if (values.isEmpty()) return changed
        val s = current ?: EntrySession(now).also { current = it }
        for ((key, v) in values) {
            if (s.seen[key] != v) { s.seen[key] = v; s.trail += Triple(now, key, v); changed = true }
            if (key.startsWith("calcA:") || key.startsWith("calcU:")) {
                val name = key.substring(6); val old = s.parts[name] ?: (null to null)
                s.parts[name] = if (key.startsWith("calcA:")) v to old.second else old.first to v
                continue
            }
            when (key) {
                in carbKeys -> {
                    // the form for a particular kind of carbs beats the plain one
                    if (s.carbsKey == null || key != "mealFormGrams") s.carbsKey = key
                    if (s.carbs != v) {
                        if (s.carbsFirst == null) s.carbsFirst = v
                        s.carbs = v
                        if (key == "calculatorCarbsGrams") s.awaitCalc = true   // CamAPS recalculates: the next total is its own
                    }
                }
                "calculatorTotalUnits" -> { s.units = v; if (s.awaitCalc) { s.calculated = v; s.awaitCalc = false } }
                "bolusReviewUnits" -> s.units = v
                "deliveryUnits" -> {
                    s.delivering = maxOf(v, s.delivering ?: 0.0)
                    if (s.units == null && v > 0) s.units = s.delivering   // the review screen was missed
                }
            }
        }
        s.last = now; s.end = now
        return changed
    }

    /** Call now and then: closes the session when the entry screens have been gone a few seconds. */
    fun tick(now: Long): Boolean = endIfIdle(now)

    private fun endIfIdle(now: Long): Boolean {
        val s = current ?: return false
        if (now - s.last < IDLE) return false
        current = null
        done += s
        done.removeAll { now - it.end > KEEP }
        while (done.size > 60) done.removeAt(0)
        return true
    }

    /** The Information panel shows the last bolus: a finished entry with the same units was really given. */
    fun confirmUnits(now: Long, units: Double): Boolean {
        val s = done.lastOrNull { !it.confirmed && it.units != null && abs(it.units!! - units) < 0.06 && now - it.end < 40 * 60_000L } ?: return false
        s.confirmed = true; s.deliveredAt = s.end
        return true
    }

    /** A marker on the graph (meal, correction...) matches an entry: same amounts, within ten minutes. */
    fun confirmMarker(at: Long, units: Double?, grams: Double?): Boolean {
        val s = done.firstOrNull { !it.confirmed && abs(it.end - at) < 10 * 60_000L &&
            (units == null || it.units?.let { u -> abs(u - units) < 0.06 } == true) &&
            (grams == null || it.carbs?.let { g -> abs(g - grams) < 0.6 } == true) && (units != null || grams != null) } ?: return false
        s.confirmed = true; s.deliveredAt = at
        return true
    }
}

internal object CamapsEntries {
    private const val PREFS = "camaps_entries"
    val log = EntryLog()
    private var loaded = false
    private fun load(c: Context) {
        if (loaded) return
        loaded = true
        val old = runCatching { JSONArray(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("done", "[]")) }.getOrNull() ?: return
        for (i in 0 until old.length()) runCatching {
            val j = old.getJSONObject(i)
            log.done += EntrySession(j.getLong("start")).apply {
                end = j.getLong("end"); last = end
                carbsKey = j.optString("carbsKey").ifEmpty { null }
                if (!j.isNull("carbsFirst")) carbsFirst = j.getDouble("carbsFirst")
                if (!j.isNull("carbs")) carbs = j.getDouble("carbs")
                if (!j.isNull("calculated")) calculated = j.getDouble("calculated")
                if (!j.isNull("units")) units = j.getDouble("units")
                if (j.has("delivering") && !j.isNull("delivering")) delivering = j.getDouble("delivering")
                confirmed = j.optBoolean("confirmed"); if (!j.isNull("deliveredAt")) deliveredAt = j.getLong("deliveredAt")
                j.optJSONObject("parts")?.let { o -> for (k in o.keys()) o.optJSONArray(k)?.let { a ->
                    parts[k] = (if (a.isNull(0)) null else a.getDouble(0)) to (if (a.isNull(1)) null else a.getDouble(1)) } }
                val t = j.optJSONArray("trail") ?: JSONArray()
                for (k in 0 until t.length()) t.getJSONArray(k).let { trail += Triple(it.getLong(0), it.getString(1), it.getDouble(2)) }
            }
        }
    }
    private fun json(s: EntrySession) = JSONObject().put("start", s.start).put("end", s.end).put("kind", s.kind)
        .put("carbsKey", s.carbsKey ?: "").put("carbsFirst", s.carbsFirst ?: JSONObject.NULL).put("carbs", s.carbs ?: JSONObject.NULL)
        .put("calculated", s.calculated ?: JSONObject.NULL).put("units", s.units ?: JSONObject.NULL)
        .put("addedByPatient", s.addedByPatient ?: JSONObject.NULL).put("corrections", s.corrections)
        .put("delivering", s.delivering ?: JSONObject.NULL).put("confirmed", s.confirmed).put("deliveredAt", s.deliveredAt ?: JSONObject.NULL)
        .put("trail", JSONArray(s.trail.map { JSONArray().put(it.first).put(it.second).put(it.third) }))
        .put("parts", JSONObject().apply { for ((k, p) in s.parts) put(k, JSONArray().put(p.first ?: JSONObject.NULL).put(p.second ?: JSONObject.NULL)) })
    private fun save(c: Context) {
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        // the calculator's ratios with the time they were used, kept 90 days (the entries themselves only 48 hours)
        val learned = runCatching { JSONArray(p.getString("ratios", "[]")) }.getOrDefault(JSONArray())
        val have = (0 until learned.length()).map { learned.getJSONArray(it).getLong(0) }.toSet()
        val target = CamapsScreen.current(c, "glucoseTarget")?.let { if (it < 35) it * 18 else it } ?: 110.0
        val now = System.currentTimeMillis()
        val rows = (0 until learned.length()).map { learned.getJSONArray(it) }.filter { now - it.getLong(0) < 90 * 86_400_000L }.toMutableList()
        for (s in log.done) if (s.start !in have) for ((kind, v) in EntryLog.ratios(s, target)) rows += JSONArray().put(s.start).put(kind).put(v)
        p.edit().putString("done", JSONArray(log.done.map(::json)).toString())
            .putString("ratios", JSONArray(rows.takeLast(600)).toString()).apply()
    }
    /**
     * The alarm screen's "units to give": what CamAPS's own numbers make of [v] (mg/dL) now: its correction for this time of
     * day (the nearest hour it was seen), its target and its active insulin (read within the last 30 minutes). Null when one
     * of them is unknown. (units, explanation)
     */
    @Synchronized fun correction(c: Context, v: Int, now: Long = System.currentTimeMillis()): Pair<Double, String>? {
        load(c)
        val isf = profilesUnlocked(c).optJSONArray("isf") ?: return null
        if (isf.length() == 0) return null
        val hour = Calendar.getInstance().apply { timeInMillis = now }.get(Calendar.HOUR_OF_DAY)
        fun circ(x: Int, y: Int) = abs(x - y).let { minOf(it, 24 - it) }
        fun dist(a: Int, b: Int) = if (hour in a..b) 0 else minOf(circ(hour, a), circ(hour, b))
        val best = (0 until isf.length()).map { isf.getJSONArray(it) }.minByOrNull { dist(it.getInt(0), it.getInt(1)) } ?: return null
        val f = best.getDouble(2)
        val target = CamapsScreen.current(c, "glucoseTarget")?.let { if (it < 35) it * 18 else it } ?: return null
        val p = c.getSharedPreferences("camaps_visible", Context.MODE_PRIVATE)
        if (now - p.getLong("activeInsulinAt", 0) > 30 * 60_000L) return null
        val iob = CamapsScreen.current(c, "activeInsulin") ?: return null
        val raw = (v - target) / f - iob
        val units = (Math.round(raw.coerceAtLeast(0.0) * 20) / 20.0)
        return units to "(${v} − target ${Math.round(target)}) ÷ ${Math.round(f)} per U − ${"%.2f".format(iob)} U active"
    }
    /** CamAPS's carb ratio and correction by time of day, as its calculator used them */
    @Synchronized fun profiles(c: Context): JSONObject { load(c); return profilesUnlocked(c) }
    private fun profilesUnlocked(c: Context): JSONObject {
        val learned = runCatching { JSONArray(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("ratios", "[]")) }.getOrDefault(JSONArray())
        val cal = Calendar.getInstance()
        val out = JSONObject()
        for (kind in listOf("cr", "isf")) {
            val seen = (0 until learned.length()).map { learned.getJSONArray(it) }.filter { it.getString(1) == kind }.map {
                cal.timeInMillis = it.getLong(0); cal.get(Calendar.HOUR_OF_DAY) to it.getDouble(2) }
            out.put(kind, JSONArray(EntryLog.profile(seen).map { JSONArray().put(it.from).put(it.to).put(it.value).put(it.count) }))
        }
        return out
    }

    // ---- the live bar while an entry is being made ----
    @Volatile private var screenAt = 0L       // when a meal/bolus screen was last seen (even with no number read)
    @Volatile private var shownLive: Pair<String, String>? = null
    init { GlucoseLive.extra = { liveNow(System.currentTimeMillis()) } }
    private fun liveNow(now: Long): Pair<String, String>? {
        val s = log.current
        if (s == null && now - screenAt >= EntryLog.IDLE) return null
        return EntryLog.live(s, if (Locale.getDefault().language == "de") "IE" else "U")
    }
    private fun liveCheck(c: Context, now: Long) {
        val l = liveNow(now)
        if (l == shownLive) return
        shownLive = l
        GlucoseLive.redraw(c)
    }

    @Synchronized fun feed(c: Context, now: Long, form: Map<String, Double>, lastBolusUnits: Double?, screen: Boolean = false) {
        load(c)
        if (screen) screenAt = now
        var changed = log.feed(now, form)
        if (lastBolusUnits != null && log.confirmUnits(now, lastBolusUnits)) changed = true
        if (changed) save(c)
        liveCheck(c, now)
    }
    @Synchronized fun tick(c: Context, now: Long) { load(c); if (log.tick(now)) save(c); liveCheck(c, now) }
    @Synchronized fun confirmMarkers(c: Context, events: List<CamapsChart.Event>) {
        load(c)
        var changed = false
        for (e in events) if (e.units != null || e.grams != null) if (log.confirmMarker(e.at, e.units, e.grams)) changed = true
        if (changed) save(c)
    }

    /** Newest first, with the one being typed right now on top. */
    @Synchronized fun state(c: Context, now: Long = System.currentTimeMillis()): JSONObject {
        load(c)
        val midnight = Calendar.getInstance().apply { timeInMillis = now; set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
        val today = log.done.filter { it.end >= midnight && it.confirmed && it.units != null }
        val rows = (listOfNotNull(log.current) + log.done.reversed()).filter { now - it.end < EntryLog.KEEP }
        // the glucose when it was typed (from the history), for the pin on the graph
        val hist = GlucoHistory.read(c, now - EntryLog.KEEP - 3_600_000L, now)
        fun near(t: Long) = hist.minByOrNull { abs(it.first - t) }?.takeIf { abs(it.first - t) < 10 * 60_000L }?.second
        return JSONObject().put("profiles", runCatching { profilesUnlocked(c) }.getOrNull() ?: JSONObject()).put("sessions", JSONArray(rows.map { json(it).put("typing", it === log.current).put("glucose", near(it.start) ?: JSONObject.NULL) }))
            .put("patientUnitsToday", today.sumOf { it.units!! })
            .put("addedByPatientToday", today.sumOf { it.addedByPatient ?: 0.0 })
            .put("count", today.size)
    }
}
