package io.github.albatrossassistent.gluco

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GlucoPredictTest {
    private val m = 60_000L
    private val t0 = 1_000_000_000_000L
    private fun flat(v: Int) = (0..60 step 5).map { (t0 - (60 - it) * m) to v }

    @Test fun insulinCurveStartsFullAndIsGoneAfterFiveHours() {
        assertEquals(1.0, GlucoPredict.iobFrac(0.0), 1e-9)
        assertEquals(0.0, GlucoPredict.iobFrac(300.0), 1e-9)
        assertTrue(GlucoPredict.iobFrac(75.0) in 0.6..0.85)
        assertTrue(GlucoPredict.iobFrac(120.0) < GlucoPredict.iobFrac(60.0))
    }

    @Test fun nothingGoingOnStaysFlat() {
        val r = GlucoPredict.predict(flat(120), emptyList(), emptyList(), 50.0, 10.0)!!
        assertEquals(120.0, r.points.last().value, 0.5)
    }

    @Test fun aBolusFullyWorkingLowersByUnitsTimesSensitivity() {
        val r = GlucoPredict.predict(flat(200), listOf(GlucoPredict.Dose(t0, 2.0)), emptyList(), 40.0, 10.0, horizonMin = 300)!!
        assertEquals(120.0, r.points.last().value, 1.0)
        assertEquals(2.0, r.iob, 0.01)
    }

    @Test fun carbsRaiseByGramsTimesSensitivityOverRatio() {
        val r = GlucoPredict.predict(flat(100), emptyList(), listOf(GlucoPredict.Carbs(t0, 30.0, 180)), 50.0, 10.0, horizonMin = 240)!!
        assertEquals(250.0, r.points.last().value, 1.0)
        assertEquals(30.0, r.cob, 0.01)
    }

    @Test fun anUnexplainedFallIsCarriedOnAndFades() {
        val falling = (0..60 step 5).map { (t0 - (60 - it) * m) to (160 - it) }       // -1 mg/dL a minute, nothing to explain it
        val r = GlucoPredict.predict(falling, emptyList(), emptyList(), 50.0, 10.0)!!
        assertEquals(-1.0, r.deviation, 0.01)
        assertEquals(100.0 - 10, r.points.last().value, 1.0)                           // fades out over 20 minutes: 10 mg/dL in all
    }

    @Test fun aBurstOfCatchUpReadingsDoesNotSwingTheForecast() {
        // steady at 190, then after a gap the missed readings of a fall arrive within two minutes, each stamped on arrival
        val steady = (0..20 step 2).map { (t0 - (40 - it) * m) to 190 }
        val burst = listOf(185, 176, 168, 160, 152).mapIndexed { i, v -> (t0 - 2 * m + i * 30_000L) to v }
        val r = GlucoPredict.predict(steady + burst, emptyList(), emptyList(), 50.0, 10.0)!!
        assertTrue(r.deviation >= -1.0)
        assertTrue(r.points.last().value > 152 - 15)                                    // was 152 - 120 with the two-reading trend
    }

    @Test fun aSteepTrendIsKeptWithinOneAMinute() {
        val rising = (0..20 step 2).map { (t0 - (20 - it) * m) to (100 + 5 * it) }
        assertEquals(1.0, GlucoPredict.predict(rising, emptyList(), emptyList(), 50.0, 10.0)!!.deviation, 1e-9)
    }

    @Test fun theSameBolusSeenTwiceCountsOnce() {
        val d = GlucoPredict.dedupe(listOf(GlucoPredict.Dose(t0, 4.2), GlucoPredict.Dose(t0 + 12 * m, 4.2), GlucoPredict.Dose(t0 + 30 * m, 1.0)))
        assertEquals(2, d.size)
        assertNotNull(GlucoPredict.isfFromDaily(36.0))
        assertEquals(50.0, GlucoPredict.isfFromDaily(36.0)!!, 0.01)
    }
}
