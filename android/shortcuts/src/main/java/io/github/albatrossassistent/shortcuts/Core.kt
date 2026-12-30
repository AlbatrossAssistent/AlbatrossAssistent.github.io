package io.github.albatrossassistent.shortcuts

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.*

// The parts without Android in them: texts with {variables}, formulas, conditions, running the steps, and when a time is due next.
// Tested on the PC (src/test).

open class Problem(message: String) : Exception(message)
class Stopped : Exception("stopped")

// ---------- texts and formulas ----------
/** "{battery} %" puts a value in, "{= battery * 2}" works something out. Other braces (JSON) stay as they are. */
object Text {
    private val HOLE = Regex("""\{=([^{}]*)\}|\{([A-Za-z_][\w.]*)\}""")
    /** none: what a reader sees in place of an empty value ("N/A"). Never used in a formula */
    fun fill(s: String, none: (String) -> String? = { null }, get: (String) -> String?): String =
        if (!s.contains('{')) s else HOLE.replace(s) { m -> if (m.value.startsWith("{=")) Formula(m.groupValues[1], get).text() else (get(m.groupValues[2]) ?: "").ifEmpty { none(m.groupValues[2]) ?: "" } }
    fun show(v: Any?): String = when (v) {
        null -> ""
        is Double -> if (v.isNaN() || v.isInfinite()) throw Problem("That can't be worked out") else if (v == Math.rint(v) && abs(v) < 1e15) v.toLong().toString() else java.math.BigDecimal(v).round(java.math.MathContext(10)).stripTrailingZeros().toPlainString()
        else -> v.toString()
    }
    fun num(s: String): Double? = s.trim().replace(',', '.').removeSuffix("%").trim().toDoubleOrNull()?.takeIf { it.isFinite() }
    fun truth(v: Any?): Boolean = when (v) { null -> false; is Boolean -> v; is Double -> v != 0.0; else -> v.toString().trim().lowercase() !in setOf("", "0", "false", "no", "off") }
}

/** A small formula: numbers, 'texts', names of variables, + - * / % ^, comparisons, and / or / not, a ? b : c and functions. */
class Formula(private val src: String, private val get: (String) -> String?) {
    private class T(val k: Char, val s: String)                                   // n number, s text, i name, o operator, e end
    private val toks = ArrayList<T>(); private var p = 0
    private var depth = 0

    fun value(): Any { lex(); val v = ternary(); if (peek().k != 'e') bad(peek().s); return v }
    fun text(): String = Text.show(value())

    private fun bad(what: String): Nothing = throw Problem("The formula “${src.trim().take(60)}” isn't right" + if (what.isNotEmpty()) " at “$what”" else "")
    private fun lex() {
        var i = 0
        while (i < src.length) {
            val c = src[i]
            when {
                c.isWhitespace() -> i++
                c.isDigit() || (c == '.' && src.getOrNull(i + 1)?.isDigit() == true) -> { val a = i; while (i < src.length && (src[i].isDigit() || src[i] == '.')) i++; toks += T('n', src.substring(a, i)) }
                c == '\'' || c == '"' -> { val e = src.indexOf(c, i + 1); if (e < 0) bad(src.substring(i)); toks += T('s', src.substring(i + 1, e)); i = e + 1 }
                c.isLetter() || c == '_' -> { val a = i; while (i < src.length && (src[i].isLetterOrDigit() || src[i] == '_' || src[i] == '.')) i++; val w = src.substring(a, i); toks += when (w) { "and" -> T('o', "&&"); "or" -> T('o', "||"); "not" -> T('o', "!"); else -> T('i', w) } }
                else -> { val two = src.substring(i, min(i + 2, src.length)); if (two in OPS2) { toks += T('o', two); i += 2 } else if (c in "+-*/%^<>!=?:(),") { toks += T('o', if (c == '=') "==" else c.toString()); i++ } else bad(c.toString()) }
            }
        }
        toks += T('e', "")
    }
    private fun peek() = toks[p]
    private fun op(s: String): Boolean = if (peek().k == 'o' && peek().s == s) { p++; true } else false
    private fun need(s: String) { if (!op(s)) bad(peek().s) }

    private fun ternary(): Any { if (++depth > 60) bad(""); val a = or(); val r = if (op("?")) { val x = ternary(); need(":"); val y = ternary(); if (Text.truth(a)) x else y } else a; depth--; return r }
    private fun or(): Any { var a = and(); while (op("||")) { val b = and(); a = Text.truth(a) || Text.truth(b) }; return a }
    private fun and(): Any { var a = cmp(); while (op("&&")) { val b = cmp(); a = Text.truth(a) && Text.truth(b) }; return a }
    private fun cmp(): Any {
        val a = add()
        for (o in CMP) if (op(o)) { val b = add(); return Check.compare(Text.show(a), o, Text.show(b)) }
        return a
    }
    private fun add(): Any { var a = mul(); while (true) { a = if (op("+")) { val b = mul(); val x = n(a); val y = n(b); if (x != null && y != null) x + y else Text.show(a) + Text.show(b) } else if (op("-")) m(a) - m(mul()) else return a } }
    private fun mul(): Any { var a = pow(); while (true) { a = if (op("*")) m(a) * m(pow()) else if (op("/")) div(m(a), m(pow())) else if (op("%")) { val b = m(pow()); if (b == 0.0) throw Problem("Can't divide by 0"); ((m(a) % b) + b) % b } else return a } }
    private fun div(a: Double, b: Double) = if (b == 0.0) throw Problem("Can't divide by 0") else a / b
    private fun pow(): Any { val a = unary(); return if (op("^")) m(a).pow(m(pow())) else a }
    private fun unary(): Any = if (op("-")) -m(unary()) else if (op("!")) !Text.truth(unary()) else atom()
    private fun atom(): Any {
        val t = peek(); p++
        return when (t.k) {
            'n' -> t.s.toDoubleOrNull() ?: bad(t.s)
            's' -> t.s
            'i' -> if (peek().k == 'o' && peek().s == "(") { p++; val a = ArrayList<Any>(); if (!op(")")) { do a += ternary() while (op(",")); need(")") }; call(t.s, a) }
                   else when (t.s) { "true" -> true; "false" -> false; "pi" -> PI; else -> get(t.s) ?: "" }
            else -> if (t.k == 'o' && t.s == "(") { val v = ternary(); need(")"); v } else bad(t.s)
        }
    }
    private fun n(v: Any): Double? = when (v) { is Double -> v; is Boolean -> null; else -> Text.num(v.toString()) }
    private fun m(v: Any): Double = n(v) ?: throw Problem("“${Text.show(v).take(40)}” isn't a number")

    private fun call(f: String, a: List<Any>): Any {
        fun s(i: Int) = Text.show(a.getOrNull(i) ?: throw Problem("$f() needs more between its brackets"))
        fun d(i: Int) = m(a.getOrNull(i) ?: throw Problem("$f() needs more between its brackets"))
        return when (f) {
            "round" -> { val k = 10.0.pow(if (a.size > 1) d(1) else 0.0); Math.round(d(0) * k) / k }
            "floor" -> floor(d(0)); "ceil" -> ceil(d(0)); "abs" -> abs(d(0)); "sqrt" -> sqrt(d(0))
            "min" -> a.indices.minOf { d(it) }; "max" -> a.indices.maxOf { d(it) }
            "random" -> { val lo = ceil(min(d(0), d(1))).toLong(); val hi = floor(max(d(0), d(1))).toLong(); if (hi < lo) lo.toDouble() else (lo..hi).random().toDouble() }
            "len" -> s(0).length.toDouble()
            "upper" -> s(0).uppercase(); "lower" -> s(0).lowercase(); "trim" -> s(0).trim()
            "replace" -> s(0).replace(s(1), s(2))
            "part" -> { val t = s(0); val from = (d(1).toInt() - 1).coerceIn(0, t.length); val e = if (a.size > 2) (from + d(2).toInt()).coerceIn(from, t.length) else t.length; t.substring(from, e) }
            "split" -> { val sep = s(1).ifEmpty { "\n" }; s(0).split(sep).getOrNull(d(2).toInt() - 1)?.trim() ?: "" }
            "count" -> { val t = s(0); if (t.isEmpty()) 0.0 else t.split(if (a.size > 1) s(1).ifEmpty { "\n" } else "\n").size.toDouble() }
            "contains" -> s(0).contains(s(1), true); "starts" -> s(0).startsWith(s(1), true); "ends" -> s(0).endsWith(s(1), true)
            "match" -> rx(s(1)).find(s(0))?.let { it.groupValues.getOrNull(1) ?: it.value } ?: ""
            "json" -> Json.path(s(0), s(1))
            "encode" -> java.net.URLEncoder.encode(s(0), "UTF-8").replace("+", "%20")
            "default" -> if (s(0).isBlank()) s(1) else a[0]
            "now" -> Instant.now().epochSecond.toDouble()
            "date" -> { val pat = s(0); val at = if (a.size > 1) Instant.ofEpochSecond(d(1).toLong()) else Instant.now(); try { DateTimeFormatter.ofPattern(pat, Locale.getDefault()).format(at.atZone(ZoneId.systemDefault())) } catch (_: Exception) { throw Problem("“$pat” isn't a way to write a date (try d.M.yyyy or HH:mm)") } }
            "distance" -> Geo.meters(d(0), d(1), d(2), d(3))
            else -> throw Problem("There is no function $f()")
        }
    }
    companion object {
        private val OPS2 = setOf("&&", "||", "==", "!=", "<=", ">=")
        private val CMP = listOf("==", "!=", "<=", ">=", "<", ">")
        fun rx(s: String) = try { Regex(s, setOf(RegexOption.IGNORE_CASE)) } catch (_: Exception) { throw Problem("The pattern “${s.take(40)}” isn't right") }
    }
}

object Json {
    /** json text and "a.b[0].c" → the value as text; "" when it isn't there */
    fun path(text: String, path: String): String {
        var v: Any? = try { val t = text.trim(); if (t.startsWith("[")) JSONArray(t) else JSONObject(t) } catch (_: Exception) { throw Problem("The answer isn't JSON") }
        for (k in Regex("""[^.\[\]]+""").findAll(path).map { it.value }) v = when (v) { is JSONObject -> v.opt(k); is JSONArray -> k.toIntOrNull()?.let { i -> (v as JSONArray).opt(i) }; else -> null }
        return when (v) { null, JSONObject.NULL -> ""; is JSONArray -> { val l = v; if ((0 until l.length()).all { l.get(it) !is JSONObject && l.get(it) !is JSONArray }) (0 until l.length()).joinToString("\n") { Text.show((l.get(it) as? Number)?.toDouble() ?: l.get(it)) } else l.toString() }; is Number -> Text.show(v.toDouble()); else -> v.toString() }
    }
}

// ---------- conditions ----------
object Check {
    fun compare(a: String, op: String, b: String): Boolean {
        val x = Text.num(a); val y = Text.num(b); val both = x != null && y != null
        return when (op) {
            "==", "is" -> if (both) x == y else a.trim().equals(b.trim(), true)
            "!=", "not" -> !compare(a, "is", b)
            "<", "lt" -> if (both) x!! < y!! else if (a.isBlank() || b.isBlank()) false else a.compareTo(b, true) < 0
            ">", "gt" -> if (both) x!! > y!! else if (a.isBlank() || b.isBlank()) false else a.compareTo(b, true) > 0
            "<=" -> compare(a, "lt", b) || compare(a, "is", b)
            ">=" -> compare(a, "gt", b) || compare(a, "is", b)
            "has" -> a.contains(b, true)
            "hasnot" -> !a.contains(b, true)
            "match" -> Formula.rx(b).containsMatchIn(a)
            "empty" -> a.isBlank()
            "filled" -> a.isNotBlank()
            else -> throw Problem("Unknown comparison $op")
        }
    }
    /** "between" also works across midnight (22:00 to 06:00) */
    fun between(t: LocalTime, from: String, to: String): Boolean {
        val n = t.hour * 60 + t.minute; val a = mins(from) ?: return true; val b = mins(to) ?: return true
        return if (a <= b) n in a until b else n >= a || n < b
    }
    fun mins(s: String): Int? = Regex("""^(\d{1,2}):(\d\d)$""").find(s.trim())?.let { val h = it.groupValues[1].toInt(); val m = it.groupValues[2].toInt(); if (h < 24 && m < 60) h * 60 + m else null }
    fun days(o: JSONObject): Set<Int> { val a = o.optJSONArray("days") ?: return (0..6).toSet(); return (0 until a.length()).map { a.optInt(it, -1) }.filter { it in 0..6 }.toSet().ifEmpty { (0..6).toSet() } }     // 0 = Sunday, like Moonbase
}

// ---------- places on the earth, the sun ----------
object Geo {
    fun meters(a: Double, b: Double, c: Double, d: Double): Double { val r = PI / 180; val x = sin((c - a) * r / 2).pow(2) + cos(a * r) * cos(c * r) * sin((d - b) * r / 2).pow(2); return 2 * 6371e3 * asin(sqrt(min(1.0, x))) }
    /** how far outside an area [[lat, lon], ...] a point is, 0 inside (the same math as host/shortcuts.js) */
    fun outside(lat: Double, lon: Double, shape: JSONArray): Double {
        val kx = 111320 * cos(lat * PI / 180); val ky = 110540.0
        val q = (0 until shape.length()).map { val a = shape.getJSONArray(it); (a.getDouble(1) - lon) * kx to (a.getDouble(0) - lat) * ky }
        if (q.size < 3) return Double.MAX_VALUE
        var inside = false; var best = Double.MAX_VALUE
        for (i in q.indices) {
            val (xi, yi) = q[i]; val (xj, yj) = q[(i + q.size - 1) % q.size]
            if ((yi > 0) != (yj > 0) && 0 < (xj - xi) * (0 - yi) / (yj - yi) + xi) inside = !inside
            val dx = xi - xj; val dy = yi - yj; val l = dx * dx + dy * dy; val t = if (l > 0) (-(xj * dx + yj * dy) / l).coerceIn(0.0, 1.0) else 0.0
            best = min(best, hypot(xj + t * dx, yj + t * dy))
        }
        return if (inside) 0.0 else best
    }
    fun off(lat: Double, lon: Double, p: JSONObject): Double = p.optJSONArray("shape")?.let { outside(lat, lon, it) } ?: max(0.0, meters(lat, lon, p.getDouble("lat"), p.getDouble("lon")) - p.optDouble("r", 150.0))

    /** sunrise and sunset of a day (good to a minute or two); null in the midnight sun or the polar night */
    fun sun(day: LocalDate, lat: Double, lon: Double): Pair<Instant, Instant>? {
        val r = PI / 180; val n = (day.toEpochDay() + 0.5 + 2440587.5 - 2451545.0 + 0.0008).roundToLong(); val js = n - lon / 360; val m = (357.5291 + 0.98560028 * js) % 360
        val c = 1.9148 * sin(m * r) + 0.02 * sin(2 * m * r) + 0.0003 * sin(3 * m * r); val l = (m + c + 180 + 102.9372) % 360
        val jt = 2451545.0 + js + 0.0053 * sin(m * r) - 0.0069 * sin(2 * l * r); val d = asin(sin(l * r) * sin(23.4397 * r))
        val cw = (sin(-0.833 * r) - sin(lat * r) * sin(d)) / (cos(lat * r) * cos(d)); if (cw < -1 || cw > 1) return null
        val w = acos(cw) / r; fun at(j: Double) = Instant.ofEpochMilli(((j - 2440587.5) * 864e5).toLong())
        return at(jt - w / 360) to at(jt + w / 360)
    }
}

// ---------- the clock ----------
object Clock {
    val KINDS = setOf("time", "date", "every", "sun")
    /** the first time after `after` this trigger is due, or null */
    fun next(t: JSONObject, after: ZonedDateTime, here: Pair<Double, Double>?, holiday: (LocalDate) -> Boolean = { false }): ZonedDateTime? {
        val today = after.toLocalDate(); val hol = t.optString("hol"); val far = if (hol == "only") 400L else if (hol == "skip") 40L else 8L
        fun day(d: LocalDate) = when (hol) { "only" -> holiday(d); "skip" -> !holiday(d); else -> true }
        when (t.optString("t")) {
            "time" -> { val at = Check.mins(t.optString("at")) ?: return null; val days = Check.days(t)
                return (0L..far).asSequence().map { today.plusDays(it) }.filter { it.dayOfWeek.value % 7 in days && day(it) }.map { it.atTime(at / 60, at % 60).atZone(after.zone) }.firstOrNull { it.isAfter(after) } }
            "date" -> { val d = try { LocalDate.parse(t.optString("date")) } catch (_: Exception) { return null }; val at = Check.mins(t.optString("at")) ?: 540
                if (!t.optBoolean("yearly")) return d.atTime(at / 60, at % 60).atZone(after.zone).takeIf { it.isAfter(after) }
                return (0..8).mapNotNull { y -> try { LocalDate.of(today.year + y, d.month, d.dayOfMonth) } catch (_: Exception) { null } }.map { it.atTime(at / 60, at % 60).atZone(after.zone) }.firstOrNull { it.isAfter(after) } }
            "every" -> { val n = t.optInt("mins", 60).coerceIn(1, 1440); var x = after.withSecond(0).withNano(0)
                val since = x.hour * 60 + x.minute; x = x.plusMinutes((n - since % n).toLong()); if (x.toLocalDate() != today) x = today.plusDays(1).atStartOfDay(after.zone)
                // at the full multiples since midnight; outside the window: on to the next one inside it
                repeat(3000) { if (Check.between(x.toLocalTime(), t.optString("from"), t.optString("to"))) return x; val d = x.toLocalDate(); x = x.plusMinutes(n.toLong()); if (x.toLocalDate() != d) x = x.toLocalDate().atStartOfDay(after.zone) }
                return null }
            "sun" -> { val (lat, lon) = here ?: return null; val days = Check.days(t); val off = t.optLong("off", 0).coerceIn(-300, 300)
                return (-1L..8L).map { today.plusDays(it) }.filter { it.dayOfWeek.value % 7 in days }.mapNotNull { d -> Geo.sun(d, lat, lon)?.let { if (t.optString("ev") == "sunrise") it.first else it.second }?.atZone(after.zone)?.plusMinutes(off) }.firstOrNull { it.isAfter(after) } }
        }
        return null
    }
}

// ---------- running the steps ----------
/** what a run needs from the phone (Phone.kt); the tests have their own */
interface Host {
    fun live(name: String): String?                                                  // {battery}, {time} ...
    fun none(name: String): String? = null                                           // what stands in a shown text for this empty value
    fun global(name: String): String?
    fun setGlobal(name: String, value: String?)
    fun own(owner: String, name: String): String? = null                             // a variable that stays, but belongs to one shortcut
    fun setOwn(owner: String, name: String, value: String?) {}
    fun mins(state: String): Double? = null                                          // for how long something has been on (or off)
    fun app(id: String, what: String): Boolean = false                               // installed, open
    fun flowIs(id: String, what: String): Boolean = false                            // running, on
    fun act(s: JSONObject, run: Run)                                                 // every step that isn't about order or variables
    fun place(id: String): Boolean?
    fun holiday(d: LocalDate): String = ""                                           // its name, "" on an ordinary day
    fun plug(c: JSONObject): Boolean = false                                         // a condition another app answers
    fun flow(id: String): JSONObject?
    fun now(): ZonedDateTime
    fun sleep(ms: Long)
}

/**
 * Variables, nearest first: the shortcut's own local ones (listed in flow.vars, or handed to a sub-shortcut), those of this run (a
 * sub-shortcut shares them with the one that started it, unless apart), those that stay but belong to this shortcut and its
 * sub-shortcuts, those that stay for all, and the values of the phone.
 */
class Run(val flow: JSONObject, val given: Map<String, String>, val host: Host, private val depth: Int = 0, private val parent: Run? = null, apart: Boolean = false) {
    val vars: MutableMap<String, String> = if (parent != null && !apart) parent.vars else java.util.concurrent.ConcurrentHashMap(if (parent == null) given else emptyMap())
    private val mine: MutableMap<String, String> = java.util.concurrent.ConcurrentHashMap<String, String>()
    val owner: String = flow.optString("of").ifEmpty { flow.optString("id") }
    @Volatile var result = ""; private set
    /** a test: each step tells what it did. dry: nothing is really done, only worked out */
    @Volatile var trace: ((String, JSONObject, String, String) -> Unit)? = null
    var dry = false
    @Volatile private var stop = false
    @Volatile var thread: Thread? = null
    private var steps = 0
    val stopped: Boolean get() = stop || parent?.stopped == true
    val name: String get() = flow.optString("name", "Shortcut")
    fun cancel() { stop = true; thread?.interrupt() }

    init {
        if (parent != null) for ((n, v) in given) mine[n] = v
        for (v in list(flow.optJSONArray("vars"))) { val n = v.optString("name"); if (!NAME.matches(n)) continue
            if (v.optString("keep") == "true") { if (host.own(owner, n) == null) host.setOwn(owner, n, runCatching { fill(v.optString("value")) }.getOrDefault("")) }
            else mine[n] = given[n] ?: runCatching { fill(v.optString("value")) }.getOrDefault("") }
    }
    /** what a button of this shortcut hands on to the sub-shortcut it starts later */
    fun all(): Map<String, String> = vars + mine
    fun get(n: String): String? = mine[n] ?: vars[n] ?: host.own(owner, n) ?: host.global(n) ?: host.live(n)
    fun fill(s: String) = Text.fill(s, get = ::get)
    /** a text that is shown to somebody: a value that is not available says so */
    fun shown(s: JSONObject, k: String) = Text.fill(s.optString(k), host::none, ::get)
    fun str(s: JSONObject, k: String, d: String = "") = fill(s.optString(k, d))
    fun num(s: JSONObject, k: String, d: Double): Double { val t = str(s, k); return if (t.isBlank()) d else Text.num(t) ?: throw Problem("“${t.take(40)}” isn't a number") }
    /** a value for the next steps: kept only during this run, unless the variable is one that stays */
    fun put(n: String, v: String) { if (n.isBlank()) return; if (!NAME.matches(n)) throw Problem("“$n” can't be a variable's name: letters, digits and _ only"); 
        if (n in mine) mine[n] = v else if (n in vars || root().dry) vars[n] = v else if (host.own(owner, n) != null) host.setOwn(owner, n, v) else if (host.global(n) != null) host.setGlobal(n, v) else vars[n] = v }

    fun check(c: JSONObject): Boolean = when (c.optString("c")) {
        "time" -> Check.between(host.now().toLocalTime(), str(c, "from"), str(c, "to"))
        "days" -> host.now().dayOfWeek.value % 7 in Check.days(c)
        "place" -> { val at = host.place(c.optString("place")) ?: false; at == (c.optString("on", "at") == "at") }
        "holiday" -> host.holiday(host.now().toLocalDate()).isNotEmpty() == (c.optString("on", "yes") == "yes")
        "plug" -> host.plug(c)
        // nobody knows: then it is neither on nor off
        "state" -> { val s = c.optString("s"); val v = host.live(s) ?: ""; val m = num(c, "mins", 0.0); v.isNotBlank() && Text.truth(v) == (c.optString("on", "on") == "on") && (m <= 0 || (host.mins(s) ?: -1.0) >= m) }
        "range" -> { val v = Text.num(str(c, "a")); val lo = Text.num(str(c, "from")); val hi = Text.num(str(c, "to")); (v != null && v >= (lo ?: -Double.MAX_VALUE) && v <= (hi ?: Double.MAX_VALUE)) == (c.optString("on", "in") == "in") && v != null }
        "app" -> host.app(c.optString("app"), c.optString("is", "installed")) == (c.optString("on", "yes") == "yes")
        "flow" -> host.flowIs(c.optString("flow"), c.optString("is", "running")) == (c.optString("on", "yes") == "yes")
        "expr" -> Text.truth(Formula(c.optString("e"), ::get).value())
        else -> Check.compare(str(c, "a"), c.optString("op", "is"), str(c, "b"))
    }
    fun checks(a: JSONArray?, any: Boolean): Boolean { val l = list(a); return l.isEmpty() || if (any) l.any(::check) else l.all(::check) }

    /** the whole shortcut */
    fun go() { thread = Thread.currentThread(); try { block(flow.optJSONArray("steps"), "") } catch (_: Enough) { } finally { thread = null } }
    private class Enough : Exception()                                               // the step "Stop here"

    private fun tick() { if (stopped) throw Stopped(); val top = root(); if (++top.steps > MAX) throw Problem("Stopped after $MAX steps: it looks like it goes round in circles") }
    private fun root(): Run = parent?.root() ?: this
    /** started by a call or a message: names and texts of others are in it */
    val private: Boolean get() = root().given["trigger"].let { it == "msg" || it == "call" }
    private fun pause(ms: Long) { if (root().dry) return; var left = ms; while (left > 0) { if (stopped) throw Stopped(); val n = min(left, 1000L); try { host.sleep(n) } catch (_: InterruptedException) { throw Stopped() }; left -= n } }

    private fun tell(p: String, s: JSONObject, how: String, msg: String = "") { val t = root().trace ?: return
        val f = JSONObject(s.toString()); for (k in f.keys().asSequence().toList()) if (k != "code" && f.opt(k) is String) runCatching { f.put(k, fill(f.getString(k))) }; for (k in listOf("then", "else", "do")) f.remove(k); t(p, f, how, msg) }
    private fun block(a: JSONArray?, path: String) { for ((i, s) in list(a).withIndex()) { tick(); val p = (if (depth > 0) "$depth:" else "") + path + i; if (s.optBoolean("off")) { tell(p, s, "off"); continue }
        tell(p, s, "on")
        try { step(s, "$path$i"); tell(p, s, "ok") } catch (e: Exception) {
            if (e !is Stopped && e !is Enough) tell(p, s, "bad", e.message ?: "")
            if (e is Stopped || e is Enough) throw e
            if (e is InterruptedException || stopped) throw Stopped()
            if (!s.optBoolean("go")) { throw if (e is Problem) e else Problem(e.message ?: e.javaClass.simpleName) }          // "go on if this fails"
            vars["error"] = e.message ?: "failed"
        } } }

    private fun step(s: JSONObject, p: String) {
        when (s.optString("k")) {
            "note" -> {}
            "if" -> { var way = ""; block(if (checks(s.optJSONArray("conds"), s.optBoolean("any"))) s.optJSONArray("then").also { way = "then" } else s.optJSONArray("else").also { way = "else" }, "$p.$way.") }
            "repeat" -> { val n = num(s, "n", 1.0).toInt().coerceIn(0, 10000); for (i in 1..n) { vars["index"] = "$i"; tick(); block(s.optJSONArray("do"), "$p.do.") } }
            "each" -> { val sep = s.optString("sep").ifEmpty { "\n" }; val l = str(s, "list").split(sep).map { it.trim() }.filter { it.isNotEmpty() }; val v = s.optString("as").ifBlank { "item" }
                for ((i, x) in l.withIndex()) { vars["index"] = "${i + 1}"; put(v, x); tick(); block(s.optJSONArray("do"), "$p.do.") } }
            "while" -> while (checks(s.optJSONArray("conds"), s.optBoolean("any"))) { tick(); block(s.optJSONArray("do"), "$p.do."); if (root().dry) break }
            "wait" -> pause((num(s, "secs", 1.0) * 1000).toLong().coerceIn(0, 24 * 3600_000L))
            "until" -> { val end = if (root().dry) 0.0 else num(s, "max", 60.0); var gone = 0.0; vars["ok"] = "true"; while (!checks(s.optJSONArray("conds"), s.optBoolean("any"))) { if (gone >= end) { vars["ok"] = "false"; break }; pause(1000); gone++ } }
            "stop" -> throw Enough()
            "set" -> { val n = s.optString("name").trim(); if (!NAME.matches(n)) throw Problem("Give the variable a name: letters, digits and _ only"); val v = str(s, "value"); if (root().dry) put(n, v) else when (s.optString("keep")) { "true" -> { host.setGlobal(n, v); vars.remove(n); mine.remove(n) }; "own" -> { host.setOwn(owner, n, v); vars.remove(n); mine.remove(n) }; else -> put(n, v) } }
            "unset" -> { val n = s.optString("name").trim(); val had = mine.remove(n) ?: vars.remove(n); if (had == null && !root().dry) { if (host.own(owner, n) != null) host.setOwn(owner, n, null) else host.setGlobal(n, null) } }
            "add" -> { val n = s.optString("name").trim(); val old = get(n) ?: ""; put(n, if (old.isEmpty()) str(s, "value") else old + "\n" + str(s, "value")) }
            "run" -> { if (depth >= 8) throw Problem("Too many shortcuts inside each other"); val f = host.flow(s.optString("flow")) ?: throw Problem("The shortcut to run is gone")
                val r = Run(f, pairs(str(s, "with")), host, depth + 1, this, s.optBoolean("apart")); r.go(); s.optString("save").trim().let { if (it.isNotEmpty()) put(it, r.result) } }
            "return" -> { result = str(s, "value"); throw Enough() }
            else -> if (!root().dry) host.act(s, this)
        }
    }
    companion object {
        const val MAX = 20000
        val NAME = Regex("""[A-Za-z_]\w{0,40}""")
        val ORDER = setOf("note", "if", "repeat", "each", "while", "wait", "until", "stop", "set", "unset", "add", "run", "return")
        /** "name = value", one per line */
        fun pairs(t: String): Map<String, String> = t.lines().mapNotNull { l -> val n = l.substringBefore("=", "").trim(); if (NAME.matches(n)) n to l.substringAfter("=").trim() else null }.toMap()
        fun list(a: JSONArray?): List<JSONObject> = if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONObject(it) }
    }
}

// ---------- since when is it on ----------
/** Remembers for each thing that can be on or off since when it is. mem is kept by States.kt */
class Since(private val mem: JSONObject) {
    /** start: when that is known better than "since it was noticed". An unknown value (null) changes nothing */
    fun see(name: String, on: Boolean?, now: Long, start: Long? = null) {
        if (on == null) return; val m = mem.optJSONObject(name)
        if (m == null || m.optBoolean("v") != on) mem.put(name, JSONObject().put("v", on).put("at", start ?: now).put("first", m == null)) else if (start != null && abs(m.optLong("at") - start) > 90_000) m.put("at", start)
    }
    fun mins(name: String, now: Long): Double? = mem.optJSONObject(name)?.let { max(0.0, (now - it.optLong("at")) / 60_000.0) }
    /** which triggers fire: once for each time it goes on (or off). What was so already when the app began to look doesn't count as a change */
    fun hits(triggers: List<JSONObject>, now: Long, names: Collection<String>? = null): Set<String> {
        val out = HashSet<String>(); val done = mem.optJSONObject("fired") ?: JSONObject().also { mem.put("fired", it) }; val keys = triggers.map(::key).toSet()
        for (k in done.keys().asSequence().toList()) if (k !in keys && (names == null || k.split(":").getOrNull(1) in names)) done.remove(k)
        for (t in triggers) { val k = key(t); val m = mem.optJSONObject(t.optString("s")) ?: continue; val wait = t.optDouble("mins", 0.0); if (m.optBoolean("v") != (t.optString("on", "on") == "on")) continue
            val at = m.optLong("at"); if (now - at < wait * 60_000 || done.optLong(k) == at) continue; done.put(k, at); if (!m.optBoolean("first") || wait > 0) out += k }
        return out
    }
    companion object { fun key(t: JSONObject) = "state:${t.optString("s")}:${t.optString("on", "on")}:${Text.show(t.optDouble("mins", 0.0))}" }
}

// ---------- a shortcut as a short text, for a QR code ----------
object Small {
    const val HEAD = "moonbase-shortcuts:z:"
    fun pack(s: String): String { val d = java.util.zip.Deflater(9, true); d.setInput(s.toByteArray()); d.finish(); val o = java.io.ByteArrayOutputStream(); val b = ByteArray(8192); while (!d.finished()) o.write(b, 0, d.deflate(b)); d.end(); return HEAD + java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(o.toByteArray()) }
    /** the text in it, or null when it isn't one of ours (or far too large) */
    fun open(s: String): String? = try { val i = java.util.zip.Inflater(true); i.setInput(java.util.Base64.getUrlDecoder().decode(s.trim().also { require(it.startsWith(HEAD)) }.removePrefix(HEAD))); val o = java.io.ByteArrayOutputStream(); val b = ByteArray(8192)
        while (!i.finished()) { val n = i.inflate(b); if (n == 0 && (i.needsInput() || i.needsDictionary())) break; o.write(b, 0, n); require(o.size() < 2_000_000) }; val done = i.finished(); i.end(); if (done) o.toString("UTF-8") else null } catch (_: Exception) { null }
}

// ---------- a colour or a movement that follows a value ----------
object Rules {
    private val HEX = Regex("#[0-9a-fA-F]{6}")
    /** the first rule that fits, else null: its colour ("" none) and movement. A value that isn't known fits nothing (view.js, rule(), does the same) */
    fun pick(l: org.json.JSONArray?, fill: (String) -> String): Pair<String, String>? {
        for (r in Run.list(l).take(12)) { val a = fill(r.optString("a")).trim(); if (a.isEmpty() || a.startsWith("⚠")) continue; val b = fill(r.optString("b")).trim(); val x = Text.num(a); val y = Text.num(b); val fx = r.optString("fx").takeIf { it != "none" } ?: ""; val c = r.optString("color").takeIf(HEX::matches) ?: ""
            if (r.optString("op") == "mix") { val z = Text.num(fill(r.optString("to")).trim()); val d = r.optString("color2"); if (x == null || y == null || z == null || y == z || c.isEmpty() || !HEX.matches(d)) continue; return mix(c, d, ((x - y) / (z - y)).coerceIn(0.0, 1.0)) to fx }
            val fits = when (r.optString("op")) { "between" -> { val z = Text.num(fill(r.optString("to")).trim()); x != null && y != null && z != null && x >= minOf(y, z) && x <= maxOf(y, z) }; "is" -> Check.compare(a, "is", b); "not" -> Check.compare(a, "not", b); "has" -> b.isNotEmpty() && a.contains(b, true); "lt" -> x != null && y != null && x < y; else -> x != null && y != null && x > y }
            if (fits) return c to fx }
        return null
    }
    fun mix(a: String, b: String, f: Double) = "#" + listOf(1, 3, 5).joinToString("") { val x = a.substring(it, it + 2).toInt(16); val y = b.substring(it, it + 2).toInt(16); "%02X".format(Math.floor(x + (y - x) * f + .5).toInt()) }
}

// ---------- an alarm clock rings, is stopped or put off ----------
/** Fed with what Android shows: whether an alarm sound plays (or a clock shows its alarm), and when the next alarm clock is due */
class Bell(private var next: Long = 0) {
    private val due = ArrayDeque<Long>().apply { if (next > 0) addLast(next) }; private var had = 0L; private var ended = 0L; private var gone = 0L
    var rings = false; private set
    /** what rings: "clock" when an alarm clock was due just now, else "other" (a timer, another app) */
    var kind = "other"; private set
    /** the next alarm is at another time now. True: somebody set or changed it, it wasn't just its turn, and it wasn't put off */
    fun next(at: Long, now: Long): Boolean {
        if (at == next) return false; val was = next; next = at; if (was > 0 && was <= now + 5_000) gone = now; if (at > 0) { due.addLast(at); while (due.size > 6) due.removeFirst() }
        return !rings && now - ended > 15_000 && now - gone > 15_000
    }
    /** "ring", "stop" or "snooze" when something changed, else null */
    fun see(on: Boolean, now: Long): String? {
        if (on == rings) return null; rings = on
        if (on) { kind = if (due.any { now - it in -5_000..120_000 }) "clock" else "other"; had = next; return "ring" }
        ended = now; return if (kind == "clock" && next != had && next - now in 1..31 * 60_000L) "snooze" else "stop"
    }
}

// ---------- which event fits which trigger ----------
object Fits {
    private fun word(want: String, got: String?) = want.isBlank() || want.split("|").any { it.isNotBlank() && (got ?: "").contains(it.trim(), true) }
    private fun on(t: JSONObject, e: Map<String, String>, d: String) = t.optString("on", d) == e["on"]
    /** e: what happened (its values are also there for the steps, as {trigger...}) */
    fun ok(t: JSONObject, type: String, e: Map<String, String>): Boolean {
        if (t.optString("t") != type) return false
        return when (type) {
            "place" -> t.optString("place") == e["id"] && on(t, e, "arrive")
            "kind" -> t.optString("kind") == e["id"] && on(t, e, "arrive")
            "skiarea" -> on(t, e, "arrive") && word(t.optString("name"), e["name"])
            "app" -> on(t, e, "open") && t.optString("app") == e["app"]
            "battery" -> { val l = t.optInt("level", 20); val a = e["from"]!!.toInt(); val b = e["to"]!!.toInt(); if (t.optString("dir", "below") == "below") a > l && b <= l else a < l && b >= l }
            "power", "net", "airplane", "headset", "screen", "near", "flip" -> on(t, e, FIRST[type]!!)
            // a shortcut from before there was a "who" starts at once, as always; the others a moment later, when it is known who it is
            "call" -> on(t, e, FIRST[type]!!) && if (e["full"] == null) !t.has("who") else t.has("who") && (e["via"] != "app" || t.optBoolean("apps")) && Talk.fits(t.optString("who"), t.optString("person"), e["name"] ?: "", e["number"] ?: "", e["known"] ?: "")
            "msg" -> (t.optString("app").isBlank() || t.optString("app") == e["app"]) && t.optString("chat", "any").let { it == "any" || it == e["chat"] } && (t.optString("chat") == "direct" || word(t.optString("group"), e["group"])) && Talk.fits(t.optString("who", "any"), t.optString("person"), e["name"] ?: "", e["number"] ?: "", e["known"] ?: "") && word(t.optString("text"), e["text"])
            "wifi", "bt" -> on(t, e, "connect") && word(t.optString("name"), e["name"])
            "notif" -> (t.optString("app").isBlank() || t.optString("app") == e["app"]) && word(t.optString("title"), e["title"]) && word(t.optString("text"), e["text"])
            "light" -> { val l = t.optDouble("level", 10.0); val a = e["from"]!!.toDouble(); val b = e["to"]!!.toDouble(); if (t.optString("dir", "below") == "below") a > l && b <= l else a < l && b >= l }
            "steps" -> { val n = t.optInt("n", 10000); e["from"]!!.toInt() < n && e["to"]!!.toInt() >= n }
            "nfc" -> t.optString("tag").equals(e["tag"], true)
            "share" -> word(t.optString("text"), e["text"])
            "var" -> t.optString("name") == e["name"]
            "ring" -> on(t, e, "silent")
            "alarm" -> t.optString("on", "ring").let { w -> (w == e["on"] || w == "end" && (e["on"] == "stop" || e["on"] == "snooze")) && (e["on"] == "set" || t.optString("which", "clock") == "any" || e["kind"] == "clock") }
            // the first time after that hour: the time before was earlier (yesterday: below zero)
            "first" -> { val at = Check.mins(t.optString("at", "05:00")) ?: 300; (e["was"]?.toIntOrNull() ?: -1) < at && (e["now"]?.toIntOrNull() ?: 0) >= at }
            "vol", "heat" -> { val l = t.optDouble("level", 50.0); val a = e["from"]!!.toDouble(); val b = e["to"]!!.toDouble(); if (t.optString("dir", "above") == "below") a > l && b <= l else a < l && b >= l }
            "value" -> valueKey(t) in (e["hit"] ?: "").split("\n")
            "notifgone" -> (t.optString("app").isBlank() || t.optString("app") == e["app"]) && word(t.optString("text"), e["title"] + " " + e["text"])
            "calendar" -> word(t.optString("text"), e["title"])
            "glucose" -> Sugar.key(t) in (e["hit"] ?: "").split("\n")
            "moving" -> t.optString("on", "walk") == e["on"]
            "music" -> on(t, e, "start") && word(t.optString("name"), e["title"] + " " + e["artist"])
            "wifinear", "btnear" -> on(t, e, "near") && t.optString("name").trim().equals(e["name"], true)
            "photo" -> t.optString("what", "any").let { it == "any" || it == e["what"] } && word(t.optString("folder"), e["folder"])
            "voice" -> t.optString("text").isNotBlank() && word(t.optString("text"), e["text"])
            "plug" -> on(t, e, "yes") && plugKey(t) == e["id"]
            "state" -> Since.key(t) in (e["hit"] ?: "").split("\n")
            "loop" -> Sugar.key(t) in (e["hit"] ?: "").split("\n")
            "ski" -> t.optString("what", "start").let { w ->
                // a test from Moonbase Ski passes every name and colour; numbers go from 0 to very much, past every limit
                val any = e["test"] == "1"
                fun slope(n: String) = Regex("\\b(piste|slope)(?= ?\\d)", RegexOption.IGNORE_CASE).replace(n, "slope")      // "Piste 12" in a shortcut made before 1.9.1
                fun cross(l: Double) = (e["from"]?.toDoubleOrNull() ?: 0.0) < l && (e["to"]?.toDoubleOrNull() ?: 0.0) >= l
                fun named() = any || word(slope(t.optString("name")), slope(e["name"] ?: ""))
                fun colour() = any || t.optString("piste", "any").let { it == "any" || it == "" || it == e["piste"] }
                when (w) {
                    "stop", "longstop" -> e["on"] == "still" && cross(if (w == "stop") t.optDouble("mins", 5.0) else t.optDouble("long", 30.0))
                    "queue" -> e["on"] == "queue" && cross(t.optDouble("qmins", 10.0)) && named()
                    "fast" -> e["on"] == "fast" && cross(t.optDouble("speed", 60.0))
                    "lastlift" -> e["on"] == "clock" && cross((Check.mins(t.optString("close", "16:30")) ?: 990) - t.optDouble("margin", 15.0))
                    "summit" -> e["on"] == "summit" && named()
                    "newpiste" -> e["on"] == "newpiste" && named() && colour()
                    "fall" -> e["on"] == "fall"
                    in SkiDay.SPOTS -> w == e["on"] && named() && (!w.startsWith("piste") || colour())
                    else -> w == e["on"] && (w !in setOf("top", "drop", "count") || cross(t.optDouble("level", 0.0)))
                } }
            "boot", "shake", "zone" -> true
            else -> false
        }
    }
    fun valueKey(t: JSONObject): String = listOf(t.optString("a"), t.optString("op", "gt"), t.optString("b")).joinToString("\u0001") { it.replace("\n", " ") }
    /** the same plug-in with the same settings */
    fun plugKey(t: JSONObject): String = t.optJSONObject("plug").let { p -> (p?.optString("pkg") ?: "") + "/" + (p?.optString("cls") ?: "") + "#" + (p?.optString("bundle") ?: "").hashCode() }
    private val FIRST = mapOf("power" to "plugged", "net" to "lost", "airplane" to "on", "headset" to "in", "screen" to "on", "near" to "near", "call" to "ring", "flip" to "down")
}
