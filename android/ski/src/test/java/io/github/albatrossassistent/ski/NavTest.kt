package io.github.albatrossassistent.ski

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NavTest {
    /** 1 km straight north, a point every 100 m: a lift, then from 500 m a red slope */
    private val plan = JSONObject().put("to", "Gratalm").put("secs", 300)
        .put("pts", JSONArray((0..10).map { JSONArray().put(47.0 + it * 100 / 111195.0).put(10.3) }))
        .put("steps", JSONArray().put(JSONObject().put("at", 0).put("say", "Take the chairlift Gratbahn.")).put(JSONObject().put("at", 5).put("say", "Ski the red slope 12.").put("now", "This is slope 12.")))
    private fun at(m: Double, east: Double = 0.0) = (47.0 + m / 111195.0) to (10.3 + east / (111195.0 * Math.cos(Math.toRadians(47.0))))

    @Test fun guides() {
        val g = Guide(plan); var t = 0L; fun go(m: Double, east: Double = 0.0, wait: Long = 2000) = at(m, east).let { t += wait; g.take(it.first, it.second, 8.0, t) }
        assertEquals(1000.0, g.total, 1.0)
        assertEquals("It'll take you about 5 minutes. Take the chairlift Gratbahn.", go(0.0))
        assertNull(go(300.0)); assertEquals("In 100 metres, ski the red slope 12.", go(400.0)); assertNull(go(420.0))
        assertEquals("This is slope 12.", go(495.0)); assertEquals(1, g.step)
        assertNull(go(600.0, 200.0)); assertNull(go(600.0, 200.0, 10_000)); assertEquals("You're off the route, it's about 200 metres away.", go(600.0, 200.0, 15_000)); assertTrue(g.off)
        assertNull(go(600.0, 200.0, 30_000)); assertEquals("Nice, you're back on the route.", go(620.0))
        assertEquals("That's it, you're at Gratalm. Enjoy!", go(985.0)); assertTrue(g.over); assertNull(go(990.0))
    }
    @Test fun theBestVoiceFirst() {
        val l = listOf(Voice.Pick("en-us-a", "US", 400, false), Voice.Pick("en-gb-old", "GB", 200, false), Voice.Pick("en-gb-net", "GB", 500, true), Voice.Pick("en-gb-b", "GB", 400, false), Voice.Pick("en-au-c", "AU", 400, false))
        assertEquals(listOf("en-gb-net", "en-gb-b", "en-us-a", "en-au-c", "en-gb-old"), Voice.order(l, true).map { it.id })
        assertEquals("without internet only those on the phone", listOf("en-gb-b", "en-us-a", "en-au-c", "en-gb-old"), Voice.order(l, false).map { it.id })
    }
    @Test fun announcedTooLateInFull() { val g = Guide(plan); g.take(47.0, 10.3, 8.0, 0); val p = at(495.0); assertEquals("Ski the red slope 12.", g.take(p.first, p.second, 8.0, 9000)) 
    }
    @Test fun unsureOrEmpty() { val g = Guide(plan); assertNull(g.take(47.0, 10.3, 90.0, 0)); assertNull(Guide(JSONObject().put("pts", JSONArray()).put("steps", JSONArray())).take(47.0, 10.3, 5.0, 0)) }
}
