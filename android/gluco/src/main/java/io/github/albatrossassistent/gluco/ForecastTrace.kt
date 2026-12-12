package io.github.albatrossassistent.gluco

import kotlin.math.abs

/** Match saved estimates to sensor readings on the time axis of the graph. */
internal object ForecastTrace {
    private const val MIN = 60_000L
    const val KEEP = 48 * 3_600_000L
    val horizons = listOf(30, 60, 120)

    // The original log only saved the reading time and the first two estimates.
    data class Snapshot(val from: Long, val values: List<Int?>, val savedAt: Long?)
    data class Point(val target: Long, val predicted: Int, val actual: Pair<Long, Int>?, val savedAt: Long?)
    data class Series(val points: List<Point>) {
        private val errors = points.mapNotNull { p -> p.actual?.let { abs(p.predicted - it.second) } }
        val count = errors.size
        val meanError = if (count >= 5) errors.average() else null
    }

    // Both inputs are oldest first. Move forward through the readings once per horizon.
    fun compare(rows: List<Snapshot>, readings: List<Pair<Long, Int>>, now: Long): Map<Int, Series> =
        horizons.mapIndexed { index, minutes ->
            var nearest = 0
            val points = rows.mapNotNull { row ->
                val value = row.values.getOrNull(index) ?: return@mapNotNull null
                val target = row.from + minutes * MIN
                if (row.from <= now - KEEP || target > now) return@mapNotNull null
                while (nearest + 1 < readings.size && readings[nearest + 1].first <= now &&
                    abs(readings[nearest + 1].first - target) < abs(readings[nearest].first - target)) nearest++
                val actual = readings.getOrNull(nearest)?.takeIf {
                    it.first <= now && abs(it.first - target) <= 4 * MIN
                }
                Point(target, value, actual, row.savedAt)
            }
            minutes to Series(points)
        }.toMap()
}
