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
