package io.github.albatrossassistent.shortcuts

import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * What the glucose values mean, without any Android in it (tested on the PC). Everything inside is mg/dL, like in Gluco; what is
 * shown is in the unit chosen there. These triggers are for conveniences. The alarms are Gluco's alone, with its own rules.
 */
class Sugar(state: JSONObject, private val now: Long) {
    val mmol = state.optJSONObject("lock")?.optString("unit") == "mmol"
    /** oldest first: when, mg/dL */
    val readings: List<Pair<Long, Int>> = state.optJSONArray("readings").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONArray(it) }.map { it.optLong(0) to it.optInt(1) }.filter { it.second > 0 && it.first <= now + MIN }.sortedBy { it.first } }
    val last: Int? = if (state.isNull("last")) null else state.optInt("last").takeIf { it > 0 }
    val lastAt = state.optLong("lastAt")
    val age: Int? = if (last == null || lastAt <= 0) null else ((now - lastAt) / MIN).toInt().coerceAtLeast(0)
    /** nobody should act on an old value: after 15 minutes there is none */
    val fresh: Int? = last?.takeIf { (age ?: 999) < OLD }
    val alarming = state.optBoolean("alarming")
    private val screen = state.optJSONObject("camapsScreen"); private val since = state.opt("highSince"); private val lowSince = state.opt("lowSince")
    val rate: Double? = if (fresh == null || readings.size < 2) null else { val l = readings.last(); readings.lastOrNull { l.first - it.first >= 5 * MIN }?.takeIf { l.first - it.first <= 25 * MIN }?.let { (l.second - it.second) / ((l.first - it.first) / MIN.toDouble()) } }

    /** a number CamAPS FX showed (insulin, pump, sensor), with how many minutes ago it was read */
    private fun seen(key: String): Pair<Double, Double>? { for (g in listOf("readings", "notificationReadings")) screen?.optJSONObject(g)?.optJSONObject(key)?.let { val v = it.optDouble("value"); val m = (now - it.optLong("seenAt")) / MIN.toDouble(); if (!v.isNaN() && m >= 0) return v to m }; return null }
    private fun seen(key: String, atMost: Int, f: (Double, Double) -> Double = { v, _ -> v }) = seen(key)?.takeIf { it.second <= atMost }?.let { Text.show((f(it.first, it.second) * 100).roundToInt() / 100.0) } ?: ""
    fun show(mg: Double) = if (mmol) String.format(Locale.ROOT, "%.1f", mg / 18) else "${mg.roundToInt()}"

    fun value(n: String): String = when (n) {
        "glucose" -> fresh?.let { show(it.toDouble()) } ?: ""
        "glucose_last" -> last?.let { show(it.toDouble()) } ?: ""
        "glucose_unit" -> if (mmol) "mmol/L" else "mg/dL"
        "glucose_arrow" -> rate?.let { if (it >= 2) "↑" else if (it >= 1) "↗" else if (it <= -2) "↓" else if (it <= -1) "↘" else "→" } ?: ""
        "glucose_rate" -> rate?.let { (if (it > 0) "+" else "") + if (mmol) String.format(Locale.ROOT, "%.2f", it / 18) else Text.show((it * 10).roundToInt() / 10.0) } ?: ""
        "glucose_age" -> age?.toString() ?: ""
        "glucose_high_for" -> mins(since); "glucose_low_for" -> mins(lowSince)
        "glucose_average" -> if (readings.isEmpty()) "" else show(readings.map { it.second }.average())
        "glucose_lowest" -> readings.minOfOrNull { it.second }?.let { show(it.toDouble()) } ?: ""; "glucose_highest" -> readings.maxOfOrNull { it.second }?.let { show(it.toDouble()) } ?: ""
        "glucose_in_range" -> if (readings.isEmpty()) "" else "${(readings.count { it.second in 70..180 } * 100.0 / readings.size).roundToInt()}"
        "glucose_curve" -> readings.takeLast(80).joinToString(",") { show(it.second.toDouble()) }
        "glucose_alarm" -> if (alarming) "true" else "false"
        "insulin_active" -> seen("activeInsulin", 30); "insulin_rate" -> seen("infusionRate", 30); "insulin_today" -> seen("insulinToday", 180); "insulin_bolus" -> seen("lastBolusUnits", 1440)
        "carbs_seen" -> seen("carbsShown", 1440); "insulin_left" -> seen("reservoirUnits", 720); "pump_battery" -> seen("pumpBatteryPercent", 720)
        "pump_contact" -> seen("pumpContactMinutesAgo", 1440) { v, m -> v + m }.let(::whole)
        "sensor_hours" -> seen("sensorEndsInMinutes", 1440) { v, m -> ((v - m) / 60).coerceAtLeast(0.0) }.let { if (it.isEmpty()) "" else Text.show((it.toDouble() * 10).roundToInt() / 10.0) }
        "loop_mode" -> screen?.optJSONObject("texts")?.optJSONObject("loopMode")?.takeIf { now - it.optLong("seenAt") < 60 * MIN }?.optString("value") ?: ""
        else -> ""
    }
    private fun whole(s: String) = if (s.isEmpty()) "" else "${s.toDouble().roundToInt()}"
    private fun mins(at: Any?) = (at as? Number)?.toLong()?.takeIf { fresh != null && it > 0 }?.let { "${((now - it) / MIN).coerceAtLeast(0)}" } ?: ""

    /**
     * Which of the triggers fire now. mem remembers which are waiting: one fires when its line is crossed, and again only after the
     * value has clearly come back, so a value that dances around the line doesn't start it every five minutes.
     */
    fun hits(triggers: List<JSONObject>, mem: JSONObject): Set<String> {
        val out = HashSet<String>(); val keys = triggers.map(::key).toSet()
        for (k in mem.keys().asSequence().toList()) if (k.startsWith("glucose:") && k !in keys) mem.remove(k)
        for (t in triggers) {
            val k = key(t); if (k in out) continue; val first = !mem.has(k)
            fun line(is_: Boolean, back: Boolean) { if (is_) { if (!first && mem.optString(k) == "wait") out += k; mem.put(k, "done") } else if (back || first) mem.put(k, "wait") }
            when (t.optString("what", "below")) {
                "below" -> { val v = fresh ?: continue; val l = mg(t.optDouble("level", 100.0)); line(v <= l, v >= l + 8) }
                "above" -> { val v = fresh ?: continue; val l = mg(t.optDouble("level", 100.0)); line(v >= l, v <= l - 8) }
                "falls" -> { val r = rate ?: continue; val l = speed(t); line(r <= -l, r > -l / 2) }
                "rises" -> { val r = rate ?: continue; val l = speed(t); line(r >= l, r < l / 2) }
                "old" -> { val a = age ?: continue; val l = t.optInt("mins", 20); line(a >= l, a < l) }
                "alarm" -> line(alarming, !alarming)
                else -> { if (last == null) continue; val was = mem.optString(k); if (was != "$lastAt") { mem.put(k, "$lastAt"); if (was.isNotEmpty() && fresh != null) out += k } }
            }
        }
        return out
    }
    companion object {
        const val MIN = 60_000L; const val OLD = 15
        val NAMES = listOf("glucose", "glucose_unit", "glucose_arrow", "glucose_rate", "glucose_age", "glucose_last", "glucose_high_for", "glucose_low_for", "glucose_average", "glucose_lowest", "glucose_highest", "glucose_in_range", "glucose_curve", "glucose_alarm",
            "insulin_active", "insulin_rate", "insulin_today", "insulin_bolus", "insulin_left", "carbs_seen", "pump_battery", "pump_contact", "sensor_hours", "loop_mode")
        val WORDS = Regex("glucose|insulin_|carbs_seen|pump_|sensor_hours|loop_mode")
        /** a level under 34 can only be mmol/L */
        fun mg(v: Double) = if (v < 34) v * 18 else v
        /** a speed per minute: under 0.5 it can only be mmol/L */
        private fun speed(t: JSONObject) = abs(t.optDouble("rate", 2.0)).let { if (it < .5) it * 18 else it }.coerceAtLeast(.2)
        fun key(t: JSONObject): String { val w = t.optString("what", "below"); return "glucose:$w:" + when (w) { "below", "above" -> Text.show(t.optDouble("level", 100.0)); "falls", "rises" -> Text.show(t.optDouble("rate", 2.0)); "old" -> "${t.optInt("mins", 20)}"; else -> "" } }
    }
}

/** Public holidays, the same rules as Moonbase's (host/holidays.js). Germany is worked out here; other countries' lists are handed in. */
object Holidays {
    data class Day(val date: String, val name: String, val regions: List<String>?)
    val STATES = listOf("BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV", "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH")
    fun easter(y: Int): LocalDate { val a = y % 19; val b = y / 100; val c = y % 100; val d = b / 4; val e = b % 4; val f = (b + 8) / 25; val g = (b - f + 1) / 3; val h = (19 * a + b - d - g + 15) % 30; val i = c / 4; val k = c % 4; val l = (32 + 2 * e + 2 * i - h - k) % 7; val m = (a + 11 * h + 22 * l) / 451; val n = h + l - 7 * m + 114; return LocalDate.of(y, n / 31, n % 31 + 1) }
    fun germany(y: Int): List<Day> { val e = easter(y); fun d(m: Int, x: Int) = LocalDate.of(y, m, x)
        var buss = d(11, 22); while (buss.dayOfWeek.value != 3) buss = buss.minusDays(1)                               // the Wednesday before 23 November
        return listOf(Triple(d(1, 1), "Neujahr", ""), Triple(d(1, 6), "Heilige Drei Könige", "BW BY ST"), Triple(d(3, 8), "Internationaler Frauentag", "BE MV"), Triple(e.minusDays(2), "Karfreitag", ""), Triple(e, "Ostersonntag", "BB"), Triple(e.plusDays(1), "Ostermontag", ""), Triple(d(5, 1), "Tag der Arbeit", ""),
            Triple(e.plusDays(39), "Christi Himmelfahrt", ""), Triple(e.plusDays(49), "Pfingstsonntag", "BB"), Triple(e.plusDays(50), "Pfingstmontag", ""), Triple(e.plusDays(60), "Fronleichnam", "BW BY HE NW RP SL"), Triple(d(8, 15), "Mariä Himmelfahrt", "SL"), Triple(d(9, 20), "Weltkindertag", "TH"), Triple(d(10, 3), "Tag der Deutschen Einheit", ""),
            Triple(d(10, 31), "Reformationstag", "BB HB HH MV NI SN ST SH TH"), Triple(d(11, 1), "Allerheiligen", "BW BY NW RP SL"), Triple(buss, "Buß- und Bettag", "SN"), Triple(d(12, 25), "1. Weihnachtstag", ""), Triple(d(12, 26), "2. Weihnachtstag", "")).map { Day(it.first.toString(), it.second, it.third.split(" ").filter(String::isNotEmpty).ifEmpty { null }) } }
    /** the holiday on that day or "". cfg: {country, region, extra: [{from, to, name}]}; list: another country's days, null when not known */
    fun on(day: LocalDate, cfg: JSONObject, list: (String, Int) -> List<Day>?): String {
        val d = day.toString(); for (x in Run.list(cfg.optJSONArray("extra"))) { val from = x.optString("from"); if (from.isNotEmpty() && d >= from && d <= x.optString("to").ifEmpty { from }) return x.optString("name").ifBlank { "Day off" } }
        val c = country(cfg); val r = cfg.optString("region").uppercase()
        return (if (c == "DE") germany(day.year) else list(c, day.year))?.firstOrNull { it.date == d && (it.regions == null || r in it.regions) }?.name ?: ""
    }
    fun country(cfg: JSONObject) = cfg.optString("country").uppercase().takeIf { Regex("[A-Z]{2}").matches(it) } ?: "DE"
    /** the answer of date.nager.at */
    fun read(json: String): List<Day> { val a = JSONArray(json); return (0 until a.length()).map { a.getJSONObject(it) }.filter { h -> h.optJSONArray("types")?.let { t -> (0 until t.length()).any { t.optString(it) == "Public" } } ?: true }
        .map { h -> Day(h.getString("date"), h.optString("localName").ifBlank { h.optString("name") }, if (h.optBoolean("global", true)) null else h.optJSONArray("counties")?.let { t -> (0 until t.length()).map { t.optString(it).substringAfterLast('-') } }) } }
}
