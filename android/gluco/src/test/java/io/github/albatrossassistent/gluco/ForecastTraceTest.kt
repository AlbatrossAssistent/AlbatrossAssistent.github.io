package io.github.albatrossassistent.gluco

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ForecastTraceTest {
    private val minute = 60_000L
    private val start = 1_700_000_000_000L

    @Test fun comparesAtTargetTimeAndNeverScoresBeforeIt() {
        val old = ForecastTrace.Snapshot(start, listOf(120, 150), null)
        val readings = listOf(start to 82, start + 28 * minute to 101, start + 31 * minute to 110)
        val early = ForecastTrace.compare(listOf(old), readings, start + 29 * minute)
        assertTrue(early.getValue(30).points.isEmpty())
        val later = ForecastTrace.compare(listOf(old), readings, start + 121 * minute)
        val point = later.getValue(30).points.single()
        assertEquals(start + 30 * minute, point.target)
        assertEquals(120, point.predicted)
        assertEquals(readings.last(), point.actual)
        assertNull(later.getValue(60).points.single().actual)
        assertTrue(later.getValue(120).points.isEmpty())
    }

    @Test fun gapsDoNotCountAsZeroAndEachHorizonHasItsOwnSampleSize() {
        val rows = (0..5).map { i ->
            val at = start + i * 10 * minute
            ForecastTrace.Snapshot(at, listOf(120, 130, 140), at + 1000)
        }
        val readings = (0..4).map { i -> start + (30 + i * 10) * minute to if (i % 2 == 0) 105 else 130 }
        val results = ForecastTrace.compare(rows, readings, start + 121 * minute)
        assertEquals(5, results.getValue(30).count)
        assertEquals(13.0, results.getValue(30).meanError!!, 0.001)
        assertEquals(2, results.getValue(60).count)
        assertNull(results.getValue(60).meanError)
        assertEquals(140, results.getValue(120).points.single().predicted)
        assertEquals(0, results.getValue(120).count)
    }

    @Test fun includesFourMinuteBoundaryAndExpiresOldSnapshots() {
        val row = ForecastTrace.Snapshot(start, listOf(100, 110, 125), start)
        val readings = listOf(start + 34 * minute to 98, start + 65 * minute to 115)
        val result = ForecastTrace.compare(listOf(row), readings, start + 66 * minute)
        assertEquals(1, result.getValue(30).count)
        assertEquals(0, result.getValue(60).count)
        val expired = ForecastTrace.compare(listOf(row), readings, start + ForecastTrace.KEEP)
        assertTrue(expired.values.all { it.points.isEmpty() })
    }
}
