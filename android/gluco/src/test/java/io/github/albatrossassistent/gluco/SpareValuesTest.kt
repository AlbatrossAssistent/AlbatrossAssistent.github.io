package io.github.albatrossassistent.gluco

import io.github.albatrossassistent.app.Trend
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SpareValuesTest {
    private val now = 1_800_000_000_000L
    private fun s(v: String, minutesAgo: Long) = SpareValues.Seen(v, now - minutesAgo * 60_000L)

    @Test fun theNewerPhoneWins() {
        val r = SpareValues.newest(mapOf("reservoirUnits" to s("90", 60), "activeInsulin" to s("1.2", 1)),
            mapOf("reservoirUnits" to s("83", 2), "activeInsulin" to s("1.5", 4), "pumpBatteryPercent" to s("60", 2)), now)
        assertEquals("83" to true, r["reservoirUnits"]!!.let { it.first.value to it.second })
        assertEquals("1.2" to false, r["activeInsulin"]!!.let { it.first.value to it.second })
        assertEquals(true, r["pumpBatteryPercent"]!!.second)
    }
    @Test fun oldAndFutureValuesAreLeftOut() {
        val r = SpareValues.newest(mapOf("reservoirUnits" to s("90", 25 * 60)), mapOf("reservoirUnits" to s("83", -10), "autoMode" to s("1.0", 24 * 60 + 1)), now)
        assertTrue(r.isEmpty())
        // an old own value never hides a good one from the spare phone
        assertEquals("83", SpareValues.newest(mapOf("reservoirUnits" to s("90", 25 * 60)), mapOf("reservoirUnits" to s("83", 5)), now)["reservoirUnits"]!!.first.value)
    }
    @Test fun anOldValueFromTheSparePhoneIsNoValue() {
        val r = SpareValues.shown(mapOf("activeInsulin" to s("1.2", 90), "reservoirUnits" to s("90", 60)),
            mapOf("reservoirUnits" to s("83", 31), "pumpBatteryPercent" to s("60", 30), "autoMode" to s("1.0", 3 * 24 * 60), "loopMode" to s("x", -10)), now)
        assertEquals(SpareValues.Shown(null, now - 31 * 60_000L, true), r["reservoirUnits"])          // nor does the older own one come back
        assertEquals("60", r["pumpBatteryPercent"]!!.value)
        assertEquals(SpareValues.Shown(null, now - 3 * 24 * 60 * 60_000L, true), r["autoMode"])       // still said after days
        assertEquals(SpareValues.Shown("1.2", now - 90 * 60_000L, false), r["activeInsulin"])         // read here: shown with its age, as before
        assertFalse("loopMode" in r)
    }
    @Test fun onlyKnownPlainValuesAreTaken() {
        assertTrue(SpareValues.valid("reservoirUnits", "83.0")); assertTrue(SpareValues.valid("loopMode", "CamAPS Liberty"))
        for ((k, v) in listOf("reservoirUnits" to "NaN", "reservoirUnits" to "x", "calculatorTotalUnits" to "5", "bolusReviewUnits" to "2", "companion" to "1", "loopMode" to "")) assertFalse("$k $v", SpareValues.valid(k, v))
    }

    @Test fun messagesThatOvertakeEachOtherAreAllAnsweredButNoneTwice() {
        val o = CamapsPeer.Once()
        assertTrue(o.accept(now + 2, "c", now)); assertTrue(o.accept(now, "a", now)); assertTrue(o.accept(now + 1, "b", now)); assertTrue(o.accept(now, "d", now))
        for (x in listOf("a", "b", "c", "d")) assertFalse(o.accept(now, x, now + 60_000))
        // too old or too far ahead: refused, also once the list has forgotten it
        assertFalse(o.accept(now, "a", now + 120_001)); assertFalse(o.accept(now - 120_001, "e", now)); assertFalse(o.accept(now + 120_001, "f", now))
        assertTrue(o.accept(now + 130_000, "g", now + 130_000))
    }

    private fun l(vararg v: Int, every: Int = 5) = v.mapIndexed { i, x -> now + i * every * 60_000L to x }
    @Test fun oneJumpyReadingDoesNotSwingTheArrow() {
        assertEquals("→", Trend.arrow(l(120, 121, 119, 131)))          // was ↑ (12 in 5 minutes)
        assertEquals("→", Trend.arrow(l(150, 150, 151, 144)))          // was ↘
        assertEquals("→", Trend.arrow(l(100, 102, 103, 105)))
    }
    @Test fun aRealRiseOrFallStillShows() {
        assertEquals("↑", Trend.arrow(l(100, 115, 130, 145))); assertEquals("↓", Trend.arrow(l(180, 165, 150, 135)))
        assertEquals("↗", Trend.arrow(l(100, 108, 115, 124))); assertEquals("↘", Trend.arrow(l(124, 115, 108, 100)))
        assertEquals("↓", Trend.arrow(l(100, 97, 94, 91, 88, 85, every = 1)))   // a reading every minute
        assertEquals(3.0, Trend.slope(l(100, 115, 130, 145))!!, 1e-9)
    }
    @Test fun tooLittleToSay() {
        assertEquals("", Trend.arrow(emptyList())); assertEquals("", Trend.arrow(l(100)))
        assertNull(Trend.slope(l(100, 110, every = 2))); assertNull(Trend.slope(l(100, 160, every = 40)))
        assertEquals("↑", Trend.arrow(l(100, 115)))
    }
}
