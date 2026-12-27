package io.github.albatrossassistent.shortcuts

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class AiTest {
    private fun fails(part: String, f: () -> Unit) { val e = try { f(); null } catch (x: Problem) { x }; assertNotNull(part, e); assertTrue(e!!.message, e.message!!.contains(part)) }
    @Test fun addresses() {
        assertEquals("https://x.example/v1", AiTalk.address(" https://x.example/v1/chat/completions ")); assertEquals("http://192.168.1.5:11434/v1", AiTalk.address("http://192.168.1.5:11434/v1/")); assertEquals("http://pc:8080", AiTalk.address("http://pc:8080"))
        for (bad in listOf("http://example.com/v1", "http://8.8.8.8/v1", "http://192.168.1.5.evil.com", "http://172.32.0.1")) fails("https://") { AiTalk.address(bad) }
        for (bad in listOf("https://me:pw@x.example", "https://x.example/v1?k=1", "what is this")) fails("web address") { AiTalk.address(bad) }; fails("http://") { AiTalk.address("ftp://pc/v1") }
    }
    @Test fun whoseKey() { assertEquals("anthropic", AiTalk.guess("sk-ant-x")); assertEquals("openrouter", AiTalk.guess("sk-or-x")); assertEquals("google", AiTalk.guess("AIzaX")); assertEquals("", AiTalk.guess("sk-1234")); assertEquals("k", AiTalk.headers("anthropic", "k")["x-api-key"]); assertEquals("Bearer k", AiTalk.headers("openai", "k")["Authorization"]); assertTrue(AiTalk.headers("own", "").isEmpty()) }
    @Test fun questions() { val t = JSONArray("""[{"role":"user","content":"hi"}]""")
        val a = AiTalk.question("anthropic", "m", "R", t); assertEquals("R", a.getJSONArray("system").getJSONObject(0).getString("text")); assertEquals(1, a.getJSONArray("messages").length()); assertTrue(a.has("max_tokens"))
        val o = AiTalk.question("openai", "m", "R", t); assertEquals("system", o.getJSONArray("messages").getJSONObject(0).getString("role")); assertEquals(2, o.getJSONArray("messages").length()) }
    @Test fun answers() {
        assertEquals("{}", AiTalk.answer("anthropic", """{"stop_reason":"end_turn","content":[{"type":"thinking","thinking":""},{"type":"text","text":"{}"}]}""")); assertEquals("ok", AiTalk.answer("openai", """{"choices":[{"finish_reason":"stop","message":{"content":"<think>a</think> ok","refusal":null}}]}"""))
        fails("want to answer") { AiTalk.answer("anthropic", """{"stop_reason":"refusal","content":[]}""") }; fails("cut off") { AiTalk.answer("own", """{"choices":[{"finish_reason":"length","message":{"content":"x"}}]}""") }; fails("no answer") { AiTalk.answer("own", """{"choices":[]}""") }; fails("couldn't be read") { AiTalk.answer("own", "<html>") }
        val m = AiTalk.models("""{"data":[{"id":"old","created":1},{"id":"models/new","created":5},{"id":"text-embedding-3"}]}"""); assertEquals(2, m.length()); assertEquals("new", m.getJSONObject(0).getString("id"))
        assertFalse(AiTalk.trouble(400, """{"error":{"message":"bad SECRETKEY"}}""", "SECRETKEY").contains("SECRETKEY")); assertTrue(AiTalk.trouble(401, "", "k").contains("doesn't accept")) }
    @Test fun tiles() { assertEquals(Triple(3, 1, 2), Maps.parts(listOf("tile", "3", "1", "2"))); for (l in listOf(listOf("tile", "3", "8", "2"), listOf("tile", "20", "1", "2"), listOf("tile", "..", "1", "2"), listOf("app.js"), listOf("x", "3", "1", "2"))) assertNull(Maps.parts(l)); assertEquals(1, Maps.found("""[{"lat":"1.5","lon":"2","display_name":"A, B"},{"lat":"x"}]""").length()) }

    private fun day(s: String) = SkiDay(JSONObject(s))
    private val run = """{"on":true,"break":false,"day":"d","runs":2,"lifts":3,"top":20.0,"drop":950.4,"far":12345.0,"secs":3700.0,"speed":10.0,"high":1500.2,"mph":false}"""
    @Test fun skiValues() { val d = day(run); assertEquals("true", d.value("ski_on")); assertEquals("72", d.value("ski_top")); assertEquals("36", d.value("ski_speed")); assertEquals("950", d.value("ski_drop")); assertEquals("12.3", d.value("ski_far")); assertEquals("61", d.value("ski_mins"))
        val m = day(run.replace("\"mph\":false", "\"mph\":true")); assertEquals("45", m.value("ski_top")); assertEquals("mph", m.value("ski_unit")); val no = day("""{"on":false,"break":false}"""); for (n in SkiDay.NAMES - "ski_unit") assertEquals(n, "", no.value(n)); assertEquals("false", no.value("ski_on")) }
    @Test fun skiNews() { val a = day(run); fun k(x: String, y: SkiDay = a) = SkiDay.news(y, day(x)).map { it.first }
        assertEquals(emptyList<String>(), k(run)); assertEquals(listOf("run", "count"), k(run.replace("\"runs\":2", "\"runs\":3"))); assertEquals(listOf("break"), k(run.replace("\"break\":false", "\"break\":true"))); assertEquals(listOf("end"), k(run.replace("\"on\":true", "\"on\":false"))); assertEquals(listOf("start"), k(run, day("""{"on":false}""")))
        val e = SkiDay.news(a, day(run.replace("20.0", "25.0"))).single(); assertEquals(Triple("top", "72", "90"), e); fun fit(l: Int) = Fits.ok(JSONObject("""{"t":"ski","what":"top","level":$l}"""), "ski", mapOf("on" to e.first, "from" to e.second, "to" to e.third))
        assertTrue(fit(80)); assertFalse(fit(72)); assertFalse(fit(100)) }
    @Test fun skiSpots() { val a = day(run.replace("{", """{"still":30,""")); fun at(k: String, n: String, d: String) = run.replace("{", """{"at":{"kind":"$k","name":"$n","diff":"$d"},""")
        val on = SkiDay.news(a, day(at("lift", "Gratbahn", ""))); assertEquals(listOf(Triple("lifton", "Gratbahn", "")), on)
        assertEquals(listOf(Triple("liftoff", "Gratbahn", ""), Triple("pisteon", "Talabfahrt", "advanced")), SkiDay.news(day(at("lift", "Gratbahn", "")), day(at("run", "Talabfahrt", "advanced"))))
        assertEquals(emptyList<Triple<String, String, String>>(), SkiDay.news(day(at("run", "A", "easy")), day(at("run", "A", "easy").replace("\"break\":false", "\"break\":true"))).filter { it.first in SkiDay.SPOTS })
        val still = SkiDay.news(a, day(run.replace("{", """{"still":400,"""))).single(); assertEquals(Triple("still", "0", "6"), still)
        fun fit(t: String, e: Map<String, String>) = Fits.ok(JSONObject(t), "ski", e)
        val s = mapOf("on" to "still", "from" to "0", "to" to "6")
        assertTrue(fit("""{"t":"ski","what":"stop"}""", s)); assertFalse(fit("""{"t":"ski","what":"longstop"}""", s)); assertTrue(fit("""{"t":"ski","what":"longstop","long":6}""", s)); assertFalse(fit("""{"t":"ski","what":"stop","mins":7}""", s))
        val p = mapOf("on" to "pisteon", "name" to "Talabfahrt 1", "piste" to SkiDay.level("advanced")); assertEquals("difficult", p["piste"])
        assertTrue(fit("""{"t":"ski","what":"pisteon"}""", p)); assertTrue(fit("""{"t":"ski","what":"pisteon","piste":"difficult","name":"tal"}""", p)); assertFalse(fit("""{"t":"ski","what":"pisteon","piste":"easy"}""", p)); assertFalse(fit("""{"t":"ski","what":"pisteoff"}""", p))
        assertTrue(fit("""{"t":"ski","what":"lifton","name":"grat"}""", mapOf("on" to "lifton", "name" to "Gratbahn"))); assertFalse(fit("""{"t":"ski","what":"lifton","name":"Idalp"}""", mapOf("on" to "lifton", "name" to "Gratbahn"))) }
}
