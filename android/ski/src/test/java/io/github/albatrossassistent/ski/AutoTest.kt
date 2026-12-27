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
    @Test fun hutsAndSpot() {
        val p = JSONObject(piece.toString()).put("p", JSONArray().put(JSONArray(listOf(3, "Gratalm", "restaurant", line(47.03 to 10.3, 47.03 to 10.301, 47.0307 to 10.301, 47.0307 to 10.3)))).put(JSONArray(listOf(4, "Skihütte", "hut", line(47.04 to 10.3)))))
        val s = Slopes(listOf(p, p)); assertEquals(2, s.huts.size); assertEquals("easy", s.near(47.0202, 10.31)[0].diff)
        val a = s.hut(47.0303, 10.3005)!!; assertEquals("Gratalm", a.name); assertEquals("restaurant", a.diff); assertEquals(0.0, a.m, .01)   // inside its outline
        assertEquals(22.7, s.hut(47.0302, 10.3013)!!.m, 1.0); val b = s.hut(47.0401, 10.3)!!; assertEquals("Skihütte", b.name); assertEquals(11.1, b.m, 1.0)
        val sp = Spot(); fun take(la: Double, lo: Double, still: Double = 0.0, acc: Double = 10.0, going: String = "") = sp.take(s, la, lo, acc, going, still)
        assertFalse(take(47.005, 10.305)); assertNull(sp.now); assertTrue(take(47.005, 10.305)); assertEquals("lift", sp.now!!.getString("kind")); assertEquals("Gratbahn", sp.now!!.getString("name")); assertFalse(take(47.005, 10.305))
        assertFalse(take(47.0202, 10.31)); assertFalse(take(47.005, 10.305)); assertFalse(take(47.0202, 10.31)); assertTrue(take(47.0202, 10.31))   // twice in a row, not twice at all
        assertEquals("run", sp.now!!.getString("kind")); assertEquals("easy", sp.now!!.getString("diff"))
        assertFalse(take(47.0303, 10.3005, 30.0)); assertTrue(take(47.0303, 10.3005, 30.0)); assertNull(sp.now)                       // passing by a hut is no visit
        take(47.0303, 10.3005, 90.0); assertTrue(take(47.0303, 10.3005, 95.0)); assertEquals("Gratalm", sp.now!!.getString("name"))
        assertFalse(take(47.005, 10.305, acc = 80.0)); assertFalse(take(47.005, 10.305, acc = 80.0)); assertEquals("hut", sp.now!!.getString("kind"))
    }
    @Test fun standingStill() {
        val t = Today(); t.add("100.0,47.0,10.3,1500,0,5"); t.add("130.0,47.0001,10.3,1500,0,5"); assertEquals(100.0, t.stillFrom, 0.0); t.add("160.0,47.001,10.3,1500,3,5"); assertEquals(160.0, t.stillFrom, 0.0); assertEquals(47.001, t.nowLat, 1e-9)
        t.add("170.0,47.002,10.3,1500,3,80"); assertEquals(160.0, t.stillFrom, 0.0)                                                    // too unsure to count
    }
    @Test fun nearEnoughToBegin() {
        val s = Slopes(listOf(piece)); fun hit(la: Double, lo: Double) = s.near(la, lo)[0]
        assertTrue(Auto.close(hit(47.0205, 10.31), 15.0)); assertFalse(Auto.close(hit(47.0207, 10.31), 15.0)); assertTrue(Auto.close(hit(47.0207, 10.31), 95.0)); assertFalse(Auto.close(hit(47.0205, 10.31), 150.0)); assertFalse(Auto.close(null, 5.0))
    }
    @Test fun tunes() { assertEquals(((150 + 150 + 230 + 420) * 22050 / 1000).toDouble(), Sound.pcm(Sound.START).size.toDouble(), 4.0); val p = Sound.pcm(Sound.TOP); assertTrue(p.any { it > 10000 }); assertEquals(0, p[0].toInt()) }
    @Test fun bottomsAndIds() {
        val s = Slopes(listOf(piece)); val b = s.bottom(47.0003, 10.3)!!; assertEquals("Gratbahn", b.first); assertEquals(33.4, b.second, 1.0)
        assertEquals("l1", s.near(47.005, 10.305)[0].id); assertEquals("r2", s.near(47.0202, 10.31)[0].id)
    }
    @Test fun window() {
        val z = ZoneId.of("Europe/Vienna"); fun at(h: Int, m: Int) = ZonedDateTime.of(2026, 12, 27, h, m, 0, 0, z)
        assertEquals(510 to 990, Auto.window("08:30-16:30")); assertNull(Auto.window("16:30-08:30")); assertNull(Auto.window("")); assertNull(Auto.window("8:70-9:00"))
        assertEquals(at(8, 30), Auto.next("08:30-16:30", at(6, 0), false))
        assertEquals(at(10, 2), Auto.next("08:30-16:30", at(10, 0), true)); assertEquals(at(10, 10), Auto.next("08:30-16:30", at(10, 0), false))
        assertEquals(at(8, 30).plusDays(1), Auto.next("08:30-16:30", at(17, 0), false)); assertNull(Auto.next("", at(10, 0), false))
    }
}
