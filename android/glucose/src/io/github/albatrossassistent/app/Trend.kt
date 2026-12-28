package io.github.albatrossassistent.app

/** The direction of the glucose, for showing. */
object Trend {
    /**
     * How fast it moves, in mg/dL per minute: a straight line laid through all readings of the last 15 minutes, so one jumpy
     * reading doesn't swing it (it used to compare just two readings about 5 minutes apart). Null: too few readings. Only for
     * showing; the alarms work it out themselves (Glucose.kt).
     */
    fun slope(l: List<Pair<Long, Int>>): Double? {
        val last = l.lastOrNull() ?: return null
        val near = l.filter { last.first - it.first in 0L..15 * 60_000L + 30_000L }
        if (near.size < 2 || last.first - near.first().first < 5 * 60_000L - 15_000L) return null
        val xs = near.map { (it.first - last.first) / 60_000.0 }; val mx = xs.average(); val my = near.map { it.second }.average()
        val d = xs.sumOf { (it - mx) * (it - mx) }
        return if (d <= 0) null else xs.indices.sumOf { (xs[it] - mx) * (near[it].second - my) } / d
    }
    // ↑ from 2.5 mg/dL per minute, ↗ from 1, → in between, and the same downwards
    fun arrow(l: List<Pair<Long, Int>>): String {
        val perMin = slope(l) ?: return ""
        return when { perMin >= 2.5 -> "↑"; perMin >= 1 -> "↗"; perMin <= -2.5 -> "↓"; perMin <= -1 -> "↘"; else -> "→" }
    }
}
