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

class Problem(message: String) : Exception(message)
class Stopped : Exception("stopped")

// ---------- texts and formulas ----------
/** "{battery} %" puts a value in, "{= battery * 2}" works something out. Other braces (JSON) stay as they are. */
object Text {
    private val HOLE = Regex("""\{=([^{}]*)\}|\{([A-Za-z_][\w.]*)\}""")
    fun fill(s: String, get: (String) -> String?): String =
        if (!s.contains('{')) s else HOLE.replace(s) { m -> if (m.value.startsWith("{=")) Formula(m.groupValues[1], get).text() else get(m.groupValues[2]) ?: "" }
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
    fun global(name: String): String?
    fun setGlobal(name: String, value: String?)
    fun act(s: JSONObject, run: Run)                                                 // every step that isn't about order or variables
    fun place(id: String): Boolean?
    fun holiday(d: LocalDate): String = ""                                           // its name, "" on an ordinary day
    fun plug(c: JSONObject): Boolean = false                                         // a condition another app answers
    fun flow(id: String): JSONObject?
    fun now(): ZonedDateTime
    fun sleep(ms: Long)
}

class Run(val flow: JSONObject, val given: Map<String, String>, val host: Host, private val depth: Int = 0, private val parent: Run? = null) {
    val vars: MutableMap<String, String> = parent?.vars ?: java.util.concurrent.ConcurrentHashMap(given)
    @Volatile private var stop = false
    @Volatile var thread: Thread? = null
    private var steps = 0
    val stopped: Boolean get() = stop || parent?.stopped == true
    val name: String get() = flow.optString("name", "Shortcut")
    fun cancel() { stop = true; thread?.interrupt() }

    fun get(n: String): String? = vars[n] ?: host.global(n) ?: host.live(n)
    fun fill(s: String) = Text.fill(s, ::get)
    fun str(s: JSONObject, k: String, d: String = "") = fill(s.optString(k, d))
    fun num(s: JSONObject, k: String, d: Double): Double { val t = str(s, k); return if (t.isBlank()) d else Text.num(t) ?: throw Problem("“${t.take(40)}” isn't a number") }
    /** a value for the next steps: kept only during this run, unless the variable is one that stays */
    fun put(n: String, v: String) { if (n.isBlank()) return; if (!NAME.matches(n)) throw Problem("“$n” can't be a variable's name: letters, digits and _ only"); if (n !in vars && host.global(n) != null) host.setGlobal(n, v) else vars[n] = v }

    fun check(c: JSONObject): Boolean = when (c.optString("c")) {
        "time" -> Check.between(host.now().toLocalTime(), str(c, "from"), str(c, "to"))
        "days" -> host.now().dayOfWeek.value % 7 in Check.days(c)
        "place" -> { val at = host.place(c.optString("place")) ?: false; at == (c.optString("on", "at") == "at") }
        "holiday" -> host.holiday(host.now().toLocalDate()).isNotEmpty() == (c.optString("on", "yes") == "yes")
        "plug" -> host.plug(c)
        "expr" -> Text.truth(Formula(c.optString("e"), ::get).value())
        else -> Check.compare(str(c, "a"), c.optString("op", "is"), str(c, "b"))
    }
    fun checks(a: JSONArray?, any: Boolean): Boolean { val l = list(a); return l.isEmpty() || if (any) l.any(::check) else l.all(::check) }

    /** the whole shortcut */
    fun go() { thread = Thread.currentThread(); try { block(flow.optJSONArray("steps")) } catch (_: Enough) { } finally { thread = null } }
    private class Enough : Exception()                                               // the step "Stop here"

    private fun tick() { if (stopped) throw Stopped(); val top = root(); if (++top.steps > MAX) throw Problem("Stopped after $MAX steps: it looks like it goes round in circles") }
    private fun root(): Run = parent?.root() ?: this
    private fun pause(ms: Long) { var left = ms; while (left > 0) { if (stopped) throw Stopped(); val n = min(left, 1000L); try { host.sleep(n) } catch (_: InterruptedException) { throw Stopped() }; left -= n } }

    private fun block(a: JSONArray?) { for (s in list(a)) { tick(); if (s.optBoolean("off")) continue
        try { step(s) } catch (e: Exception) {
            if (e is Stopped || e is Enough) throw e
            if (e is InterruptedException || stopped) throw Stopped()
            if (!s.optBoolean("go")) { throw if (e is Problem) e else Problem(e.message ?: e.javaClass.simpleName) }          // "go on if this fails"
            vars["error"] = e.message ?: "failed"
        } } }

    private fun step(s: JSONObject) {
        when (s.optString("k")) {
            "note" -> {}
            "if" -> block(if (checks(s.optJSONArray("conds"), s.optBoolean("any"))) s.optJSONArray("then") else s.optJSONArray("else"))
            "repeat" -> { val n = num(s, "n", 1.0).toInt().coerceIn(0, 10000); for (i in 1..n) { vars["index"] = "$i"; tick(); block(s.optJSONArray("do")) } }
            "each" -> { val sep = s.optString("sep").ifEmpty { "\n" }; val l = str(s, "list").split(sep).map { it.trim() }.filter { it.isNotEmpty() }; val v = s.optString("as").ifBlank { "item" }
                for ((i, x) in l.withIndex()) { vars["index"] = "${i + 1}"; put(v, x); tick(); block(s.optJSONArray("do")) } }
            "while" -> while (checks(s.optJSONArray("conds"), s.optBoolean("any"))) { tick(); block(s.optJSONArray("do")) }
            "wait" -> pause((num(s, "secs", 1.0) * 1000).toLong().coerceIn(0, 24 * 3600_000L))
            "until" -> { val end = num(s, "max", 60.0); var gone = 0.0; vars["ok"] = "true"; while (!checks(s.optJSONArray("conds"), s.optBoolean("any"))) { if (gone >= end) { vars["ok"] = "false"; break }; pause(1000); gone++ } }
            "stop" -> throw Enough()
            "set" -> { val n = s.optString("name").trim(); if (!NAME.matches(n)) throw Problem("Give the variable a name: letters, digits and _ only"); val v = str(s, "value"); if (s.optBoolean("keep")) { host.setGlobal(n, v); vars.remove(n) } else put(n, v) }
            "unset" -> { val n = s.optString("name").trim(); vars.remove(n); host.setGlobal(n, null) }
            "add" -> { val n = s.optString("name").trim(); val old = get(n) ?: ""; put(n, if (old.isEmpty()) str(s, "value") else old + "\n" + str(s, "value")) }
            "run" -> { if (depth >= 8) throw Problem("Too many shortcuts inside each other"); val f = host.flow(s.optString("flow")) ?: throw Problem("The shortcut to run is gone"); Run(f, emptyMap(), host, depth + 1, this).go() }
            else -> host.act(s, this)
        }
    }
    companion object {
        const val MAX = 20000
        val NAME = Regex("""[A-Za-z_]\w{0,40}""")
        val ORDER = setOf("note", "if", "repeat", "each", "while", "wait", "until", "stop", "set", "unset", "add", "run")
        fun list(a: JSONArray?): List<JSONObject> = if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONObject(it) }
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
            "app" -> on(t, e, "open") && t.optString("app") == e["app"]
            "battery" -> { val l = t.optInt("level", 20); val a = e["from"]!!.toInt(); val b = e["to"]!!.toInt(); if (t.optString("dir", "below") == "below") a > l && b <= l else a < l && b >= l }
            "power", "net", "airplane", "headset", "screen", "near", "call", "flip" -> on(t, e, FIRST[type]!!)
            "wifi", "bt" -> on(t, e, "connect") && word(t.optString("name"), e["name"])
            "notif" -> (t.optString("app").isBlank() || t.optString("app") == e["app"]) && word(t.optString("title"), e["title"]) && word(t.optString("text"), e["text"])
            "light" -> { val l = t.optDouble("level", 10.0); val a = e["from"]!!.toDouble(); val b = e["to"]!!.toDouble(); if (t.optString("dir", "below") == "below") a > l && b <= l else a < l && b >= l }
            "steps" -> { val n = t.optInt("n", 10000); e["from"]!!.toInt() < n && e["to"]!!.toInt() >= n }
            "nfc" -> t.optString("tag").equals(e["tag"], true)
            "share" -> word(t.optString("text"), e["text"])
            "var" -> t.optString("name") == e["name"]
            "ring" -> on(t, e, "silent")
            "calendar" -> word(t.optString("text"), e["title"])
            "glucose" -> Sugar.key(t) in (e["hit"] ?: "").split("\n")
            "moving" -> t.optString("on", "walk") == e["on"]
            "music" -> on(t, e, "start") && word(t.optString("name"), e["title"] + " " + e["artist"])
            "wifinear", "btnear" -> on(t, e, "near") && t.optString("name").trim().equals(e["name"], true)
            "voice" -> t.optString("text").isNotBlank() && word(t.optString("text"), e["text"])
            "plug" -> on(t, e, "yes") && plugKey(t) == e["id"]
            "boot", "shake" -> true
            else -> false
        }
    }
    /** the same plug-in with the same settings */
    fun plugKey(t: JSONObject): String = t.optJSONObject("plug").let { p -> (p?.optString("pkg") ?: "") + "/" + (p?.optString("cls") ?: "") + "#" + (p?.optString("bundle") ?: "").hashCode() }
    private val FIRST = mapOf("power" to "plugged", "net" to "lost", "airplane" to "on", "headset" to "in", "screen" to "on", "near" to "near", "call" to "ring", "flip" to "down")
}
