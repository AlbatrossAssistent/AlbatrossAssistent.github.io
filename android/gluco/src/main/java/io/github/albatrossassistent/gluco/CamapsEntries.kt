package io.github.albatrossassistent.gluco

import android.app.Notification
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import io.github.albatrossassistent.app.Glucose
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
    /** how far it got: the patient pressed "Abgabe" or "Bestätigen", or the meal check with "Bestätigen" was open last */
    var sent = false
    var review = false
    var clicks = false       // CamAPS reports what is pressed: then a meal check without "Bestätigen" was left, not sent
    /** when the countdown before a delivery runs out (0: not seen) */
    var startsAt = 0L
    /** "Abbrechen" was the last thing pressed; [cancelled]: and nothing followed */
    var cancelAt = 0L
    var cancelled = false
    /** a delivery that CamAPS reports with fewer units than were set: [units] is then what CamAPS reports, [planned] what was set */
    var planned: Double? = null
    var carbsConfirmed = false
    /** insulin was seen running, a delivery was about to start, or it was sent off: only then can it have been given */
    val reached: Boolean get() = delivering != null || sent || (review && !clicks)
    /** stopped, or left, while CamAPS still counted */
    val short: Boolean get() = planned != null || (!confirmed && (delivering ?: 0.0) > 0 && (cancelled || (units ?: 0.0) - delivering!! > 0.05))
    /** worth showing: everything else was cancelled or left before anything could be given */
    val shown: Boolean get() = confirmed || (reached && (!cancelled || (delivering ?: 0.0) > 0))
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
        val u = planned ?: units ?: return null; val c = calculated ?: return null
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
        fun wanted(key: String) = key in keys || key.startsWith("calcA:") || key.startsWith("calcU:") || key.startsWith("entry:")
        const val IDLE = 6_000L
        /** an entry that was left before a delivery is not shown, but kept this long: a marker on CamAPS's graph can still prove it */
        const val QUIET = 3 * 3_600_000L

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

    /** the last bolus CamAPS's Information panel showed (0.0: none yet), and when: only a change of it can prove a delivery */
    var lastBolus: Double? = null
    var lastBolusAt = 0L

    /**
     * [form] holds the form numbers read from one screen; [home]: it was CamAPS's main screen, so no entry is open any more.
     * Returns true when something changed.
     */
    fun feed(now: Long, form: Map<String, Double>, home: Boolean = false): Boolean {
        var changed = endIfIdle(now)
        val values = form.filterKeys { wanted(it) }
        if (values.keys.none { !it.startsWith("entry:") }) {
            // the countdown is open, only its number could not be read
            if ("entry:in" in values) current?.let { if (it.delivering == null) { it.delivering = 0.0; changed = true }
                it.startsAt = now + (values["entry:in"]!! * 1000).toLong(); it.last = now; it.end = now; return changed }
            if (home && current != null && now - current!!.last >= 1_000L) {
                // the main screen while the countdown still had time left: cancelled. Should CamAPS give it all the same, its proof counts
                current!!.let { if (it.delivering == 0.0 && now < it.startsAt - 300L) { it.delivering = null; it.sent = false; it.review = false } }
                close(now); changed = true
            }
            return changed
        }
        val typing = values.keys.any { it != "deliveryUnits" && !it.startsWith("entry:") }
        current?.let { c ->
            if (typing && c.delivering != null) {
                // back at the numbers before the countdown ran out: that delivery was cancelled, the entry goes on.
                // After it, or with insulin already running: this is the next entry.
                if (c.delivering == 0.0 && now < c.startsAt) { c.delivering = null; c.startsAt = 0L; c.sent = false; changed = true }
                else { close(now); changed = true }
            }
        }
        val s = current ?: EntrySession(now).also { current = it }
        // the numbers are still there well after "Abbrechen" was pressed: it goes on
        if (s.cancelAt > 0 && now - s.cancelAt > 1_500L) { s.cancelAt = 0L; if (typing) s.sent = false }
        if (typing) s.review = values["entry:review"] == 1.0
        values["entry:in"]?.let { s.startsAt = now + (it * 1000).toLong() }
        for ((key, v) in values) {
            if (key.startsWith("entry:")) continue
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
                    // the review screen was missed: what CamAPS has counted so far is all that is known
                    if (v > 0 && "bolusReviewUnits" !in s.seen && "calculatorTotalUnits" !in s.seen) s.units = s.delivering
                }
            }
        }
        s.last = now; s.end = now
        return changed
    }

    /** What the patient pressed in CamAPS while an entry was open (only noticed, never pressed by Gluco). */
    fun pressed(now: Long, label: String) {
        val s = current ?: return
        s.clicks = true
        when (label.trim().lowercase()) {
            "abbrechen", "cancel" -> { s.cancelAt = now; s.last = now }
            "abgabe", "bestätigen", "deliver", "confirm" -> { s.sent = true; s.cancelAt = 0L }
            "zurück", "back" -> { s.sent = false; s.cancelAt = 0L }
        }
    }

    /** Call now and then: closes the session when the entry screens have been gone a few seconds. */
    fun tick(now: Long): Boolean = endIfIdle(now).or(done.removeAll { !it.shown && now - it.end > QUIET })

    private fun endIfIdle(now: Long): Boolean {
        val s = current ?: return false
        if (now - maxOf(s.last, s.startsAt) < IDLE) return false      // the countdown itself is no idle time
        close(now)
        return true
    }
    private fun close(now: Long) {
        val s = current ?: return
        current = null
        s.cancelled = s.cancelAt > 0
        // cancelled before any insulin ran: nothing of it is kept
        if (!s.cancelled || (s.delivering ?: 0.0) > 0) done += s
        done.removeAll { now - it.end > KEEP }
        while (done.size > 60) done.removeAt(0)
    }

    /**
     * The Information panel shows the last bolus. It proves an entry only when it is a different one than the panel showed
     * before: the same number as before may just as well be the bolus before. The same units as set: given. Fewer, after insulin
     * was seen running: stopped, and only what CamAPS reports counts.
     */
    fun confirmUnits(now: Long, units: Double): Boolean {
        if (current != null) close(now)      // the panel is open, so the entry is over
        val before = lastBolus; val beforeAt = lastBolusAt
        lastBolus = units; lastBolusAt = now
        if (before == null || abs(before - units) < 0.001 || units <= 0) return false
        fun same(a: Double?) = a != null && abs(a - units) < 0.06
        val open = done.filter { now - it.end < 40 * 60_000L && it.units != null }
        val equal = open.filter { !it.confirmed && same(it.units) }
        val sent = equal.filter { it.reached }
        // two that fit equally well: nobody knows which, so neither is called given
        val s = if (sent.isNotEmpty()) sent.singleOrNull() else equal.singleOrNull()?.takeIf { e ->
            !e.reached && now - beforeAt < 12 * 3_600_000L && done.none { it !== e && it.end in beforeAt..e.start } }
        if (s != null) { s.confirmed = true; s.carbsConfirmed = true; s.deliveredAt = s.end; return true }
        if (sent.isNotEmpty()) return false
        // the panel was first read while CamAPS was still giving it: the number has gone on since
        done.lastOrNull()?.takeIf { it.planned != null && now - it.end < 5 * 60_000L && it.units!! < units && units <= it.planned!! + 0.06 }?.let {
            if (same(it.planned)) { it.units = it.planned; it.planned = null; it.carbsConfirmed = true } else it.units = units
            return true
        }
        val part = open.lastOrNull()?.takeIf { !it.confirmed && (it.delivering ?: 0.0) > 0 && units < it.units!! } ?: return false
        part.planned = part.units; part.units = units; part.confirmed = true; part.deliveredAt = part.end
        return true
    }

    /** A marker on the graph (meal, correction...) matches an entry: same amounts, within ten minutes. */
    fun confirmMarker(at: Long, units: Double?, grams: Double?) = confirmMarkers(listOf(Triple(at, units, grams)))

    /** All markers (time, units, grams) of one reading of the graph: each one proves one entry, the most likely one. */
    fun confirmMarkers(markers: List<Triple<Long, Double?, Double?>>): Boolean {
        var changed = false
        val taken = mutableSetOf<EntrySession>()
        fun sameUnits(a: Double?, b: Double?) = a != null && b != null && abs(a - b) < 0.06
        fun sameGrams(a: Double?, b: Double?) = a != null && b != null && abs(a - b) < 0.6
        for ((at, units, grams) in markers) {
            if (units == null && grams == null) continue
            val near = done.filter { it !in taken && abs((it.deliveredAt ?: it.end) - at) < 10 * 60_000L }
            // without units on the marker only an entry without insulin fits
            val s = near.filter { (if (units == null) (it.units ?: 0.0) < 0.05 else sameUnits(it.units, units)) && (grams == null || sameGrams(it.carbs, grams)) }
                .sortedWith(compareBy({ !it.confirmed }, { !it.reached }, { it.cancelled }, { abs(it.end - at) })).firstOrNull()
            if (s != null) {
                taken += s
                if (s.confirmed && (s.carbsConfirmed || grams == null)) continue
                if (!s.confirmed) { s.confirmed = true; s.deliveredAt = at }
                if (grams != null || s.planned == null) s.carbsConfirmed = true
                changed = true; continue
            }
            // fewer units than were set, with insulin seen running: stopped halfway
            val part = near.filter { !it.confirmed && units != null && (it.delivering ?: 0.0) > 0 && units < (it.units ?: 0.0) &&
                (if (it.carbs == null) grams == null else sameGrams(it.carbs, grams)) }.minByOrNull { abs(it.end - at) } ?: continue
            taken += part
            part.planned = part.units; part.units = units; part.confirmed = true; part.carbsConfirmed = grams != null; part.deliveredAt = at
            changed = true
        }
        return changed
    }
}

/** the buttons in the live chip's notification (take a photo, use the grams, cancel) */
class CarbReceiver : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { CamapsScreen.carbAction(i.action ?: return) } }

internal object CamapsEntries {
    private const val PREFS = "camaps_entries"
    val log = EntryLog()
    private var loaded = false
    private fun load(c: Context) {
        if (loaded) return
        loaded = true
        val kept = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        // the last bolus as last read, from before this was followed too
        val own = c.getSharedPreferences("camaps_visible", Context.MODE_PRIVATE)
        log.lastBolus = (kept.getString("lastBolus", null) ?: own.getString("lastBolusUnits", null))?.toDoubleOrNull()
        log.lastBolusAt = if (kept.contains("lastBolus")) kept.getLong("lastBolusAt", 0) else own.getLong("lastBolusUnitsAt", 0)
        val old = runCatching { JSONArray(kept.getString("done", "[]")) }.getOrNull() ?: return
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
                confirmed = j.optBoolean("confirmed"); carbsConfirmed = j.optBoolean("carbsConfirmed", confirmed)
                sent = j.optBoolean("sent"); cancelled = j.optBoolean("cancelled"); if (!j.isNull("planned")) planned = j.getDouble("planned")
                if (!j.isNull("deliveredAt")) deliveredAt = j.getLong("deliveredAt")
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
        .put("delivering", s.delivering ?: JSONObject.NULL).put("planned", s.planned ?: JSONObject.NULL).put("short", s.short)
        .put("sent", s.sent || (s.review && !s.clicks)).put("cancelled", s.cancelled).put("carbsConfirmed", s.carbsConfirmed).put("confirmed", s.confirmed).put("deliveredAt", s.deliveredAt ?: JSONObject.NULL)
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
            .putString("ratios", JSONArray(rows.takeLast(600)).toString())
            .putString("lastBolus", log.lastBolus?.toString()).putLong("lastBolusAt", log.lastBolusAt).apply()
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
    @Volatile private var shownReady = false
    /** the photo's step for the chip (CarbCard); while there is one it goes before what is typed */
    @Volatile var photo: (() -> Pair<String, String>?)? = null
    init { GlucoseLive.extra = { liveNow(System.currentTimeMillis()) }; GlucoseLive.actions = ::liveActions }
    private fun liveActions(c: Context): List<Notification.Action> {
        if (Glucose.alarming(c)) return emptyList()
        val de = Locale.getDefault().language == "de"
        fun a(what: String, text: String) = Notification.Action.Builder(null, text, PendingIntent.getBroadcast(c, 7720 + what.hashCode() % 100,
            Intent(c, CarbReceiver::class.java).setAction(what), PendingIntent.FLAG_IMMUTABLE)).build()
        val cancel = a("cancel", if (de) "Abbrechen" else "Cancel")
        return when (CamapsScreen.carbPhase()) {
            CarbFlow.Phase.OFF -> if (CamapsScreen.carbReady()) listOf(a("photo", if (de) "Foto machen" else "Take a photo")) else emptyList()
            CarbFlow.Phase.RESULT -> listOf(a("use", if (de) "Übernehmen" else "Use it"), cancel)
            else -> listOf(cancel)
        }
    }
    /** the photo went a step on */
    fun liveChanged(c: Context) = liveCheck(c, System.currentTimeMillis())
    private fun liveNow(now: Long): Pair<String, String>? {
        photo?.invoke()?.let { return it }
        val s = log.current
        if (s == null && now - screenAt >= EntryLog.IDLE) return null
        return EntryLog.live(s, if (Locale.getDefault().language == "de") "IE" else "U")
    }
    private fun liveCheck(c: Context, now: Long) {
        // an alarm takes the chip back at once, whatever is open
        val l = if (Glucose.alarming(c)) null else liveNow(now)
        val ready = CamapsScreen.carbReady()
        if (l == shownLive && ready == shownReady) return
        shownReady = ready
        shownLive = l
        GlucoseLive.redraw(c)
    }

    @Synchronized fun feed(c: Context, now: Long, form: Map<String, Double>, lastBolusUnits: Double?, screen: Boolean = false, home: Boolean = false) {
        load(c)
        if (screen) screenAt = now
        var changed = log.feed(now, form, home)
        if (home && log.current == null) screenAt = 0L          // the main screen: the live bar goes back to the glucose at once
        if (lastBolusUnits != null) { val old = log.lastBolus; if (log.confirmUnits(now, lastBolusUnits) || old != lastBolusUnits) changed = true }
        if (changed) save(c)
        liveCheck(c, now)
    }
    /** a button of CamAPS the patient pressed */
    @Synchronized fun pressed(c: Context, label: String) { load(c); log.pressed(System.currentTimeMillis(), label) }
    /** whether an entry is open right now: only then are its numbers shown (CamapsScreen.readings) */
    @Synchronized fun typing() = log.current != null
    @Synchronized fun tick(c: Context, now: Long) {
        load(c)
        var changed = log.tick(now)
        // CamAPS's own "delivered" notifications prove an entry too
        if (log.done.any { !it.confirmed && now - it.end < 3_600_000L })
            if (log.confirmMarkers(Glucose.insulinDoses(c).filter { now - it.first < 2 * 3_600_000L }.map { Triple(it.first, it.second, null) })) changed = true
        if (changed) save(c)
        liveCheck(c, now)
    }
    @Synchronized fun confirmMarkers(c: Context, events: List<CamapsChart.Event>) {
        load(c)
        if (log.confirmMarkers(events.map { Triple(it.at, it.units, it.grams) })) save(c)
    }

    /** Newest first, with the one being typed right now on top. */
    @Synchronized fun state(c: Context, now: Long = System.currentTimeMillis()): JSONObject {
        load(c)
        val midnight = Calendar.getInstance().apply { timeInMillis = now; set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
        val today = log.done.filter { it.end >= midnight && it.confirmed && it.units != null }
        val rows = (listOfNotNull(log.current) + log.done.filter { it.shown }.reversed()).filter { now - it.end < EntryLog.KEEP }
        // the glucose when it was typed (from the history), for the pin on the graph
        val hist = GlucoHistory.read(c, now - EntryLog.KEEP - 3_600_000L, now)
        fun near(t: Long) = hist.minByOrNull { abs(it.first - t) }?.takeIf { abs(it.first - t) < 10 * 60_000L }?.second
        return JSONObject().put("profiles", runCatching { profilesUnlocked(c) }.getOrNull() ?: JSONObject()).put("sessions", JSONArray(rows.map { json(it).also { j ->
                // stopped halfway: the carbs are only what was typed until CamAPS's graph shows them, so nothing may take them as eaten
                if (it.confirmed && !it.carbsConfirmed && it.carbs != null) j.put("carbsSet", it.carbs).put("carbs", JSONObject.NULL) }.put("typing", it === log.current).put("glucose", near(it.start) ?: JSONObject.NULL) }))
            .put("patientUnitsToday", today.sumOf { it.units!! })
            .put("addedByPatientToday", today.sumOf { it.addedByPatient ?: 0.0 })
            .put("count", today.size)
    }
}
