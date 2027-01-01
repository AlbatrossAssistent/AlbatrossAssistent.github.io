package io.github.albatrossassistent.gluco

import io.github.albatrossassistent.gluco.CareRules.MIN
import org.junit.Assert.*
import org.junit.Test

class CareRulesTest {
    private fun run(vararg v: Pair<Int, Boolean>): List<String> {
        var s = CareRules.Battery(); val out = mutableListOf<String>()
        for ((level, charging) in v) { val (n, e) = CareRules.battery(s, level, charging); s = n; e?.let { out.add("$it$level") } }
        return out
    }
    @Test fun lowChargingAndChargedOnceEach() = assertEquals(listOf("low20", "verylow10", "charging9", "charged80"),
        run(30 to false, 21 to false, 20 to false, 15 to false, 10 to false, 8 to false, 9 to true, 40 to true, 80 to true, 100 to true, 79 to true, 81 to true))
    @Test fun aroundTheLimitNothingRepeats() {
        assertEquals(listOf("low20"), run(20 to false, 21 to false, 20 to false, 22 to false, 19 to false, 21 to false, 20 to false))
        assertEquals(listOf("low20", "charging20"), run(20 to false, 20 to true, 20 to false, 21 to true, 20 to false, 20 to true))
        assertEquals("a loose cable: empty all the same is said", listOf("low20", "charging20", "verylow10", "charging10"), run(20 to false, 20 to true, 19 to false, 10 to false, 10 to true, 11 to false, 11 to true))
        assertEquals(listOf("low20", "charged80"), run(20 to false, 80 to true, 79 to true, 80 to true, 79 to false, 80 to true))
    }
    @Test fun lowAgainLaterIsSaidAgain() = assertEquals(listOf("low20", "charging21", "charged90", "low20"), run(20 to false, 21 to true, 90 to true, 50 to false, 20 to false))
    @Test fun everydayChargingSaysNothing() = assertEquals(emptyList<String>(), run(60 to false, 60 to true, 79 to true, 80 to true, 100 to true, 15 to true, -1 to false))

    private fun silent(vararg v: Triple<Int, Boolean, Boolean>): List<String> {     // minute, answered, route
        var s = CareRules.Silence(); val out = mutableListOf<String>()
        for ((m, ok, route) in v) { val (n, e) = CareRules.silence(s, 1000 * MIN + m * MIN, ok, route); s = n; e?.let { out.add("$it$m") } }
        return out
    }
    @Test fun aSilentSpareIsSaidOnceAndWhenItIsBack() = assertEquals(listOf("silent30", "back75"),
        silent(Triple(0, false, true), Triple(15, false, true), Triple(30, false, true), Triple(45, false, true), Triple(75, true, true), Triple(90, true, true)))
    @Test fun noInternetOrNoWayToItIsNotSilence() {
        assertEquals(emptyList<String>(), silent(Triple(0, false, false), Triple(30, false, false), Triple(300, false, false)))
        assertEquals("the time without a way doesn't count", emptyList<String>(), silent(Triple(0, false, true), Triple(15, false, true), Triple(30, false, false), Triple(45, false, true), Triple(60, false, true)))
        assertEquals("one gap in a day is nothing", emptyList<String>(), silent(Triple(0, false, true), Triple(500, true, true)))
    }
    @Test fun whyItIsProbablySilent() { assertEquals("empty", CareRules.guess(8, false)); assertEquals("wifi", CareRules.guess(8, true)); assertEquals("wifi", CareRules.guess(70, false)); assertEquals("unknown", CareRules.guess(-1, false)) }

    @Test fun aRepairThatWorks() {
        val (a, x) = CareRules.repair(CareRules.Repair(), true, MIN); assertEquals("try", x)
        val (b, y) = CareRules.repair(a, false, 2 * MIN); assertEquals("fixed", y)
        assertNull(CareRules.repair(b, false, 3 * MIN).second)
        assertEquals(CareRules.Repair(), CareRules.repair(b, false, 40 * MIN).first)
    }
    @Test fun aRepairThatFailsWaitsLongerAndStops() {
        var s = CareRules.Repair(); val at = mutableListOf<String>()
        for (m in 1..5000L) { val (n, e) = CareRules.repair(s, true, m * MIN); s = n; e?.let { at.add("$it$m") } }
        assertEquals(listOf("try1", "try3", "try13", "try43", "gaveup103"), at)
    }
    @Test fun fixedForAMomentAgainAndAgainAlsoStops() {
        var s = CareRules.Repair(); var tries = 0
        for (m in 1..5000L) { val (n, e) = CareRules.repair(s, m % 3 != 0L, m * MIN); s = n; if (e == "try") tries++ }
        assertEquals(4, tries)
    }
    @Test fun aClockSetBackDoesNotBlockIt() = assertTrue(CareRules.repair(CareRules.Repair(1, 9000 * MIN, 8000 * MIN), true, MIN).first.nextAt <= 61 * MIN)

    @Test fun aPersonIsAskedOnce() {
        val (a, x) = CareRules.needs(emptyMap(), listOf("reader"), MIN); assertEquals(listOf("reader"), x)
        val (b, y) = CareRules.needs(a, listOf("reader", "server"), 200 * MIN); assertEquals(listOf("server"), y)
        val (c, z) = CareRules.needs(b, emptyList(), 210 * MIN); assertEquals(emptyList<String>(), z)
        assertEquals("came and went", emptyList<String>(), CareRules.needs(c, listOf("reader"), 220 * MIN).second)
        assertEquals("much later", listOf("reader"), CareRules.needs(c, listOf("reader"), 900 * MIN).second)
    }
    @Test fun batteryProtection() {
        fun run(vararg levels: Int, on: Boolean = false, skip: Boolean = false): List<Boolean> { var s = on to skip; return levels.map { s = CareRules.guard(s.first, s.second, it); s.first } }
        org.junit.Assert.assertEquals(listOf(false, false, true, true, true, true, false, false), run(50, 11, 10, 3, 40, 79, 80, 60))
        org.junit.Assert.assertEquals("unknown changes nothing", listOf(true, true), run(9, -1))
        org.junit.Assert.assertEquals("ended by hand: not again before it was over 15 %", listOf(false, false, false, false, true), run(9, 5, 15, 16, 10, skip = true))
    }
}
