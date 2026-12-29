package io.github.albatrossassistent.ski

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale

class TodayTest {
    private var t = 1_700_000_000.0; private var lat = 47.0
    private fun Today.go(from: Double, to: Double, secs: Int, v: Double, baro: Boolean = true, noise: Double = 0.0) { for (i in 0..secs) { t += 1; lat += v / 111195 * (if (to < from) 1 else -1); val h = from + (to - from) * i / secs + (if (i % 2 == 0) noise else -noise); add(String.format(Locale.US, "%.1f,%.6f,%.6f,%.1f,%.2f,5.0,%s", t, lat, 11.0, h + 30, v, if (baro) String.format(Locale.US, "%.1f", h) else "")) } }
    @Test fun aDay() { val d = Today()
        d.go(1000.0, 1000.0, 60, 0.5); assertEquals(0, d.runs + d.lifts)
        d.go(1000.0, 1500.0, 300, 5.0); assertEquals(1, d.lifts); assertEquals("lift", d.going)
        d.go(1500.0, 1000.0, 120, 18.0, noise = 2.0); assertEquals(1, d.runs); assertEquals("run", d.going); assertEquals(500.0, d.drop, 15.0)
        d.go(1000.0, 1400.0, 200, 5.0); d.go(1400.0, 1000.0, 100, 15.0); assertEquals(2, d.lifts); assertEquals(2, d.runs); assertEquals(900.0, d.drop, 25.0); assertEquals(18.0, d.top, .01)
        assertEquals(300 * 5 + 120 * 18 + 200 * 5 + 100 * 15.0, d.far, 250.0)
        // the main screen: each run with its length and top speed, the average only on skis
        assertEquals(2, d.rides.size); assertEquals(2160.0, d.rides[0].far, 120.0); assertEquals(1500.0, d.rides[1].far, 120.0); assertEquals(18.0, d.rides[0].top, .01); assertEquals(15.0, d.rides[1].top, .01)
        assertEquals(500.0, d.rides[0].drop, 30.0); assertEquals(3660.0, d.skied, 200.0); assertEquals(3660 / 220.0, d.avg, .8) }
    @Test fun theLiftIsNotPartOfTheRun() { val d = Today(); d.go(1000.0, 1300.0, 100, 5.0); d.go(1300.0, 1000.0, 60, 15.0); val r = d.rides[0].far; d.go(1000.0, 1300.0, 100, 5.0); assertEquals(1, d.rides.size); assertEquals(r, d.rides[0].far, 30.0); assertEquals(0.0, Today().avg, 0.0) }
    @Test fun aShortClimbDoesNotSplitARun() { val d = Today(); d.go(1000.0, 1500.0, 300, 5.0); d.go(1500.0, 1300.0, 60, 15.0); d.go(1300.0, 1340.0, 200, 2.0); d.go(1340.0, 1000.0, 90, 15.0)
        assertEquals(1, d.rides.size); assertEquals(900 + 400 + 1350.0, d.skied, 200.0); assertEquals(540.0, d.rides[0].drop, 40.0); assertEquals(15.0, d.rides[0].top, .01)
        d.go(1000.0, 1100.0, 90, 3.0); d.go(1100.0, 1000.0, 30, 10.0); assertEquals("a short drag lift is a lift", 2, d.rides.size) }
    @Test fun badLines() { val d = Today(); d.add("#p,1700000000.0"); d.add(""); d.add("17000"); d.add("1700000001.0,47,11,1000,90.0,5,"); d.add("1700000002.0,47,11,1000,40.0,80,"); assertEquals(0.0, d.top, .0); assertEquals(0, d.runs) }
    @Test fun barometerComesLater() { val d = Today(); d.go(1000.0, 1000.0, 30, 0.0, baro = false); d.go(1000.0, 1000.0, 30, 0.0); assertEquals(0, d.runs + d.lifts); assertEquals(0.0, d.drop, 1.0) }
    @Test fun theWayStaysShort() { val d = Today(); d.go(3000.0, 1000.0, 9000, 20.0); assertTrue(d.line.size <= 4001); val w = d.way(500); assertEquals(500, w.size); assertEquals(d.line.last()[0], w.last()[0], 0.0) }
    @Test fun suddenStopsAndTheRun() {
        val t = Today(); var s = 100.0; fun at(m: Double, v: Double) { t.add(String.format(java.util.Locale.US, "%.1f,%.6f,10.3,1500,%.2f,5", s, 47.0 + m / 111195.0, v)); s += 1 }
        var m = 0.0; repeat(10) { m += 9; at(m, 9.0) }; assertEquals(9.0, t.runTop, 0.0)
        at(m + 4, 4.0); at(m + 5, 0.3); repeat(29) { at(m + 5, 0.1) }; assertEquals(0, t.stops); at(m + 5, 0.0); assertEquals(1, t.stops)   // a hard stop and 30 s still
        val u = Today(); s = 100.0; fun at2(m: Double, v: Double) { u.add(String.format(java.util.Locale.US, "%.1f,%.6f,10.3,1500,%.2f,5", s, 47.0 + m / 111195.0, v)); s += 1 }
        repeat(10) { at2(it * 9.0, 9.0) }; repeat(6) { at2(90.0 + it * 3, 3.0 - it * .4) }; repeat(40) { at2(108.0, 0.1) }; assertEquals("slowing down slowly is no sudden stop", 0, u.stops)
        assertEquals(t.slowFrom > 0, true); assertEquals(1500.0, t.dayLow, 1.0)
    }
}
