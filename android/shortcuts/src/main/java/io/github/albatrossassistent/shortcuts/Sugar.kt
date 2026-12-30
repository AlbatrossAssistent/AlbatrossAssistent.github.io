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
class Sugar(private val state: JSONObject, private val now: Long) {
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
    private fun seen(key: String): Pair<Double, Double>? = newest(key)?.let { it.optDouble("value") to (now - it.optLong("seenAt")) / MIN.toDouble() }?.takeIf { !it.first.isNaN() }?.let { it.first to it.second.coerceAtLeast(0.0) }
    /** seen in two places: the newest counts. Gluco (from 1.10) takes the number away when the other phone read it too long ago ("na"): then nobody knows it, and an even older one of this phone doesn't count */
    private fun newest(key: String): JSONObject? = listOf("readings", "notificationReadings", "latest").mapNotNull { screen?.optJSONObject(it)?.optJSONObject(key) }.filter { (!it.optDouble("value").isNaN() || it.optBoolean("na")) && now - it.optLong("seenAt") >= -2 * MIN }.maxByOrNull { it.optLong("seenAt") }
    /** the value is empty because it is "N/A". Only for texts somebody reads; triggers, conditions and formulas get the empty value */
    fun na(n: String) = (if (n == "loop_mode") mode() else SOURCE[n]?.let(::newest))?.optBoolean("na") == true && value(n).isEmpty()
    private fun seen(key: String, atMost: Int, f: (Double, Double) -> Double = { v, _ -> v }) = seen(key)?.takeIf { it.second <= atMost }?.let { Text.show((f(it.first, it.second) * 100).roundToInt() / 100.0) } ?: ""
    /** the mode CamAPS FX showed last, on this phone or (since Gluco 1.9.0) on the other one */
    private fun mode() = listOf("texts", "latestTexts").mapNotNull { screen?.optJSONObject(it)?.optJSONObject("loopMode") }.maxByOrNull { it.optLong("seenAt") }
    /** read on the other phone? */
    private fun afar(n: String): Boolean { val o = if (n == "loop_mode") mode() else SOURCE[n]?.let { screen?.optJSONObject("latest")?.optJSONObject(it) }?.takeIf { l -> val mine = listOf("readings", "notificationReadings").maxOf { screen?.optJSONObject(it)?.optJSONObject(SOURCE[n])?.optLong("seenAt") ?: 0L }; l.optLong("seenAt") > mine }; return o?.optBoolean("spare") == true }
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
        "boost", "easeoff" -> mode(n)?.let { "${it.first}" } ?: ""; "boost_left", "easeoff_left" -> mode(n.substringBefore('_'))?.second?.let { "$it" } ?: ""
        "auto_mode" -> seen("autoMode")?.takeIf { it.second <= 60 }?.let { "${it.first == 1.0}" } ?: ""
        // Counted when the screen was read. Read long ago, nobody knows what it is now
        "pump_ok" -> seen("pumpContactMinutesAgo")?.takeIf { it.second <= 60 }?.let { "${it.first <= 15}" } ?: ""
        "sensor_ok" -> age?.let { "${it < OLD}" } ?: ""
        "glucose_low" -> fresh?.let { "${it < 70}" } ?: ""; "glucose_high" -> fresh?.let { "${it > 180}" } ?: ""; "glucose_ok" -> fresh?.let { "${it in 70..180}" } ?: ""
        "insulin_more" -> change()?.let { "${it.first == "more"}" } ?: ""; "insulin_less" -> change()?.let { "${it.first == "less" || it.first == "off"}" } ?: ""
        "insulin_change" -> change()?.first ?: ""
        "insulin_usual" -> segment("usual")?.let { two(it) } ?: ""
        "glucose_target" -> seen("glucoseTarget")?.let { show(if (it.first < 35) it.first * 18 else it.first) } ?: ""
        "insulin_yesterday" -> seen("insulinYesterday", 1440)
        "bolus_last" -> bolus?.let { two(it.second) } ?: ""; "bolus_ago" -> bolus?.let { "${(now - it.first) / MIN}" } ?: ""
        "meal_carbs" -> meal?.let { two(it.second) } ?: ""; "meal_ago" -> meal?.let { "${(now - it.first) / MIN}" } ?: ""
        "sensor_days" -> since("sensorInsertedMinutes", 1440); "reservoir_days" -> since("reservoirFilledMinutes", 1440); "calibration_hours" -> since("lastCalibrationMinutes", 60)
        "glucose_in_30" -> ahead("in30"); "glucose_in_60" -> ahead("in60"); "glucose_in_120" -> ahead("in120")
        "glucose_soon_low" -> points.minOfOrNull { it.second }?.let { show(it.toDouble()) } ?: ""; "glucose_soon_high" -> points.maxOfOrNull { it.second }?.let { show(it.toDouble()) } ?: ""
        "low_in" -> points.firstOrNull { it.second < 70 }?.let { "${((it.first - now) / MIN).coerceAtLeast(0)}" } ?: ""; "high_in" -> points.firstOrNull { it.second > 180 }?.let { "${((it.first - now) / MIN).coerceAtLeast(0)}" } ?: ""
        "glucose_preview" -> points.joinToString(",") { show(it.second.toDouble()) }
        "glucose_curve_12" -> long.joinToString(",") { show(it.second.toDouble()) }
        "glucose_marks" -> marks(readings.takeLast(80)); "glucose_marks_12" -> marks(long)
        in STATS -> stats(n)
        "loop_mode" -> mode()?.takeIf { now - it.optLong("seenAt") < 60 * MIN }?.optString("value") ?: ""
        else -> ""
    }
    /** why a value is there or not, for the page that explains it: n, v, age in minutes (when known), last (what was read, when it is too old to use), why (never, old, stale, none, few, notnow, forecast, graph) */
    fun about(): JSONArray = JSONArray(NAMES.map { n -> val v = value(n); val j = JSONObject().put("n", n).put("v", v); val s = SOURCE[n]?.let(::seen); s?.let { j.put("age", it.second.toInt()) }; if (afar(n)) j.put("spare", true)
        if (v.isEmpty()) j.put("why", when {
            na(n) -> { j.put("age", ((now - (if (n == "loop_mode") mode() else newest(SOURCE[n]!!))!!.optLong("seenAt")) / MIN).toInt()); "na" }
            n in SOURCE -> if (s == null) "never" else { j.put("last", two(s.first)); "old" }
            n == "loop_mode" -> mode()?.let { j.put("last", it.optString("value")).put("age", ((now - it.optLong("seenAt")) / MIN).toInt()); "old" } ?: "never"
            n.startsWith("insulin_") -> if (read <= 0) "graph" else { j.put("age", ((now - read) / MIN).toInt()); if (now - read > 30 * MIN) "old" else "notnow" }
            n.startsWith("bolus_") || n.startsWith("meal_") -> if (read <= 0) "graph" else "notnow"
            n in STATS -> "few"; last == null -> "none"
            fresh == null -> { j.put("age", age ?: 0); "stale" }
            n in listOf("glucose_in_30", "glucose_in_60", "glucose_in_120", "glucose_soon_low", "glucose_soon_high", "glucose_preview") -> "forecast"
            n == "low_in" || n == "high_in" -> if (points.isEmpty()) "forecast" else "notnow"
            n == "glucose_rate" || n == "glucose_arrow" -> "few"; else -> "notnow" })
        j })
    private fun two(v: Double) = Text.show((v * 100).roundToInt() / 100.0)
    private fun since(key: String, unit: Int) = seen(key)?.let { Text.show(((it.first + it.second) / unit * 10).roundToInt() / 10.0) } ?: ""

    // ---------- Boost and Ease-off: CamAPS FX shows a timer beside them ----------
    private val timers = mapOf("boost" to "boostSecondsSeen", "easeoff" to "easeOffSecondsSeen")
    /** filled by learn(): which of the timers were seen counting up */
    private var up: Set<String> = emptySet()
    /** Whether a timer counts down (what is left) or up is worked out from two looks at it. mem keeps the last look. Until then: down */
    fun learn(mem: JSONObject) { val out = HashSet<String>()
        for ((n, key) in timers) { val s = seen(key); val m = mem.optJSONObject("timer_$n"); if (s != null) { val sec = s.first; val at = now - (s.second * MIN).toLong()
                val gone = if (m == null) 0.0 else (at - m.optLong("at")) / 1000.0; var dir = m?.optString("dir") ?: ""
                if (m != null && gone in 45.0..7200.0) { val d = sec - m.optDouble("sec"); if (abs(d - gone) < 40) dir = "up" else if (abs(d + gone) < 40) dir = "down" }
                if (m == null || gone >= 45 || gone < 0) mem.put("timer_$n", JSONObject().put("sec", sec).put("at", at).put("dir", dir)) else m.put("dir", dir)
                if (dir == "up") out += n } else if (m?.optString("dir") == "up") out += n }
        up = out }
    /** on or off, and how many minutes are left; null: not known. Off is only said when CamAPS's main screen was seen without it, or its time is over */
    fun mode(n: String): Pair<Boolean, Int?>? {
        val main = seen("autoMode")?.second; val s = seen(timers[n] ?: return null) ?: return if (main != null && main <= 30) false to null else null
        if (main != null && main < s.second - 1.2) return if (main <= 30) false to null else null
        if (n in up) return if (s.second <= 30) true to null else null
        val left = s.first / 60 - s.second; return if (left > 0) true to Math.ceil(left).toInt() else if (left > -30 || (main ?: 999.0) <= 30) false to null else null
    }
    /** since when, where the values themselves tell it */
    fun start(n: String): Long? = when (n) {
        "boost", "easeoff" -> if (n in up && mode(n)?.first == true) seen(timers[n]!!)?.let { now - (it.second * MIN).toLong() - (it.first * 1000).toLong() } else null
        "insulin_more", "insulin_less" -> change()?.second?.takeIf { value(n) == "true" }
        "glucose_low" -> run { it < 70 }; "glucose_high" -> run { it > 180 }; "glucose_ok" -> run { it in 70..180 }
        else -> null
    }
    private fun run(f: (Int) -> Boolean): Long? { if (fresh == null) return null; val want = f(fresh); var at: Long? = null; for ((t, v) in readings.asReversed()) if (f(v) == want) at = t else break; return at }

    // ---------- what CamAPS's graph showed: boluses, meals, more or less insulin than usual ----------
    private val wide = screen?.optJSONObject("wide")
    private fun amounts(key: String): List<Pair<Long, Double>> = (Run.list(wide?.optJSONArray("events")).filter { !it.isNull(key) }.map { it.optLong("at") to it.optDouble(key) } +
        Run.list(screen?.optJSONObject("entries")?.optJSONArray("sessions")).filter { it.optBoolean("confirmed") }.mapNotNull { s -> val k = if (key == "units") "units" else "carbs"; if (s.isNull(k)) null else (if (s.isNull("deliveredAt")) s.optLong("end") else s.optLong("deliveredAt")) to s.optDouble(k) })
        .filter { it.second > 0 && it.first in 1..now }.sortedBy { it.first }.fold(ArrayList()) { l, x -> if (l.isEmpty() || x.first - l.last().first > 5 * MIN) l += x; l }
    val boluses by lazy { amounts("units") }; val meals by lazy { amounts("grams") }
    private val bolus get() = boluses.lastOrNull(); private val meal get() = meals.lastOrNull()
    private val read = wide?.optJSONObject("rates")?.optLong("readAt") ?: 0L
    private fun change(): Pair<String, Long>? { if (now - read > 30 * MIN) return null
        val l = Run.list(wide?.optJSONObject("basal")?.optJSONArray("changes")).filter { it.optLong("start") <= now && it.optLong("end") >= now - 6 * MIN }.maxByOrNull { it.optLong("start") }; return if (l == null) "usual" to read else l.optString("kind") to l.optLong("start") }
    private fun segment(k: String) = Run.list(wide?.optJSONObject("rates")?.optJSONArray(k)).firstOrNull { now >= it.optLong("start") && now < it.optLong("end") }?.optDouble("rate")

    // ---------- the forecast and the longer look back: worked out by Gluco (from version 1.8) ----------
    private val soon = state.optJSONObject("forecast")?.takeIf { fresh != null && now - it.optLong("from") < OLD * MIN }
    val points: List<Pair<Long, Int>> = soon?.optJSONArray("points").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONArray(it) }.map { it.optLong(0) to it.optInt(1) }.filter { it.first > now - 5 * MIN && it.first <= now + 125 * MIN }.let { l -> var t = 0L; l.filter { p -> (p.first - t >= 5 * MIN - 1000).also { if (it) t = p.first } } } }
    private fun ahead(k: String) = soon?.takeIf { !it.isNull(k) }?.let { show(it.optDouble(k)) } ?: ""
    /** the forecast so many minutes ahead, mg/dL */
    fun at(mins: Int): Int? = points.lastOrNull { it.first <= now + mins * MIN }?.takeIf { points.last().first >= now + (mins - 8) * MIN }?.second
    val long: List<Pair<Long, Int>> by lazy { state.optJSONArray("curve").let { a -> if (a == null) readings else (0 until a.length()).mapNotNull { a.optJSONArray(it) }.map { it.optLong(0) to it.optInt(1) } } }
    private fun stats(n: String): String { val (day, what) = n.split("_", limit = 2); val j = state.optJSONObject("stats")?.optJSONObject(day)?.takeIf { it.optInt("n") > 0 } ?: return ""; return when (what) { "average", "lowest", "highest" -> show(j.optDouble(what)); else -> "${j.optDouble(what).roundToInt()}" } }
    /** where on the curve something happened: "0.42:💉 2.5" */
    private fun marks(l: List<Pair<Long, Int>>): String { if (l.size < 2) return ""; val a = l.first().first; val len = (l.last().first - a).toDouble()
        val b = state.optJSONArray("boosts").let { x -> if (x == null) emptyList() else (0 until x.length()).map { x.optLong(it) to "🚀" } }
        return (boluses.map { it.first to "💉 " + two(it.second) } + meals.map { it.first to "🍽 " + two(it.second) } + b).filter { it.first in a..l.last().first }.sortedBy { it.first }.joinToString(",") { String.format(Locale.ROOT, "%.3f:%s", (it.first - a) / len, it.second) } }
    private fun whole(s: String) = if (s.isEmpty()) "" else "${s.toDouble().roundToInt()}"
    private fun mins(at: Any?) = (at as? Number)?.toLong()?.takeIf { fresh != null && it > 0 }?.let { "${((now - it) / MIN).coerceAtLeast(0)}" } ?: ""

    /**
     * Which of the triggers fire now. mem remembers which are waiting: one fires when its line is crossed, and again only after the
     * value has clearly come back, so a value that dances around the line doesn't start it every five minutes.
     */
    fun hits(triggers: List<JSONObject>, mem: JSONObject): Set<String> {
        val out = HashSet<String>(); val keys = triggers.map(::key).toSet()
        for (k in mem.keys().asSequence().toList()) if ((k.startsWith("glucose:") || k.startsWith("loop:")) && k !in keys) mem.remove(k)
        for (t in triggers) {
            val k = key(t); if (k in out) continue; val first = !mem.has(k)
            fun line(is_: Boolean, back: Boolean) { if (is_) { if (!first && mem.optString(k) == "wait") out += k; mem.put(k, "done") } else if (back || first) mem.put(k, "wait") }
            if (t.optString("t") == "loop") { val v = when (t.optString("what", "bolus")) { "sensor" -> value("sensor_hours"); "reservoir" -> value("insulin_left"); "pump" -> value("pump_battery"); else -> "" }.toDoubleOrNull(); val l = t.optDouble("level", 0.0)
                when (t.optString("what", "bolus")) { "sensor", "reservoir", "pump" -> if (v != null) line(v <= l, v > l * 1.1 + 1)
                    "soonlow" -> at(t.optInt("mins", 30))?.let { line(it <= mg(l), it >= mg(l) + 12) }; "soonhigh" -> at(t.optInt("mins", 30))?.let { line(it >= mg(l), it <= mg(l) - 12) }
                    // a new bolus or meal; one from long ago, found in the graph later, doesn't count
                    else -> { val x = if (t.optString("what") == "meal") meal else bolus; val was = mem.optLong(k, -1); val at = x?.first ?: 0L; if (at > was + 6 * MIN) { mem.put(k, at); if (was >= 0 && now - at < 30 * MIN) out += k } else if (was < 0) mem.put(k, at) } }
                continue }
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
            "insulin_active", "insulin_rate", "insulin_today", "insulin_bolus", "insulin_left", "carbs_seen", "pump_battery", "pump_contact", "sensor_hours", "loop_mode",
            "boost", "boost_left", "easeoff", "easeoff_left", "auto_mode", "pump_ok", "sensor_ok", "glucose_low", "glucose_high", "glucose_ok", "insulin_more", "insulin_less", "insulin_change", "insulin_usual", "insulin_yesterday", "glucose_target", "bolus_last", "bolus_ago", "meal_carbs", "meal_ago", "sensor_days", "reservoir_days", "calibration_hours",
            "glucose_in_30", "glucose_in_60", "glucose_in_120", "glucose_soon_low", "glucose_soon_high", "low_in", "high_in", "glucose_preview", "glucose_curve_12", "glucose_marks", "glucose_marks_12") + STATS
        val STATS get() = listOf("today", "yesterday", "week").flatMap { d -> listOf("average", "lowest", "highest", "in_range", "low", "high").map { "${d}_$it" } }
        /** the number in CamAPS FX a value comes from */
        private val SOURCE = mapOf("insulin_active" to "activeInsulin", "insulin_rate" to "infusionRate", "insulin_today" to "insulinToday", "insulin_yesterday" to "insulinYesterday", "insulin_bolus" to "lastBolusUnits", "carbs_seen" to "carbsShown", "insulin_left" to "reservoirUnits", "pump_battery" to "pumpBatteryPercent", "pump_contact" to "pumpContactMinutesAgo", "pump_ok" to "pumpContactMinutesAgo",
            "sensor_hours" to "sensorEndsInMinutes", "sensor_days" to "sensorInsertedMinutes", "reservoir_days" to "reservoirFilledMinutes", "calibration_hours" to "lastCalibrationMinutes", "glucose_target" to "glucoseTarget", "auto_mode" to "autoMode", "boost" to "boostSecondsSeen", "boost_left" to "boostSecondsSeen", "easeoff" to "easeOffSecondsSeen", "easeoff_left" to "easeOffSecondsSeen")
        /** what can be on or off */
        val STATES = listOf("boost", "easeoff", "auto_mode", "glucose_alarm", "glucose_low", "glucose_high", "glucose_ok", "insulin_more", "insulin_less", "pump_ok", "sensor_ok")
        val WORDS = Regex("glucose|insulin_|carbs_seen|pump_|sensor_|loop_mode|boost|easeoff|auto_mode|bolus_|meal_|reservoir_|calibration_|low_in|high_in|today_|yesterday_|week_")
        /** a level under 34 can only be mmol/L */
        fun mg(v: Double) = if (v < 34) v * 18 else v
        /** a speed per minute: under 0.5 it can only be mmol/L */
        private fun speed(t: JSONObject) = abs(t.optDouble("rate", 2.0)).let { if (it < .5) it * 18 else it }.coerceAtLeast(.2)
        fun key(t: JSONObject): String { if (t.optString("t") == "loop") return "loop:${t.optString("what", "bolus")}:${Text.show(t.optDouble("level", 0.0))}:${t.optInt("mins", 30)}"; val w = t.optString("what", "below"); return "glucose:$w:" + when (w) { "below", "above" -> Text.show(t.optDouble("level", 100.0)); "falls", "rises" -> Text.show(t.optDouble("rate", 2.0)); "old" -> "${t.optInt("mins", 20)}"; else -> "" } }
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
