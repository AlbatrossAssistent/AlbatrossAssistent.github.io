package io.github.albatrossassistent.shortcuts

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import java.time.LocalDateTime

class ExtraTest {
    private val now = 1_800_000_000L
    private fun answer(rain: String) = """{"current":{"temperature_2m":3.6,"apparent_temperature":-0.4,"weather_code":61,"wind_speed_10m":12.2},"minutely_15":{"time":[${now - 600},${now + 300},${now + 1200}],"precipitation":[$rain]},"daily":{"temperature_2m_max":[6.5],"temperature_2m_min":[-1.2],"precipitation_probability_max":[80]}}"""

    @Test fun weatherBecomesValues() {
        val w = Weather.read(answer("0,0,0.4"), now); assertEquals("Rain", w["weather"]); assertEquals("4", w["temp"]); assertEquals("0", w["feels_like"]); assertEquals("-1", w["temp_min"]); assertEquals("80", w["rain_chance"]); assertEquals("20", w["rain_in"])
        assertEquals("0", Weather.read(answer("0.3,0,0"), now)["rain_in"])                  // it rains in the quarter that is running
        assertEquals("", Weather.read(answer("0,0,0"), now)["rain_in"]); assertThrows(Problem::class.java) { Weather.read("{}", now) }
        assertEquals("", Weather.read("""{"current":{}}""", now)["temp"])                   // nothing known is empty, not 0
    }
    @Test fun moments() {
        val n = LocalDateTime.of(2026, 12, 25, 14, 0); assertEquals(LocalDateTime.of(2026, 12, 25, 18, 30), Weather.moment("18:30", n)); assertEquals(LocalDateTime.of(2026, 12, 26, 9, 5), Weather.moment(" 9:05", n))
        assertEquals(LocalDateTime.of(2026, 12, 31, 18, 30), Weather.moment("2026-12-31 18:30", n)); for (bad in listOf("", "soon", "25:00", "2026-02-31 10:00")) assertThrows(Problem::class.java) { Weather.moment(bad, n) }
    }
    @Test fun whoCallsAndWho() {
        assertEquals(true, Talk.same("+49 170 1234567", "0170 1234567")); assertEquals(false, Talk.same("+49 170 1234567", "0170 1234568")); assertEquals(true, Talk.same("110", "110")); assertEquals(false, Talk.same("110", "4910110")); assertEquals(false, Talk.same("", ""))
        fun f(who: String, want: String, name: String, number: String, known: String) = Talk.fits(who, want, name, number, known)
        assertEquals(true, f("any", "", "", "", "")); assertEquals(true, f("name", "dad | mum", "Mum at work", "", "yes")); assertEquals(true, f("name", "0170 1234567", "+49 170 1234567", "+491701234567", "no")); assertEquals(false, f("name", "", "Mum", "", "yes")); assertEquals(false, f("name", " | ", "Mum", "", "yes"))
        assertEquals(false, f("contact", "", "Mum", "", "")); assertEquals(false, f("unknown", "", "Mum", "", "")); assertEquals(true, f("unknown", "", "0170", "0170", "no"))
    }
    @Test fun oldCallShortcutsGoOnAndNewOnesKnowWho() {
        val old = org.json.JSONObject("""{"t":"call","on":"ring"}"""); val new = org.json.JSONObject("""{"t":"call","on":"ring","who":"name","person":"Mum"}"""); val first = mapOf("on" to "ring"); val full = first + mapOf("full" to "1", "via" to "phone", "name" to "Mum", "known" to "yes")
        assertEquals(true, Fits.ok(old, "call", first)); assertEquals(false, Fits.ok(old, "call", full)); assertEquals(false, Fits.ok(new, "call", first)); assertEquals(true, Fits.ok(new, "call", full)); assertEquals(false, Fits.ok(new, "call", full + ("name" to "Bob"))); assertEquals(false, Fits.ok(new, "call", full + ("via" to "app"))); assertEquals(true, Fits.ok(new.put("apps", true), "call", full + ("via" to "app")))
        val m = mapOf("app" to "a", "name" to "Mum", "number" to "", "known" to "yes", "chat" to "group", "group" to "Family", "text" to "Dinner at 7"); fun t(s: String) = Fits.ok(org.json.JSONObject(s), "msg", m)
        assertEquals(true, t("""{"t":"msg"}""")); assertEquals(true, t("""{"t":"msg","chat":"group","group":"fam","text":"lunch | dinner"}""")); assertEquals(false, t("""{"t":"msg","chat":"direct"}""")); assertEquals(false, t("""{"t":"msg","app":"b"}""")); assertEquals(false, t("""{"t":"msg","who":"unknown"}"""))
    }
    @Test fun readAloudAndLoggedWithoutNames() {
        assertEquals("Look: a link, 20 °C!", Talk.aloud("Look: https://example.com/x?y=1 , 20 °C!!!! 🎉❤️".replace(" ,", ","), "a link").replace("a link 20", "a link, 20"))
        val g = mapOf("trigger" to "msg", "trigger_name" to "Mum", "trigger_text" to "Dinner at 7"); assertEquals("No “…” with a number in the contacts", Talk.hush("No “Mum” with a number in the contacts", g)); assertEquals("“…” isn't a number", Talk.hush("“Dinner at 7” isn't a number", g)); assertEquals("Mum", Talk.hush("Mum", mapOf("trigger" to "time")))
    }
    @Test fun aSharedShortcutComesBackAsItWas() {
        val s = """{"flows":[{"name":"Tee 🍵","steps":[]}]}""".repeat(20); val p = Small.pack(s); assertEquals(s, Small.open(p)); assert(p.length < s.length / 2)
        for (bad in listOf("", "https://example.com", Small.HEAD, Small.HEAD + "!!!", p.dropLast(6))) assertNull(Small.open(bad)); assertNull(Small.open(Small.pack("x".repeat(3_000_000))))
    }
}
