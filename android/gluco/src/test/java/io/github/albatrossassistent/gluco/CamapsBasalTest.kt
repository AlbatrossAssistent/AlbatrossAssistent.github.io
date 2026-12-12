package io.github.albatrossassistent.gluco

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CamapsBasalTest {
    private val m = 60_000L
    private val t0 = 1_000_000_000_000L
    private fun seg(a: Int, b: Int, rate: Double, planned: Boolean = false) = CamapsChart.Segment(t0 + a * m, t0 + b * m, rate, planned)

    private val usual = listOf(seg(0, 240, 1.0))
    private fun g(vararg v: Pair<Int, Int>) = v.map { (t0 + it.first * m) to it.second }

    @Test fun addedInsulinIsFoundWithItsUnitsAndGlucose() {
        val delivered = listOf(seg(0, 60, 1.0), seg(60, 120, 1.6), seg(120, 240, 1.0))
        val glucose = g(45 to 170, 60 to 190, 75 to 205, 120 to 180)
        val l = CamapsBasal.analyze(delivered, usual, glucose, t0 + 240 * m)
        assertEquals(1, l.size)
        assertEquals("more", l[0].kind)
        assertEquals(0.6, l[0].extra, 0.001)
        assertEquals(190, l[0].glucoseStart)
        assertEquals(1, l[0].trend)
    }

    @Test fun takenAwayAndStoppedAreTold() {
        val delivered = listOf(seg(0, 30, 0.5), seg(30, 90, 0.0), seg(90, 240, 1.0))
        val glucose = g(15 to 100, 30 to 82, 45 to 70, 90 to 78)
        val l = CamapsBasal.analyze(delivered, usual, glucose, t0 + 240 * m)
        assertEquals(listOf("less", "off"), l.map { it.kind })
        assertEquals(-0.25, l[0].extra, 0.001)
        assertEquals(-1.0, l[1].extra, 0.001)
        assertEquals(-1, l[1].trend)
        val (added, removed) = CamapsBasal.totals(l, t0, t0 + 240 * m)
        assertEquals(0.0, added, 0.001)
        assertEquals(1.25, removed, 0.001)
    }

    @Test fun smallWigglesAndShortBlipsAreIgnored() {
        val delivered = listOf(seg(0, 100, 1.05), seg(100, 103, 2.0), seg(103, 240, 0.95))
        assertTrue(CamapsBasal.analyze(delivered, usual, emptyList(), t0 + 240 * m).isEmpty())
    }

    @Test fun neighbouringStepsOfTheSameKindAreOneChange() {
        val delivered = listOf(seg(0, 40, 1.5), seg(40, 80, 2.0), seg(80, 240, 1.0))
        val l = CamapsBasal.analyze(delivered, usual, emptyList(), t0 + 240 * m)
        assertEquals(1, l.size)
        assertEquals(80 * m, l[0].end - l[0].start)
        assertEquals(1.0 * 40 / 60 + 0.5 * 40 / 60, l[0].extra, 0.001)
        assertNull(l[0].glucoseStart)
    }

    @Test fun plannedFutureIsNotCounted() {
        val delivered = listOf(seg(0, 60, 1.0), seg(60, 120, 2.0, planned = true))
        val l = CamapsBasal.analyze(delivered, usual, emptyList(), t0 + 60 * m)
        assertTrue(l.single().planned)
        assertEquals(0.0, CamapsBasal.totals(l, t0, t0 + 60 * m).first, 0.001)
    }

    @Test fun runningMinutesCountsTheChangeThatIsStillGoingOn() {
        val delivered = listOf(seg(0, 100, 1.0), seg(100, 160, 0.0), seg(160, 240, 0.0))
        val l = CamapsBasal.analyze(delivered, usual, emptyList(), t0 + 200 * m)
        assertEquals(100, CamapsBasal.runningMinutes(l, setOf("off"), t0 + 200 * m))
        assertEquals(0, CamapsBasal.runningMinutes(l, setOf("more"), t0 + 200 * m))
    }

    @Test fun mergeKeepsTheEarlierPartWhenTheGraphEdgeMoves() {
        val first = CamapsBasal.analyze(listOf(seg(0, 60, 1.6), seg(60, 240, 1.0)), usual, emptyList(), t0 + 240 * m)
        val saved = CamapsBasal.merge(emptyList(), first, t0, t0 + 240 * m, t0 + 240 * m, 48 * 3_600_000L)
        // later the graph starts at minute 30: the same change is now seen as 30..60
        val later = CamapsBasal.analyze(listOf(CamapsChart.Segment(t0 + 30 * m, t0 + 60 * m, 1.6), CamapsChart.Segment(t0 + 60 * m, t0 + 300 * m, 1.0)),
            listOf(CamapsChart.Segment(t0 + 30 * m, t0 + 300 * m, 1.0)), emptyList(), t0 + 300 * m)
        val merged = CamapsBasal.merge(saved, later, t0 + 30 * m, t0 + 300 * m, t0 + 300 * m, 48 * 3_600_000L)
        assertEquals(1, merged.size)
        assertEquals(t0, merged[0].start)
        assertEquals(0.6, merged[0].extra, 0.01)
    }

    @Test fun netDosesAreTheInsulinAboveAndBelowTheUsualRate() {
        // on whole 5 minutes: 1 h at 1.6 U/h over a usual 1.0: +0.6 U; 30 min at 0: -0.5 U; at the usual rate: nothing
        val a0 = t0 - t0 % (5 * m)
        fun s5(a: Int, b: Int, r: Double) = CamapsChart.Segment(a0 + a * m, a0 + b * m, r)
        val delivered = listOf(s5(0, 60, 1.6), s5(60, 90, 0.0), s5(90, 120, 1.0))
        val d = CamapsBasal.netDoses(delivered, listOf(s5(0, 240, 1.0)), a0, a0 + 120 * m)
        assertEquals(0.6, d.filter { it.at < a0 + 60 * m }.sumOf { it.units }, 1e-6)
        assertEquals(-0.5, d.filter { it.at >= a0 + 60 * m && it.at < a0 + 90 * m }.sumOf { it.units }, 1e-6)
        assertTrue(d.none { it.at >= a0 + 90 * m })
        assertEquals(12, d.count { it.at < a0 + 60 * m })      // every 5 minutes
    }

    @Test fun nothingIsAssumedWhereTheGraphShowedNothing() {
        val d = CamapsBasal.netDoses(listOf(seg(0, 30, 2.0)), usual, t0, t0 + 120 * m)
        assertEquals(0.5, d.sumOf { it.units }, 1e-6)
        assertTrue(CamapsBasal.netDoses(emptyList(), usual, t0, t0 + 60 * m).isEmpty())
    }

    @Test fun aMisreadScaleIsNotTrusted() {
        // seen on a phone: the scale read wrong, rates from -58 to +75 U/h
        assertTrue(!CamapsBasal.plausible(listOf(seg(0, 30, -55.4), seg(30, 60, 75.2)), listOf(seg(0, 60, -48.65))))
        assertTrue(!CamapsBasal.plausible(listOf(seg(0, 30, 1.2)), listOf(seg(0, 60, 40.0))))
        assertTrue(CamapsBasal.plausible(listOf(seg(0, 30, 1.3), seg(30, 60, 0.0)), listOf(seg(0, 60, 0.5))))
    }

    @Test fun ratesAreKeptAcrossReadingsAndOldPlansDropped() {
        val first = listOf(seg(0, 100, 1.2), seg(100, 130, 1.5, planned = true))
        val second = listOf(seg(60, 160, 0.8), seg(160, 180, 0.4, planned = true))
        val l = CamapsBasal.mergeRates(first, second, t0 + 60 * m, t0 + 160 * m, 48 * 60 * m)
        assertEquals(listOf(seg(0, 60, 1.2), seg(60, 160, 0.8), seg(160, 180, 0.4, planned = true)), l)
    }
}
