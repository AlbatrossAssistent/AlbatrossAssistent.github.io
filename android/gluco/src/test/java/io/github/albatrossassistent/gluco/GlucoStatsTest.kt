package io.github.albatrossassistent.gluco

import org.junit.Assert.assertEquals
import org.junit.Test

class GlucoStatsTest {
    @Test fun countsOnlyTheStretchAskedFor() {
        val l = listOf(1L to 300, 10L to 60, 20L to 70, 30L to 180, 40L to 190, 50L to 40)
        val s = GlucoStats.of(l, 10, 50)
        assertEquals(mapOf<String, Any>("n" to 4, "average" to 125.0, "lowest" to 60, "highest" to 190, "in_range" to 50.0, "low" to 25.0, "high" to 25.0), s)
        assertEquals(mapOf<String, Any>("n" to 0), GlucoStats.of(l, 100, 200))
    }
}
