package io.github.albatrossassistent.gluco

/** Average, lowest, highest and the shares below 70, in range and above 180, in percent, for a stretch of readings (mg/dL). */
internal object GlucoStats {
    fun of(readings: List<Pair<Long, Int>>, from: Long, to: Long): Map<String, Any> {
        val l = readings.filter { it.first in from until to }.map { it.second }; if (l.isEmpty()) return mapOf("n" to 0)
        fun share(f: (Int) -> Boolean) = l.count(f) * 100.0 / l.size
        return mapOf("n" to l.size, "average" to l.average(), "lowest" to l.min(), "highest" to l.max(), "in_range" to share { it in 70..180 }, "low" to share { it < 70 }, "high" to share { it > 180 })
    }
}
