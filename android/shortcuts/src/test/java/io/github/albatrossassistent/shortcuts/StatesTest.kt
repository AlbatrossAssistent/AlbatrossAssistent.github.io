package io.github.albatrossassistent.shortcuts

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate
import java.time.ZonedDateTime

class StatesTest {
    private val t0 = 1_798_200_000_000L; private val min = 60_000L
    private class Fake(vararg f: String) : Host {
        val flows = f.map { JSONObject(it) }.associateBy { it.getString("id") }; val all = HashMap<String, String>(); val owned = HashMap<String, String>(); val did = ArrayList<String>(); val live = HashMap<String, String>(); val since = HashMap<String, Double>()
        override fun live(name: String) = live[name]; override fun global(name: String) = all[name]; override fun setGlobal(name: String, value: String?) { if (value == null) all.remove(name) else all[name] = value }
        override fun own(owner: String, name: String) = owned["$owner/$name"]; override fun setOwn(owner: String, name: String, value: String?) { if (value == null) owned.remove("$owner/$name") else owned["$owner/$name"] = value }
        override fun act(s: JSONObject, run: Run) { if (s.optString("k") == "boom") throw Problem("boom"); did += run.str(s, "text") }
        override fun place(id: String): Boolean? = null; override fun flow(id: String) = flows[id]; override fun now(): ZonedDateTime = ZonedDateTime.now(); override fun sleep(ms: Long) {}; override fun mins(state: String) = since[state]
    }
    private fun run(h: Fake, id: String, given: Map<String, String> = emptyMap(), dry: Boolean = false) = Run(h.flows[id]!!, given, h).also { it.dry = dry; it.go() }

    @Test fun localVariables() {
        val h = Fake("""{"id":"main","vars":[{"name":"n","value":"5"},{"name":"count","value":"0","keep":"true"}],"steps":[{"k":"set","name":"n","value":"{= n + 1}"},{"k":"set","name":"count","value":"{= count + 1}"},{"k":"set","name":"tmp","value":"x"},{"k":"toast","text":"{n} {count} {tmp}"}]}""")
        h.all["n"] = "global"; run(h, "main"); run(h, "main")
        assertEquals("n begins anew, count stays", listOf("6 1 x", "6 2 x"), h.did); assertEquals("a variable of the same name for all is untouched", mapOf("n" to "global"), h.all); assertEquals(mapOf("main/count" to "2"), h.owned)
        assertEquals("given by the trigger", "10", Run(h.flows["main"]!!, mapOf("n" to "9"), h).also { it.go() }.get("n"))
    }
    @Test fun subShortcuts() {
        val sub = """{"id":"sub","of":"main","sub":true,"vars":[{"name":"i","value":"1"}],"steps":[{"k":"set","name":"i","value":"{= i * by}"},{"k":"set","name":"seen","value":"yes"},{"k":"set","name":"kept","value":"{= kept + 1}"},{"k":"return","value":"{i} for {who}"},{"k":"toast","text":"never"}]}"""
        fun main(more: String) = """{"id":"main","vars":[{"name":"kept","value":"1","keep":"true"}],"steps":[{"k":"set","name":"i","value":"mine"},{"k":"set","name":"who","value":"Ada"},{"k":"run","flow":"sub","with":"by = 7","save":"r"$more},{"k":"toast","text":"{r}, {i}, {seen}, {kept}, {by}"}]}"""
        val a = Fake(main(""), sub); run(a, "main"); assertEquals("its i and what it was given are its own, the rest is shared", listOf("7 for Ada, mine, yes, 2, "), a.did)
        val b = Fake(main(""","apart":true"""), sub); run(b, "main"); assertEquals("apart: nothing but what it was given", listOf("7 for , mine, , 2, "), b.did)
    }
    @Test fun testingDoesNothingForReal() {
        val h = Fake("""{"id":"main","steps":[{"k":"set","name":"g","value":"new","keep":"true"},{"k":"if","conds":[{"a":"{g}","op":"is","b":"new"}],"then":[{"k":"toast","text":"hi {g}"},{"k":"wait","secs":"99999"}],"else":[]},{"k":"unset","name":"old"},{"k":"while","conds":[],"do":[{"k":"boom"}]}]}"""); h.all["g"] = "old"; h.all["old"] = "1"
        val r = Run(h.flows["main"]!!, emptyMap(), h); r.dry = true; val told = ArrayList<String>(); r.trace = { p, s, how, _ -> told += "$p $how ${s.optString("text")}".trim() }; r.go()
        assertEquals(emptyList<String>(), h.did); assertEquals(mapOf("g" to "old", "old" to "1"), h.all); assertTrue("$told", "1.then.0 ok hi new" in told && "3.do.0 on" in told)
        val bad = Fake("""{"id":"main","steps":[{"k":"boom"}]}"""); val b = Run(bad.flows["main"]!!, emptyMap(), bad); var last = ""; b.trace = { p, _, how, msg -> last = "$p $how $msg" }; try { b.go(); fail() } catch (_: Problem) {}; assertEquals("0 bad boom", last)
    }
    @Test fun conditions() {
        val h = Fake("""{"id":"m"}"""); val r = Run(h.flows["m"]!!, emptyMap(), h); fun c(j: String) = r.check(JSONObject(j))
        h.live["wifi_on"] = "true"; h.live["boost"] = ""; h.since["wifi_on"] = 12.0
        assertTrue(c("""{"c":"state","s":"wifi_on"}""")); assertFalse(c("""{"c":"state","s":"wifi_on","on":"off"}""")); assertTrue(c("""{"c":"state","s":"wifi_on","mins":12}""")); assertFalse(c("""{"c":"state","s":"wifi_on","mins":13}"""))
        assertFalse("not known is not on", c("""{"c":"state","s":"boost"}""")); assertFalse("and not off", c("""{"c":"state","s":"boost","on":"off"}"""))
        h.live["glucose"] = "120"; assertTrue(c("""{"c":"range","a":"{glucose}","from":"70","to":"180"}""")); assertFalse(c("""{"c":"range","a":"{glucose}","from":"70","to":"180","on":"out"}""")); h.live["glucose"] = ""; assertFalse(c("""{"c":"range","a":"{glucose}","from":"70","to":"180","on":"out"}"""))
    }
    @Test fun sinceWhen() {
        val m = JSONObject(); val s = Since(m); fun t(j: String) = JSONObject(j)
        val now = t("""{"s":"wifi_on","on":"off","mins":0}"""); val late = t("""{"s":"wifi_on","on":"off","mins":10}"""); val l = listOf(now, late)
        s.see("wifi_on", false, t0); assertEquals("it was off already", emptySet<String>(), s.hits(l, t0)); assertEquals(setOf(Since.key(late)), s.hits(l, t0 + 10 * min)); assertEquals("only once", emptySet<String>(), s.hits(l, t0 + 11 * min))
        s.see("wifi_on", true, t0 + 12 * min); s.see("wifi_on", null, t0 + 13 * min); s.see("wifi_on", false, t0 + 14 * min); assertEquals(setOf(Since.key(now)), s.hits(l, t0 + 14 * min)); assertEquals(3.0, s.mins("wifi_on", t0 + 17 * min)!!, 0.0)
    }

    // ---------- the pump ----------
    private fun cam(readings: String, wide: String = "{}", more: String = "") = JSONObject("""{"last":120,"lastAt":${t0 - min},"readings":[[${t0 - 11 * min},190],[${t0 - 6 * min},110],[${t0 - min},120]],"camapsScreen":{"readings":$readings,"wide":$wide}$more}""")
    private fun seen(k: String, v: Number, ago: Number) = """"$k":{"value":$v,"seenAt":${t0 - (ago.toDouble() * min).toLong()}}"""
    /** CamAPS shows a number on its screen and in its notification: the newest one counts, and an empty value says why */
    @Test fun newest() {
        fun s(screen: Int, note: Int) = Sugar(cam("{" + seen("pumpBatteryPercent", 50, screen) + "}").also { it.getJSONObject("camapsScreen").put("notificationReadings", JSONObject("{" + seen("pumpBatteryPercent", 40, note) + "}")) }, t0)
        fun Sugar.row(n: String) = Run.list(about()).first { it.getString("n") == n }
        assertEquals("40", s(5000, 3).value("pump_battery")); assertEquals("50", s(2, 5000).value("pump_battery")); val old = s(50_000, 40_000).row("pump_battery"); assertEquals("", old.getString("v")); assertEquals("old", old.getString("why")); assertEquals("40", old.getString("last"))
        val far = Sugar(cam("{" + seen("pumpBatteryPercent", 50, 90) + "}").also { it.getJSONObject("camapsScreen").put("latest", JSONObject("""{"pumpBatteryPercent":{"value":30,"seenAt":${t0 - 4 * min},"spare":true},"reservoirUnits":{"value":88,"seenAt":${t0 - 4 * min},"spare":true}}""")).put("latestTexts", JSONObject("""{"loopMode":{"value":"Auto mode","seenAt":${t0 - 4 * min},"spare":true}}""")) }, t0)
        assertEquals("30", far.value("pump_battery")); assertEquals("88", far.value("insulin_left")); assertEquals("Auto mode", far.value("loop_mode")); assertTrue(far.row("insulin_left").getBoolean("spare")); assertTrue(far.row("loop_mode").getBoolean("spare")); assertFalse(s(2, 5).row("pump_battery").has("spare"))
        val none = Sugar(JSONObject("""{"last":null,"readings":[]}"""), t0); assertEquals("never", none.row("pump_battery").getString("why")); assertEquals("none", none.row("glucose").getString("why")); for (r in Run.list(none.about())) assertTrue(r.toString(), r.getString("v").isNotEmpty() || r.getString("why").isNotEmpty())
    }
    /** Gluco 1.10 takes away what the other phone read too long ago: shown as N/A, unknown for everything that decides, and no older number instead */
    @Test fun notAvailable() {
        fun s(own: Int, far: String, key: String = "reservoirUnits") = Sugar(cam("{" + seen(key, 50, own) + "}").also { it.getJSONObject("camapsScreen").put("latest", JSONObject("{\"$key\":$far}")).put("latestTexts", JSONObject("""{"loopMode":{"na":true,"seenAt":${t0 - 45 * min},"spare":true}}""")) }, t0)
        val na = """{"na":true,"seenAt":${t0 - 45 * min},"spare":true}"""; val a = s(90, na)
        assertEquals("not the older own one", "", a.value("insulin_left")); assertTrue(a.na("insulin_left")); assertEquals("", a.value("loop_mode")); assertTrue(a.na("loop_mode"))
        for (n in listOf("insulin_left", "loop_mode")) { val r = Run.list(a.about()).first { it.getString("n") == n }; assertEquals("na", r.getString("why")); assertEquals(45, r.getInt("age")); assertTrue(r.getBoolean("spare")) }
        val own = s(10, na); assertEquals("read here later: that counts", "50", own.value("insulin_left")); assertFalse(own.na("insulin_left")); assertFalse(a.na("glucose")); assertFalse(a.na("pump_battery"))
        val low = JSONObject("""{"t":"loop","what":"reservoir","level":60}"""); val mem = JSONObject(); s(10, """{"value":90,"seenAt":${t0 - min},"spare":true}""").hits(listOf(low), mem); assertTrue(a.hits(listOf(low), mem).isEmpty()); assertEquals("still waits", "wait", mem.getString(Sugar.key(low)))
        assertNull("Boost: unknown, not off", s(90, """{"na":true,"seenAt":${t0 - 45 * min},"spare":true}""", "boostSecondsSeen").mode("boost"))
        val none = { n: String -> if (n == "insulin_left") "N/A" else null }; val get = { _: String -> "" }
        assertEquals("Left: N/A, ", Text.fill("Left: {insulin_left}, {pump_battery}", none, get)); assertEquals("Left: ", Text.fill("Left: {insulin_left}", get = get)); assertEquals("in a formula it stays empty", "empty", Text.fill("{= insulin_left == '' ? 'empty' : 'set'}", none, get))
    }
    /** an alarm clock: rings, is put off, is stopped; a timer; an alarm that is only set */
    @Test fun bell() {
        val s = 1000L; val b = Bell(t0); assertEquals("ring", b.see(true, t0 + s)); assertEquals("clock", b.kind); assertFalse(b.next(t0 + 600 * s, t0 + 20 * s)); assertNull(b.see(true, t0 + 20 * s)); assertEquals("snooze", b.see(false, t0 + 23 * s))
        assertEquals("ring", b.see(true, t0 + 601 * s)); assertEquals("clock", b.kind); b.next(t0 + 86_400 * s, t0 + 601 * s); assertEquals("stop", b.see(false, t0 + 640 * s)); assertFalse(b.next(0, t0 + 645 * s)); assertTrue(b.next(t0 + 90_000 * s, t0 + 700 * s))
        assertEquals("ring", b.see(true, t0 + 5000 * s)); assertEquals("other", b.kind); assertEquals("stop", b.see(false, t0 + 5010 * s))
        fun fits(t: String, on: String, kind: String) = Fits.ok(JSONObject(t), "alarm", mapOf("on" to on, "kind" to kind))
        assertTrue(fits("""{"t":"alarm"}""", "ring", "clock")); assertFalse(fits("""{"t":"alarm"}""", "ring", "other")); assertTrue(fits("""{"t":"alarm","which":"any"}""", "ring", "other")); assertTrue(fits("""{"t":"alarm","on":"end"}""", "snooze", "clock")); assertFalse(fits("""{"t":"alarm","on":"stop"}""", "snooze", "clock")); assertFalse(fits("""{"t":"alarm","on":"soon"}""", "ring", "clock"))
    }
    @Test fun rules() {
        fun p(l: String, vararg v: Pair<String, String>) = Rules.pick(JSONArray(l)) { t -> v.toMap()[t] ?: t }
        val l = """[{"a":"g","op":"lt","b":"70","color":"#FF0000","fx":"pulse"},{"a":"g","op":"between","b":"70","to":"180","color":"#00FF00","fx":"none"},{"a":"g","op":"mix","b":"180","to":"280","color":"#000000","color2":"#FFFFFF"}]"""
        assertEquals("#FF0000" to "pulse", p(l, "g" to "60")); assertEquals("#00FF00" to "", p(l, "g" to "118")); assertEquals("#808080" to "", p(l, "g" to "230")); assertNull(p(l, "g" to "")); assertNull(p(l, "g" to "⚠ no")); assertNull(p(l, "g" to "–")); assertNull(Rules.pick(null) { it })
        val e = { t: String, x: Map<String, String> -> JSONObject(t).let { Fits.ok(it, it.getString("t"), x) } }; assertTrue(e("""{"t":"first","at":"05:00"}""", mapOf("was" to "-1", "now" to "420"))); assertFalse(e("""{"t":"first","at":"05:00"}""", mapOf("was" to "400", "now" to "420"))); assertTrue(e("""{"t":"vol","level":80}""", mapOf("from" to "70", "to" to "85"))); assertFalse(e("""{"t":"heat","level":40}""", mapOf("from" to "41.0", "to" to "42.0")))
    }
    /** short, not too loud, and no click at either end */
    @Test fun tones() { for (k in Tones.kinds()) { val d = Tones.pcm(k); assertTrue(k, d.size in 300..Tones.RATE); assertTrue(k, d.maxOf { Math.abs(it.toInt()) } in 4000..26000); assertTrue(k, Math.abs(d.first().toInt()) < 400 && Math.abs(d.last().toInt()) < 400) } }
    @Test fun boost() {
        fun s(vararg r: String) = Sugar(cam("{${r.joinToString(",")}}"), t0)
        val on = s(seen("boostSecondsSeen", 3600, 10), seen("autoMode", 1, 10)); assertEquals("true", on.value("boost")); assertEquals("50", on.value("boost_left")); assertEquals("false", on.value("easeoff"))
        assertEquals("the main screen was seen later without it", "false", s(seen("boostSecondsSeen", 3600, 10), seen("autoMode", 1, 2)).value("boost"))
        assertEquals("nobody looked for long", "", s(seen("autoMode", 1, 50)).value("boost")); assertEquals("", s().value("boost")); assertEquals("its time is over", "false", s(seen("boostSecondsSeen", 300, 10), seen("autoMode", 1, 10)).value("boost"))
        // two looks tell which way the timer goes
        val m = JSONObject(); fun at(sec: Int, shift: Long) = Sugar(cam("{" + seen("boostSecondsSeen", sec, 0) + "," + seen("autoMode", 1, 0) + "}").let { JSONObject(it.toString().replace("$t0", "${t0 + shift}")) }, t0 + shift).also { it.learn(m) }
        at(600, 0); val b = at(900, 5 * min); assertEquals("true", b.value("boost")); assertEquals("", b.value("boost_left")); assertEquals(t0 + 5 * min - 900_000, b.start("boost"))
        val d = JSONObject(); Sugar(cam("{" + seen("boostSecondsSeen", 900, 5) + "}"), t0).learn(d); val x = Sugar(cam("{" + seen("boostSecondsSeen", 600, 0) + "}"), t0); x.learn(d); assertEquals("10", x.value("boost_left"))
    }
    @Test fun pumpAndPreview() {
        val wide = """{"events":[{"at":${t0 - 90 * min},"kind":"bolus","units":2.5},{"at":${t0 - 88 * min},"kind":"meal","grams":30,"units":null}],"basal":{"changes":[{"start":${t0 - 25 * min},"end":${t0 - 2 * min},"kind":"less"}]},"rates":{"readAt":${t0 - 3 * min},"usual":[{"start":${t0 - 60 * min},"end":${t0 + 60 * min},"rate":0.85}]}}"""
        val pts = (0..30).joinToString(",") { "[${t0 - min + it * 5 * min},${120 - it * 3},5]" }
        val s = Sugar(cam("{" + seen("pumpContactMinutesAgo", 2, 3) + "}", wide, ""","forecast":{"from":${t0 - min},"in30":102,"in60":84,"in120":null,"points":[$pts]},"stats":{"today":{"n":9,"average":130.4,"in_range":81.6},"week":{"n":0}}"""), t0)
        for ((k, v) in mapOf("pump_ok" to "true", "sensor_ok" to "true", "glucose_ok" to "true", "glucose_high" to "false", "bolus_last" to "2.5", "bolus_ago" to "90", "meal_carbs" to "30", "meal_ago" to "88", "insulin_change" to "less", "insulin_less" to "true", "insulin_more" to "false", "insulin_usual" to "0.85",
            "glucose_in_30" to "102", "glucose_in_60" to "84", "glucose_in_120" to "", "today_average" to "130", "today_in_range" to "82", "week_average" to "", "low_in" to "84")) assertEquals(k, v, s.value(k))
        assertEquals(t0 - 25 * min, s.start("insulin_less")); assertEquals(t0 - 6 * min, s.start("glucose_ok")); assertTrue(s.value("glucose_preview").startsWith("120,117"))
        val m = JSONObject(); val l = listOf(JSONObject("""{"t":"loop","what":"bolus"}"""), JSONObject("""{"t":"loop","what":"soonlow","level":90,"mins":60}"""), JSONObject("""{"t":"loop","what":"soonlow","level":90,"mins":30}"""))
        val before = Sugar(cam("{}", """{"events":[{"at":${t0 - 400 * min},"units":1}]}""", ""","forecast":{"from":$t0,"points":[[$t0,150],[${t0 + 60 * min},150]]}"""), t0); assertEquals(emptySet<String>(), before.hits(l, m)); assertEquals("a bolus found late doesn't count", setOf(Sugar.key(l[1])), s.hits(l, m))
        val none = Sugar(JSONObject("""{"last":null,"readings":[]}"""), t0); for (n in Sugar.NAMES) assertTrue(n, none.value(n) in listOf("", "mg/dL", "false"))
    }
    /** every formula in the ready-made shortcuts and screens works, with values and without any */
    @Test fun readyMadeFormulas() {
        val l = Regex("\\{=[^{}]*\\}").findAll(java.io.File("src/main/assets/ready.js").readText()).map { it.value.replace("\\n", "\n") }.toSet(); assertTrue("${l.size}", l.size > 25)
        for (e in l) for (given in listOf("", "5")) try { Text.fill(e) { n -> if (n in listOf("mins", "left", "count", "glasses")) "3" else given } } catch (x: Exception) { fail("$e with “$given”: ${x.message}") }
        assertEquals("on, 12 min left", Text.fill("{= boost = 'true' ? 'on, ' + default(boost_left, '?') + ' min left' : 'off'}") { if (it == "boost") "true" else "12" })
    }
}
