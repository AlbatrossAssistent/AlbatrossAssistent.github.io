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
    @Test fun skiMore() { fun st(extra: String) = day(if (extra.isEmpty()) run else run.replace("{", "{$extra,"))
        val lift = """"at":{"kind":"lift","name":"Gratbahn","diff":"","h0":1400.0}"""
        assertTrue(SkiDay.news(st(lift), day(run.replace("1500.2", "1700.0"))).contains(Triple("summit", "Gratbahn", "1700")))
        assertFalse(SkiDay.news(st(lift), day(run.replace("1500.2", "1410.0"))).any { it.first == "summit" })                                 // a lift down isn't a top
        assertTrue(SkiDay.news(st(""""wait":100"""), st(""""wait":700""")).contains(Triple("queue", "1", "11")))
        assertTrue(SkiDay.news(st(""""runTop":10"""), st(""""runTop":20""")).contains(Triple("fast", "36", "72")))
        assertTrue(SkiDay.news(st(""""eta":960"""), st(""""eta":975""")).contains(Triple("clock", "960", "975")))
        assertTrue(SkiDay.news(st(""""falls":0"""), st(""""falls":1""")).contains(Triple("fall", "", "")))
        assertTrue(SkiDay.news(st(""), st(""""at":{"kind":"run","name":"Kandahar","diff":"advanced","new":true}""")).contains(Triple("newpiste", "Kandahar", "advanced")))
        fun fit(t: String, e: Map<String, String>) = Fits.ok(JSONObject(t), "ski", e)
        assertTrue(fit("""{"t":"ski","what":"queue","qmins":10}""", mapOf("on" to "queue", "from" to "9", "to" to "11", "name" to "Gratbahn"))); assertFalse(fit("""{"t":"ski","what":"queue","qmins":15}""", mapOf("on" to "queue", "from" to "9", "to" to "11")))
        assertTrue(fit("""{"t":"ski","what":"fast","speed":60}""", mapOf("on" to "fast", "from" to "36", "to" to "72"))); assertFalse(fit("""{"t":"ski","what":"fast","speed":80}""", mapOf("on" to "fast", "from" to "36", "to" to "72")))
        // down by 16:30 with 15 to spare: when the time you'd be down passes 16:15
        assertTrue(fit("""{"t":"ski","what":"lastlift","close":"16:30","margin":15}""", mapOf("on" to "clock", "from" to "974", "to" to "975"))); assertFalse(fit("""{"t":"ski","what":"lastlift","close":"16:30","margin":15}""", mapOf("on" to "clock", "from" to "960", "to" to "970")))
        assertTrue(fit("""{"t":"ski","what":"summit","name":"grat"}""", mapOf("on" to "summit", "name" to "Gratbahn"))); assertTrue(fit("""{"t":"ski","what":"fall"}""", mapOf("on" to "fall")))
        assertTrue(fit("""{"t":"ski","what":"newpiste","piste":"difficult"}""", mapOf("on" to "newpiste", "piste" to "difficult"))); assertFalse(fit("""{"t":"ski","what":"newpiste","piste":"easy"}""", mapOf("on" to "newpiste", "piste" to "difficult")))
        // a test from Moonbase Ski runs whatever names and colours the trigger asks for
        val test = mapOf("on" to "pisteon", "name" to "Test", "piste" to "medium", "test" to "1"); assertTrue(fit("""{"t":"ski","what":"pisteon","piste":"easy","name":"Kandahar"}""", test)); assertFalse(fit("""{"t":"ski","what":"pisteon","piste":"easy","name":"Kandahar"}""", test - "test"))
        assertEquals(mapOf("name" to "Gratbahn", "height" to "1700"), SkiDay.more("summit", "Gratbahn", "1700", day(run))) }
    @Test fun skiSpots() { val a = day(run.replace("{", """{"still":30,""")); fun at(k: String, n: String, d: String) = run.replace("{", """{"at":{"kind":"$k","name":"$n","diff":"$d"},""")
        val on = SkiDay.news(a, day(at("lift", "Gratbahn", ""))); assertEquals(listOf(Triple("lifton", "Gratbahn", "")), on)
        assertEquals(listOf(Triple("liftoff", "Gratbahn", ""), Triple("pisteon", "Talabfahrt", "advanced")), SkiDay.news(day(at("lift", "Gratbahn", "")), day(at("run", "Talabfahrt", "advanced"))))
        assertEquals(emptyList<Triple<String, String, String>>(), SkiDay.news(day(at("run", "A", "easy")), day(at("run", "A", "easy").replace("\"break\":false", "\"break\":true"))).filter { it.first in SkiDay.SPOTS })
        val still = SkiDay.news(a, day(run.replace("{", """{"still":400,"""))).single(); assertEquals(Triple("still", "0", "6"), still)
        fun fit(t: String, e: Map<String, String>) = Fits.ok(JSONObject(t), "ski", e)
        val s = mapOf("on" to "still", "from" to "0", "to" to "6")
        assertTrue(fit("""{"t":"ski","what":"stop"}""", s)); assertFalse(fit("""{"t":"ski","what":"longstop"}""", s)); assertTrue(fit("""{"t":"ski","what":"longstop","long":6}""", s)); assertFalse(fit("""{"t":"ski","what":"stop","mins":7}""", s))
        // Moonbase Ski says "Slope 12" since 1.17.1; shortcuts made before look for "Piste 12", and an older Ski still says it
        for (want in listOf("Piste 12", "slope 12", "12")) for (got in listOf("Slope 12", "Piste 12")) assertTrue(want, fit("""{"t":"ski","what":"pisteon","name":"$want"}""", mapOf("on" to "pisteon", "name" to got)))
        assertFalse(fit("""{"t":"ski","what":"pisteon","name":"Piste 7"}""", mapOf("on" to "pisteon", "name" to "Slope 12")))
        val p = mapOf("on" to "pisteon", "name" to "Talabfahrt 1", "piste" to SkiDay.level("advanced")); assertEquals("difficult", p["piste"])
        assertTrue(fit("""{"t":"ski","what":"pisteon"}""", p)); assertTrue(fit("""{"t":"ski","what":"pisteon","piste":"difficult","name":"tal"}""", p)); assertFalse(fit("""{"t":"ski","what":"pisteon","piste":"easy"}""", p)); assertFalse(fit("""{"t":"ski","what":"pisteoff"}""", p))
        assertTrue(fit("""{"t":"ski","what":"lifton","name":"grat"}""", mapOf("on" to "lifton", "name" to "Gratbahn"))); assertFalse(fit("""{"t":"ski","what":"lifton","name":"Idalp"}""", mapOf("on" to "lifton", "name" to "Gratbahn"))) }

    private fun stream(maker: String, vararg l: String): Pair<AiTalk.Stream, String> { val s = AiTalk.Stream(maker, "KEY"); for (x in l) s.line(x); return s to s.end() }
    @Test fun written() {
        val (a, t) = stream("anthropic", "event: x", """data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"hm"}}""", """data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"{\"a\""}}""", """data: {"type":"content_block_delta","delta":{"type":"text_delta","text":":1}"}}""", """data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}""", """data: {"type":"message_stop"}""")
        assertEquals("{\"a\":1}", t); assertTrue(a.ended); assertEquals("{\"a\":1}" to "hm", a.fresh()); assertEquals("" to "", a.fresh())
        val (o, u) = stream("openai", """data: {"choices":[{"delta":{"content":null,"reasoning_content":"why"}}]}""", """data: {"choices":[{"delta":{"content":"hi"},"finish_reason":null}]}""", """data: {"choices":[{"delta":{},"finish_reason":"stop"}]}""", """data: {"choices":[],"usage":{}}""", "data: [DONE]"); assertEquals("hi", u); assertEquals("why", o.fresh().second)
        fails("broke off") { stream("openai", """data: {"choices":[{"delta":{"content":"half"}}]}""") }; fails("cut off") { stream("own", """data: {"choices":[{"delta":{"content":"x"},"finish_reason":"length"}]}""") }
        fails("overloaded") { stream("anthropic", """data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}""") }; fails("want to answer") { stream("anthropic", """data: {"type":"message_delta","delta":{"stop_reason":"refusal"}}""", """data: {"type":"message_stop"}""") }
    }
    @Test fun picturesInATalk() {
        val t = JSONArray("""[{"role":"user","content":"look","pics":["data:image/jpeg;base64,AAA","file:///x"]}]"""); val a = AiTalk.question("anthropic", "m", "R", t, true); val c = a.getJSONArray("messages").getJSONObject(0).getJSONArray("content")
        assertEquals(2, c.length()); assertEquals("AAA", c.getJSONObject(0).getJSONObject("source").getString("data")); assertEquals("adaptive", a.getJSONObject("thinking").getString("type")); assertTrue(a.getBoolean("stream"))
        val o = AiTalk.question("openai", "m", "R", t); assertEquals("image_url", o.getJSONArray("messages").getJSONObject(1).getJSONArray("content").getJSONObject(0).getString("type")); assertFalse(o.has("thinking")); assertTrue(AiTalk.hasPics(t)); assertFalse(AiTalk.words(t).toString().contains("AAA"))
        for (m in listOf("claude-opus-5-6", "claude-haiku-5-5", "claude-sonnet-4-6", "claude-opus-4-8")) assertTrue(m, AiTalk.thinks(m)); for (m in listOf("claude-haiku-4-5", "claude-haiku-4-5-20251001", "claude-sonnet-4-20250514", "claude-3-7-sonnet-latest", "claude-opus-4-1")) assertFalse(m, AiTalk.thinks(m))
    }
    @Test fun vibration() {
        for (k in listOf("tick", "done", "steady", "pulse", "rising")) for (soft in listOf(true, false)) for (s in listOf(0.0, .3, 1.5, 30.0, 1e9)) { val w = Buzz.wave(k, s, soft)!!; assertEquals(w.times.size, w.strong.size); assertTrue(k, w.times.all { it > 0 } && w.strong.all { it in 0..255 } && w.again < w.times.size) }
        val r = Buzz.wave("rising", 1.5, true)!!; assertEquals(r.strong.toList(), r.strong.sorted()); assertTrue(r.times.dropLast(1).sum() in 1480L..1500L); assertNull(Buzz.wave("none", 1.0, true))
        assertEquals("72 % ", Look.made("{battery} % {glucose}", JSONObject("""{"battery":"72"}""")))
    }

    @Test fun risingNeverStops() {
        for (strength in listOf(true, false)) for (secs in listOf(.3, 1.5, 30.0)) { val w = Buzz.wave("rising", secs, strength)!!; assertTrue(w.strong.all { it >= 60 }); assertTrue(w.again >= 0); assertEquals(255, w.strong.last()); assertTrue(w.strong.toList().zipWithNext().all { (a, b) -> b - a in 0..45 || !strength }) }
        // Android 16's limits: at least 16 points, 20 ms to 1 s each, 16 s in all
        for (ms in listOf(200L, 1500L, 3000L, 30_000L)) for (size in listOf(16, 32)) { val l = Buzz.climb(60f, 220f, ms, size, 20, 1000, 16_000); assertTrue("$ms ${l.size}", l.size in 2..maxOf(size, 17)); assertTrue(l.all { it.ms in 20..1000 && it.hz in 60f..220f && it.strong in 0f..1f }); assertTrue(l.sumOf { it.ms } <= 16_000)
            assertEquals(l.map { it.hz }, l.map { it.hz }.sorted()); assertEquals(220f, l.last().hz, .5f); assertEquals(1f, l.last().strong, .001f); if (ms < 15_000) assertEquals(ms.toDouble(), l.sumOf { it.ms }.toDouble(), 20.0) }
    }
    @Test fun onlyModelsThatWork() {
        fun ids(m: String, t: String) = Run.list(AiTalk.models(t, m)).map { it.getString("id") }
        assertEquals(listOf("gpt-5.5", "o4-mini"), ids("openai", """{"data":[{"id":"gpt-5.5"},{"id":"gpt-5-pro"},{"id":"gpt-5-codex"},{"id":"o4-mini"},{"id":"omni-moderation-latest"},{"id":"gpt-image-1"},{"id":"gpt-3.5-turbo-instruct"}]}"""))
        assertEquals(listOf("gemini-3-flash"), ids("google", """{"data":[{"id":"models/gemini-3-flash"},{"id":"models/gemini-embedding-001"},{"id":"models/learnlm"}]}"""))
        assertEquals(listOf("a"), ids("mistral", """{"data":[{"id":"a","capabilities":{"completion_chat":true}},{"id":"b","capabilities":{"completion_chat":false}}]}""")); assertEquals(listOf("a"), ids("groq", """{"data":[{"id":"a","active":true},{"id":"b","active":false}]}"""))
        assertEquals(listOf("a"), ids("openrouter", """{"data":[{"id":"a","architecture":{"output_modalities":["text"]}},{"id":"b","architecture":{"output_modalities":["image"]}}]}"""))
        assertTrue(AiTalk.refused(404, "")); assertTrue(AiTalk.refused(403, "no access to model x")); assertFalse(AiTalk.refused(401, "model")); assertFalse(AiTalk.refused(429, "model")); assertFalse(AiTalk.refused(400, "credit too low"))
    }
}
