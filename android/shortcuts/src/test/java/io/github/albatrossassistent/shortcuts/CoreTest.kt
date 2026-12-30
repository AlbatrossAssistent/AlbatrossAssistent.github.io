package io.github.albatrossassistent.shortcuts

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime

class CoreTest {
    private val berlin = ZoneId.of("Europe/Berlin")
    private fun at(s: String) = ZonedDateTime.of(java.time.LocalDateTime.parse(s), berlin)
    private val vals = mapOf("battery" to "42", "name" to "Ada", "list" to "milk\nbread\neggs", "money" to "5 $1 \\ x", "js" to """{"a":{"b":[1,{"c":"hi"}]},"n":2.50,"l":["x","y"]}""")
    private fun f(s: String) = Text.fill(s) { vals[it] }
    private fun fails(m: String, b: () -> Unit) { try { b() } catch (e: Problem) { assertTrue(e.message, e.message!!.contains(m)); return }; fail("should fail with $m") }

    @Test fun texts() {
        assertEquals("Hi Ada, 42 %", f("Hi {name}, {battery} %"))
        assertEquals("nothing: .", f("nothing: {nobody}."))
        assertEquals("""{"text": "Ada", "n": {}}""", f("""{"text": "{name}", "n": {}}"""))
        assertEquals("5 $1 \\ x", f("{money}"))
    }
    /** the checker for texts (assets/check.js) works these out itself: test/shortcuts-lang.js asks it the same questions */
    @Test fun likeTheChecker() {
        val j = JSONObject(java.io.File("../../test/shortcuts-check.json").readText()); val v = j.getJSONObject("values"); fun each(k: String) = j.getJSONArray(k).let { a -> (0 until a.length()).map { a.get(it) } }
        val bad = ArrayList<String>()
        for (x in each("texts")) { x as JSONArray; val got = try { Text.fill(x.getString(0)) { v.optString(it, null) } } catch (_: Problem) { null }; val want = if (x.isNull(1)) null else x.getString(1); if (got != want) bad += "${x.getString(0)}: $got, not $want" }
        for (x in each("compares")) { x as JSONArray; if (Check.compare(x.getString(0), x.getString(1), x.getString(2)) != x.getBoolean(3)) bad += "$x" }
        for (x in each("runs")) { x as JSONObject; val h = Fake(mapOf("sub" to JSONObject().put("id", "sub").put("steps", x.optJSONArray("sub") ?: JSONArray()))); val r = Run(JSONObject().put("name", "t").put("steps", x.getJSONArray("steps")), emptyMap(), h); r.go()
            val want = x.getJSONObject("vars").let { o -> o.keys().asSequence().associateWith { o.getString(it) } }; if (r.vars.toMap() != want) bad += "${r.vars}, not $want" }
        assertEquals("", bad.joinToString("\n"))
    }
    @Test fun formulas() {
        for ((q, a) in listOf("1 + 2 * 3" to "7", "(1+2)*3" to "9", "2^3^2" to "512", "-3 + 5" to "2", "7 % 3" to "1", "0.1 + 0.2" to "0.3", "10 / 4" to "2.5",
            "battery * 2" to "84", "battery > 40 and name = 'ada'" to "true", "battery < 40 || !(1 = 2)" to "true", "battery > 50 ? 'full' : 'low'" to "low",
            "'a' + 1" to "a1", "'1' + 1" to "2", "round(3.14159, 2)" to "3.14", "len(name)" to "3", "upper(name) + '!'" to "ADA!", "split(list, '', 2)" to "bread", "count(list)" to "3",
            "part('abcdef', 2, 3)" to "bcd", "match('Code: 4711 ok', '(\\d+)')" to "4711", "json(js, 'a.b[1].c')" to "hi", "json(js, 'n')" to "2.5", "json(js, 'l')" to "x\ny", "json(js, 'no.such')" to "",
            "default(nobody, 'x')" to "x", "max(1, battery, 7)" to "42", "replace('a.b', '.', '-')" to "a-b", "encode('a b&ü')" to "a%20b%26%C3%BC", "contains(name, 'D')" to "true", "1000000 * 1000000" to "1000000000000"))
            assertEquals(q, a, Formula(q) { vals[it] }.text())
        fails("divide by 0") { Formula("1/0") { null }.text() }; fails("isn't right") { Formula("1 +") { null }.text() }; fails("isn't right") { Formula("(1") { null }.text() }
        fails("isn't a number") { Formula("name * 2") { vals[it] }.text() }; fails("no function") { Formula("boom(1)") { null }.text() }; fails("isn't right") { Formula("(".repeat(500)) { null }.text() }
    }
    @Test fun comparing() {
        assertTrue(Check.compare("9", "lt", "10")); assertTrue(Check.compare("5,5", "gt", "5.4")); assertTrue(Check.compare("Home", "is", "home")); assertFalse(Check.compare("", "lt", "10"))
        assertTrue(Check.compare("abc", "has", "B")); assertTrue(Check.compare("", "empty", "")); assertTrue(Check.compare("a1", "match", "\\d")); assertTrue(Check.compare("80 %", "is", "80"))
        assertTrue(Check.between(LocalTime.of(23, 0), "22:00", "06:00")); assertTrue(Check.between(LocalTime.of(5, 59), "22:00", "06:00")); assertFalse(Check.between(LocalTime.of(6, 0), "22:00", "06:00")); assertFalse(Check.between(LocalTime.of(12, 0), "13:00", "14:00"))
    }
    private fun next(t: String, after: String) = Clock.next(JSONObject(t), at(after), 52.52 to 13.4)?.toLocalDateTime()?.toString()
    @Test fun clock() {
        // 2026-12-25 is a Friday (5)
        assertEquals("2026-12-25T09:30", next("""{"t":"time","at":"09:30"}""", "2026-12-25T09:29:59")); assertEquals("2026-12-26T09:30", next("""{"t":"time","at":"09:30"}""", "2026-12-25T09:30:00"))
        assertEquals("2026-12-28T07:00", next("""{"t":"time","at":"07:00","days":[1,2,3,4,5]}""", "2026-12-25T08:00:00")); assertEquals("2027-01-01T07:00", next("""{"t":"time","at":"07:00","days":[5]}""", "2026-12-25T08:00:00"))
        assertEquals("2026-12-25T10:15", next("""{"t":"every","mins":15}""", "2026-12-25T10:00:00")); assertEquals("2026-12-26T00:00", next("""{"t":"every","mins":50}""", "2026-12-25T23:30:00"))
        assertEquals("2026-12-26T08:00", next("""{"t":"every","mins":60,"from":"08:00","to":"20:00"}""", "2026-12-25T19:30:00")); assertEquals("2026-12-25T10:01", next("""{"t":"every","mins":1}""", "2026-12-25T10:00:30"))
        assertEquals("2027-05-01T08:00", next("""{"t":"date","date":"2020-05-01","at":"08:00","yearly":true}""", "2026-12-25T10:00:00")); assertNull(next("""{"t":"date","date":"2020-05-01","at":"08:00"}""", "2026-12-25T10:00:00")); assertEquals("2028-02-29T09:00", next("""{"t":"date","date":"2024-02-29","at":"09:00","yearly":true}""", "2026-12-25T10:00:00"))
        // the hour that doesn't exist in March, and one that comes twice in October: due once
        assertEquals("2026-03-29T03:30", next("""{"t":"time","at":"02:30"}""", "2026-03-29T00:00:00")); assertEquals("2026-10-26T02:30", next("""{"t":"time","at":"02:30"}""", "2026-10-25T02:30:00"))
        assertNull(next("""{"t":"time","at":"25:00"}""", "2026-12-25T10:00:00")); assertNull(next("""{"t":"shake"}""", "2026-12-25T10:00:00"))
    }
    @Test fun sun() {
        // Berlin, 21 June 2026: up about 4:43, down about 21:33
        val (up, down) = Geo.sun(LocalDate.of(2026, 6, 21), 52.52, 13.4)!!
        val a = up.atZone(berlin).toLocalTime(); val b = down.atZone(berlin).toLocalTime()
        assertTrue("$a", a.isAfter(LocalTime.of(4, 39)) && a.isBefore(LocalTime.of(4, 47))); assertTrue("$b", b.isAfter(LocalTime.of(21, 29)) && b.isBefore(LocalTime.of(21, 37)))
        assertNull(Geo.sun(LocalDate.of(2026, 6, 21), 78.2, 15.6))
        val s = next("""{"t":"sun","ev":"sunset","off":-30}""", "2026-12-25T10:00:00")!!; assertTrue(s, s.startsWith("2026-12-25T15:2"))
    }
    @Test fun areas() {
        val sq = JSONArray("[[52.0,13.0],[52.0,13.01],[52.01,13.01],[52.01,13.0]]")
        assertEquals(0.0, Geo.outside(52.005, 13.005, sq), 0.0); assertEquals(1105.0, Geo.outside(52.02, 13.005, sq), 5.0)
        assertEquals(0.0, Geo.off(52.0, 13.0, JSONObject("""{"lat":52.0005,"lon":13.0,"r":100}""")), 0.0); assertEquals(1012.0, Geo.off(52.01, 13.0, JSONObject("""{"lat":52.0,"lon":13.0,"r":100}""")), 5.0)
    }

    // ---------- glucose: the state as Gluco hands it over ----------
    private val t0 = 1_798_200_000_000L; private val min = 60_000L
    private fun sugar(vararg v: Int, ago: Int = 1, unit: String = "mgdl", more: (JSONObject) -> Unit = {}): Sugar { val n = v.size; val a = JSONArray(); v.forEachIndexed { i, x -> a.put(JSONArray().put(t0 - (ago + (n - 1 - i) * 5) * min).put(x)) }
        return Sugar(JSONObject().put("last", v.last()).put("lastAt", t0 - ago * min).put("readings", a).put("lock", JSONObject().put("unit", unit)).also(more), t0) }
    @Test fun glucose() {
        val a = sugar(140, 130, 120, ago = 3); assertEquals("120", a.value("glucose")); assertEquals("-2", a.value("glucose_rate")); assertEquals("↓", a.value("glucose_arrow")); assertEquals("3", a.value("glucose_age")); assertEquals("140,130,120", a.value("glucose_curve")); assertEquals("130", a.value("glucose_average")); assertEquals("100", a.value("glucose_in_range"))
        val m = sugar(90, 99, 108, unit = "mmol"); assertEquals("6.0", m.value("glucose")); assertEquals("+0.10", m.value("glucose_rate")); assertEquals("mmol/L", m.value("glucose_unit"))
        // an old value is no value: nobody should act on it
        val old = sugar(140, 130, 120, ago = 15); assertEquals("", old.value("glucose")); assertEquals("", old.value("glucose_arrow")); assertEquals("", old.value("glucose_rate")); assertEquals("120", old.value("glucose_last")); assertEquals("15", old.value("glucose_age"))
        val none = Sugar(JSONObject("""{"last":null,"lastAt":0,"readings":[]}"""), t0); for (n in Sugar.NAMES) assertTrue(n, none.value(n) in listOf("", "mg/dL", "false"))
        assertEquals("", Sugar(JSONObject(), t0).value("glucose"))
        val c = sugar(120) { it.put("highSince", t0 - 42 * min).put("camapsScreen", JSONObject("""{"readings":{"activeInsulin":{"value":2.35,"seenAt":${t0 - 5 * min}},"infusionRate":{"value":1.1,"seenAt":${t0 - 31 * min}},"sensorEndsInMinutes":{"value":600,"seenAt":${t0 - 60 * min}},"pumpContactMinutesAgo":{"value":2,"seenAt":${t0 - 3 * min}}}}""")) }
        assertEquals("2.35", c.value("insulin_active")); assertEquals("too old", "", c.value("insulin_rate")); assertEquals("9", c.value("sensor_hours")); assertEquals("5", c.value("pump_contact")); assertEquals("42", c.value("glucose_high_for")); assertEquals("", c.value("glucose_low_for"))
    }
    @Test fun glucoseTriggers() {
        fun run(what: String, more: String, steps: List<Sugar>): String { val t = listOf(JSONObject("""{"t":"glucose","what":"$what"$more}""")); val mem = JSONObject(); return steps.joinToString("") { if (it.hits(t, mem).isEmpty()) "." else "x" } }
        fun v(vararg x: Int) = x.map { sugar(it) }
        assertEquals("once a crossing, not while it hovers", "..x....x", run("below", ""","level":100""", v(130, 110, 99, 101, 98, 95, 110, 97)))
        assertEquals("already below when it is switched on: no start", "...x", run("below", ""","level":100""", v(90, 95, 120, 99)))
        assertEquals("mmol/L means the same line", ".x", run("below", ""","level":5.5""", v(120, 98))); assertEquals(".x..x", run("above", ""","level":180""", v(150, 180, 175, 170, 190)))
        assertEquals(".x.", run("falls", ""","rate":2""", listOf(sugar(120, 120, 120), sugar(130, 120, 110), sugar(130, 119, 108)))); assertEquals(".x", run("rises", ""","rate":0.11""", listOf(sugar(120, 120, 120), sugar(100, 110, 120))))
        assertEquals(".x.", run("old", ""","mins":20""", listOf(sugar(120), sugar(120, ago = 20), sugar(120, ago = 25)))); assertEquals("an old value crosses nothing", "..", run("below", ""","level":100""", listOf(sugar(130), sugar(80, ago = 20))))
        assertEquals(".x.", run("alarm", "", listOf(sugar(60), sugar(60) { it.put("alarming", true) }, sugar(60) { it.put("alarming", true) }))); assertEquals("..x", run("any", "", listOf(sugar(120, ago = 6), sugar(120, ago = 6), sugar(121, ago = 1))))
    }
    // ---------- holidays ----------
    @Test fun holidays() {
        assertEquals(LocalDate.of(2026, 4, 5), Holidays.easter(2026)); assertEquals(LocalDate.of(2027, 3, 28), Holidays.easter(2027)); fun on(d: String, cfg: String = "{}") = Holidays.on(LocalDate.parse(d), JSONObject(cfg)) { c, y -> if (c == "FR" && y == 2026) Holidays.read("""[{"date":"2026-07-14","localName":"Fête nationale","global":true,"types":["Public"]},{"date":"2026-04-03","localName":"Vendredi saint","global":false,"counties":["FR-57"],"types":["Public"]}]""") else null }
        assertEquals("1. Weihnachtstag", on("2026-12-25")); assertEquals("", on("2026-12-24")); assertEquals("", on("2026-10-31")); assertEquals("Reformationstag", on("2026-10-31", """{"region":"BE_"}""".replace("BE_", "SN"))); assertEquals("Fronleichnam", on("2026-06-04", """{"region":"NW"}""")); assertEquals("Buß- und Bettag", on("2026-11-18", """{"region":"SN"}"""))
        assertEquals("Fête nationale", on("2026-07-14", """{"country":"fr"}""")); assertEquals("", on("2026-04-03", """{"country":"FR"}""")); assertEquals("Vendredi saint", on("2026-04-03", """{"country":"FR","region":"57"}""")); assertEquals("", on("2027-07-14", """{"country":"FR"}"""))
        assertEquals("Vacation", on("2026-08-05", """{"extra":[{"from":"2026-08-01","to":"2026-08-14","name":"Vacation"}]}""")); assertEquals("Day off", on("2026-08-01", """{"extra":[{"from":"2026-08-01","to":"","name":""}]}"""))
        fun next(t: String, after: String) = Clock.next(JSONObject(t), at(after), null) { on(it.toString()).isNotEmpty() }?.toLocalDateTime()?.toString()
        assertEquals("2026-12-28T07:00", next("""{"t":"time","at":"07:00","days":[1,2,3,4,5],"hol":"skip"}""", "2026-12-24T08:00:00")); assertEquals("2026-12-25T09:00", next("""{"t":"time","at":"09:00","hol":"only"}""", "2026-10-05T08:00:00"))
    }
    @Test fun words() {
        assertTrue(Fits.ok(JSONObject("""{"t":"voice","text":"good night | sleep well"}"""), "voice", mapOf("text" to "Hey, sleep well now"))); assertFalse(Fits.ok(JSONObject("""{"t":"voice","text":"good night"}"""), "voice", mapOf("text" to "good morning")))
    }

    private class Fake(val flows: Map<String, JSONObject> = emptyMap()) : Host {
        val did = ArrayList<String>(); val kept = HashMap<String, String>(); var slept = 0L; var at = ZonedDateTime.of(2026, 12, 25, 12, 0, 0, 0, ZoneId.of("Europe/Berlin"))
        override fun live(name: String) = if (name == "battery") "42" else null
        override fun global(name: String) = kept[name]
        override fun setGlobal(name: String, value: String?) { if (value == null) kept.remove(name) else kept[name] = value }
        override fun act(s: JSONObject, run: Run) { if (s.optString("k") == "boom") throw Problem("no way"); did += run.str(s, "text") }
        override fun place(id: String) = id == "home"
        override fun flow(id: String) = flows[id]
        override fun now() = at
        override fun sleep(ms: Long) { slept += ms }
    }
    private fun go(h: Fake, steps: String, vars: Map<String, String> = emptyMap()) = Run(JSONObject().put("name", "t").put("steps", JSONArray(steps)), vars, h).also { it.go() }
    @Test fun steps() {
        val h = Fake(mapOf("b" to JSONObject("""{"name":"b","steps":[{"k":"say","text":"b {x}"},{"k":"set","name":"back","value":"yes"}]}""")))
        go(h, """[{"k":"set","name":"x","value":"{= battery + 1}"},{"k":"if","conds":[{"a":"{x}","op":"is","b":"43"}],"then":[{"k":"say","text":"yes"}],"else":[{"k":"say","text":"no"}]},
            {"k":"repeat","n":"3","do":[{"k":"say","text":"r{index}"}]},{"k":"each","list":"a, b,,c","sep":",","as":"it","do":[{"k":"say","text":"{it}{index}"}]},
            {"k":"run","flow":"b"},{"k":"say","text":"{back}"},{"k":"say","text":"hidden","off":true},{"k":"stop"},{"k":"say","text":"never"}]""")
        assertEquals(listOf("yes", "r1", "r2", "r3", "a1", "b2", "c3", "b 43", "yes"), h.did); assertTrue(h.kept.isEmpty())
        val g = Fake(); go(g, """[{"k":"set","name":"n","value":"1","keep":true},{"k":"set","name":"n","value":"{= n + 1}"},{"k":"add","name":"l","value":"a"},{"k":"add","name":"l","value":"b"},{"k":"say","text":"{n} {l}"},{"k":"unset","name":"n"},{"k":"say","text":"[{n}]"}]""")
        assertEquals(listOf("2 a\nb", "[]"), g.did); assertTrue(g.kept.isEmpty())
    }
    @Test fun failing() {
        val h = Fake(); go(h, """[{"k":"boom","go":true},{"k":"say","text":"{error}"}]"""); assertEquals(listOf("no way"), h.did)
        fails("no way") { go(Fake(), """[{"k":"boom"},{"k":"say","text":"x"}]""") }
        fails("round in circles") { go(Fake(), """[{"k":"while","conds":[],"do":[]}]""") }
        fails("inside each other") { val f = JSONObject("""{"name":"a","steps":[{"k":"run","flow":"a"}]}"""); Run(f, emptyMap(), Fake(mapOf("a" to f))).go() }
        fails("isn't a number") { go(Fake(), """[{"k":"wait","secs":"soon"}]""") }; fails("name") { go(Fake(), """[{"k":"set","name":"1 x","value":""}]""") }
    }
    @Test fun waiting() {
        val h = Fake(); val r = go(h, """[{"k":"wait","secs":"2.5"},{"k":"until","max":"3","conds":[{"a":"1","op":"is","b":"2"}]}]"""); assertEquals(5500L, h.slept); assertEquals("false", r.vars["ok"])
        val s = object : Host by h { lateinit var mine: Run; override fun sleep(ms: Long) { mine.cancel() } }
        s.mine = Run(JSONObject("""{"steps":[{"k":"wait","secs":"50"},{"k":"say","text":"no"}]}"""), emptyMap(), s); try { s.mine.go(); fail() } catch (_: Stopped) {}
        Thread.interrupted(); assertTrue(h.did.isEmpty())
    }
    @Test fun conditions() {
        val r = Run(JSONObject(), emptyMap(), Fake()); fun c(s: String, any: Boolean = false) = r.checks(JSONArray(s), any)
        assertTrue(c("[]")); assertTrue(c("""[{"c":"time","from":"11:00","to":"13:00"},{"c":"days","days":[5]},{"c":"place","place":"home","on":"at"}]""")); assertFalse(c("""[{"c":"place","place":"home","on":"away"}]"""))
        assertTrue(c("""[{"c":"place","place":"work","on":"away"}]""")); assertTrue(c("""[{"c":"expr","e":"battery < 50"},{"a":"1","op":"is","b":"2"}]""", true)); assertFalse(c("""[{"c":"expr","e":"battery < 50"},{"a":"1","op":"is","b":"2"}]"""))
    }
    @Test fun events() {
        fun ok(t: String, e: Map<String, String>) = JSONObject(t).let { Fits.ok(it, it.getString("t"), e) }
        assertTrue(ok("""{"t":"battery","level":20}""", mapOf("from" to "21", "to" to "20"))); assertFalse(ok("""{"t":"battery","level":20}""", mapOf("from" to "20", "to" to "19"))); assertTrue(ok("""{"t":"battery","level":80,"dir":"above"}""", mapOf("from" to "79", "to" to "81")))
        val n = mapOf("app" to "a.b", "title" to "Mum", "text" to "On my way home"); assertTrue(ok("""{"t":"notif"}""", n)); assertTrue(ok("""{"t":"notif","app":"a.b","text":"late|HOME"}""", n)); assertFalse(ok("""{"t":"notif","title":"Dad"}""", n)); assertFalse(ok("""{"t":"notif","app":"a"}""", n))
        assertTrue(ok("""{"t":"wifi"}""", mapOf("on" to "connect", "name" to "x"))); assertFalse(ok("""{"t":"wifi","name":"Home"}""", mapOf("on" to "connect", "name" to "Cafe"))); assertTrue(ok("""{"t":"steps","n":5000}""", mapOf("from" to "4990", "to" to "5010")))
        assertTrue(ok("""{"t":"place","place":"p","on":"leave"}""", mapOf("id" to "p", "on" to "leave"))); assertFalse(ok("""{"t":"place","place":"p"}""", mapOf("id" to "p", "on" to "leave")))
        assertFalse(Fits.ok(JSONObject("""{"t":"shake"}"""), "boot", emptyMap()))
    }
    @Test fun pcKey() {
        assertEquals("K7QM-4XPT-9F2C-HW3D", Pc.tidy("https://x.y/#code=k7qm-4xpt-9f2c-hw3d")); assertNull(Pc.tidy("K7QM-4XPT"))
        val k = Pc.key("K7QM-4XPT-9F2C-HW3D"); assertEquals("Grüße vom PC", Pc.open(k, "AAECAwQFBgcICQoLU5sAhjpzuCR5I8lJMl4hf/PoyYa6tFUbsL/rNZrq", "id:0")); assertEquals("ä1", Pc.open(k, Pc.seal(k, "ä1", "req"), "req"))
        try { Pc.open(k, "AAECAwQFBgcICQoLU5sAhjpzuCR5I8lJMl4hf/PoyYa6tFUbsL/rNZrq", "id:1"); fail() } catch (_: java.security.GeneralSecurityException) {}
    }
    /** against a real server and host (test/shortcuts-pc.js starts them and sets this) */
    @Test fun pcForReal() {
        val (server, code) = (System.getenv("SHORTCUTS_PC") ?: "").split("|").takeIf { it.size == 2 } ?: return assumeTrue(false)
        val pc = Pc(server, code, JSONObject().put("id", "test").put("name", "Test"))
        assertTrue(pc.call("GET", "/pc/shortcuts").has("items")); assertEquals(true, pc.call("POST", "/pc/shortcuts", JSONObject("""{"action":"do","steps":[{"kind":"wait","arg":"0"}]}""")).getBoolean("ok"))
        fails("media key") { pc.call("POST", "/pc/shortcuts", JSONObject("""{"action":"do","steps":[{"kind":"key","arg":"nonsense"}]}""")) }
        fails("Wrong code") { Pc(server, code.dropLast(4) + "ZZZZ", JSONObject()).call("GET", "/pc/info") }
    }
}
