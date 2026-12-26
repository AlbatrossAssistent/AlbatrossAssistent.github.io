package io.github.albatrossassistent.ski

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

class AutoTest {
    /** a line as the pieces have it: 1/100000 degree, the first point, then steps */
    private fun line(vararg p: Pair<Double, Double>): JSONArray { val a = JSONArray(); var la = 0L; var lo = 0L; for ((x, y) in p) { val X = Math.round(x * 1e5); val Y = Math.round(y * 1e5); a.put(X - la).put(Y - lo); la = X; lo = Y }; return a }
    private val piece = JSONObject()
        .put("l", JSONArray().put(JSONArray(listOf(1, "chair_lift", "Gratbahn", 4, "Silvretta Arena", line(47.0 to 10.3, 47.01 to 10.31)))))
        .put("r", JSONArray().put(JSONArray(listOf(2, "Talabfahrt", "1", "easy", false, line(47.02 to 10.3, 47.02 to 10.32)))))

    @Test fun onLiftOrPiste() {
        val s = Slopes(listOf(piece, piece)); assertEquals(2, s.lines.size)                      // the same lines from two pieces count once
        val h = s.near(47.005, 10.305); assertEquals("lift", h[0].kind); assertEquals("Gratbahn", h[0].name); assertEquals("Silvretta Arena", h[0].area); assertEquals(0.0, h[0].m, 1.0)
        assertTrue(Auto.on(h[0], 10.0)); assertFalse(Auto.on(h[0], 80.0))                      // a position this unsure says nothing
        val r = s.near(47.0202, 10.31)[0]; assertEquals("run", r.kind); assertEquals(22.0, r.m, 1.0); assertTrue(Auto.on(r, 30.0)); assertFalse(Auto.on(r, 10.0)); assertEquals("Silvretta Arena", r.area)
        assertFalse(Auto.on(s.near(47.0205, 10.31)[0], 15.0))                                  // 55 m away: beside it, not on it
        assertEquals(listOf("94_20"), Slopes.names(47.2, 10.3)); assertEquals(listOf("93_20", "94_20"), Slopes.names(47.0, 10.3))
    }
    @Test fun window() {
        val z = ZoneId.of("Europe/Vienna"); fun at(h: Int, m: Int) = ZonedDateTime.of(2026, 12, 27, h, m, 0, 0, z)
        assertEquals(510 to 990, Auto.window("08:30-16:30")); assertNull(Auto.window("16:30-08:30")); assertNull(Auto.window("")); assertNull(Auto.window("8:70-9:00"))
        assertEquals(at(8, 30), Auto.next("08:30-16:30", at(6, 0), false))
        assertEquals(at(10, 3), Auto.next("08:30-16:30", at(10, 0), true)); assertEquals(at(10, 10), Auto.next("08:30-16:30", at(10, 0), false))
        assertEquals(at(8, 30).plusDays(1), Auto.next("08:30-16:30", at(17, 0), false)); assertNull(Auto.next("", at(10, 0), false))
    }
}
