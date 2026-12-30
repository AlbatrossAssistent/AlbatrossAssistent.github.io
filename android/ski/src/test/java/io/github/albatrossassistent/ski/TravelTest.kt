package io.github.albatrossassistent.ski

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.zip.GZIPInputStream
import kotlin.math.abs

/** The recorder counts what the app's page counts: the tracks of test/ski-tracks.js, and a day in several parts. */
class TravelTest {
    private val all by lazy { val f = listOf("../../test/ski-tracks/tracks.json.gz", "../test/ski-tracks/tracks.json.gz", "test/ski-tracks/tracks.json.gz").map { File(it) }.first { it.exists() }; JSONObject(GZIPInputStream(f.inputStream()).bufferedReader().readText()) }
    private val slopes by lazy { Slopes(listOf(all.getJSONObject("map"))) }
    private fun tracks() = all.getJSONArray("tracks").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
    private fun text(n: String) = tracks().first { it.getString("name") == n }.getString("text")
    private fun book() = Book().apply { travel.near = { a, b -> slopes.close(a, b) }; travel.slopes = true; travel.roads = true }
    /** as the recorder does it: line by line, a look at the stretches every 20 seconds */
    private fun live(text: String) = book().also { b -> text.trim().split("\n").forEachIndexed { i, l -> b.add(l); if (i % 20 == 19 && b.judge()) b.again(text.trim().split("\n").take(i + 1).joinToString("\n")) }; if (b.judge()) b.again(text) }
    private fun line(t: Double, la: Double, h: Double, v: Double) = String.format(java.util.Locale.US, "%.1f,%.6f,10.3,%.1f,%.2f,5,%.1f", t, la, h, v, h)

    @Test fun theSameStretchesAsThePage() {
        assertTrue(slopes.knowsRoads); assertEquals(5, slopes.roads.size)
        for (t in tracks()) {
            val b = book(); b.again(t.getString("text")); val want = t.getJSONArray("spans"); val n = t.getString("name"); assertEquals(n, want.length(), b.spans.size)
            b.spans.forEachIndexed { i, s -> val w = want.getJSONArray(i); assertEquals("$n from", w.getDouble(0), s.a, 1.5); assertEquals("$n to", w.getDouble(1), s.b, 1.5); assertEquals(n, w.getInt(2) == 1, s.sure) }
        }
    }
    @Test fun aDriveGivesNoTopSpeed() {
        val l = text("run to a road, off by car").trim().split("\n")
        for (cut in 0..4) { val d = live(l.drop(cut).joinToString("\n")).today; assertEquals(1, d.runs); assertTrue("$cut: ${d.top}", d.top < 14.2) }
    }
    @Test fun theSameCount() {
        for (t in tracks()) { val n = t.getString("name"); val d = live(t.getString("text")).today; val w = t.getJSONObject("day")
            if (t.getString("want") == "c") { assertEquals(n, 0, d.runs); assertEquals(n, 0.0, d.top, 0.0) } else if (t.getString("want") != "s") { assertEquals(n, w.getInt("runs"), d.runs); assertEquals(n, w.getInt("lifts"), d.lifts); assertEquals(n, w.getDouble("top"), d.top, 1.0); assertEquals(n, w.getDouble("far"), d.skied, w.getDouble("far") * if ("weak GPS" in n) .1 else .06) } }
    }
    @Test fun drivingIsNoticedOnTheWay() {
        val b = book(); val l = text("ski bus with stops").trim().split("\n"); l.take(240).forEach { b.add(it) }; b.judge(); assertTrue(b.driving() != null)
        val s = book(); text("long flat run").trim().split("\n").take(240).forEach { s.add(it) }; s.judge(); assertEquals(null, s.driving())
    }
    @Test fun theDayInParts() {
        val one = text("lift, run, bus, lift, run"); val end = one.trim().split("\n").last().substringBefore(',').toDouble(); val gap = 7200.0
        val two = one.trim().split("\n").joinToString("\n") { val t = it.substringBefore(',').toDouble(); String.format(java.util.Locale.US, "%.1f", t + end - 1766220000 + gap) + it.substring(it.indexOf(',')) }
        val a = book(); a.again(one); val b = book(); b.again(one + String.format(java.util.Locale.US, "#e,%.1f\n", end) + two); val c = live(one + String.format(java.util.Locale.US, "#e,%.1f\n", end) + two)
        for (d in listOf(b.today, c.today)) { assertEquals(2 * a.today.runs, d.runs); assertEquals(2 * a.today.lifts, d.lifts); assertEquals(2 * a.today.drop, d.drop, 5.0); assertEquals(2 * a.today.skied, d.skied, 30.0); assertEquals(a.today.avg, d.avg, .1); assertEquals(gap, d.away - 2 * a.today.away, 5.0) }
    }
    @Test fun corrected() {
        val one = text("lift, run, bus, lift, run"); val b = book(); b.again(one); val r = b.today.rides[0]
        b.again(one + String.format(java.util.Locale.US, "#k,%.1f,%.1f,c\n", r.from - 30, r.to + 5)); assertEquals(1, b.today.runs)
        val s = b.spans.size; b.again(one + String.format(java.util.Locale.US, "#k,%.1f,%.1f,c\n#k,%.1f,%.1f,s\n", r.from - 30, r.to + 5, r.from - 30, r.to + 5)); assertEquals(2, b.today.runs); assertTrue(b.spans.size < s)
    }
    @Test fun aBrokenBarometerThrowsNoDayAway() {
        val ride = text("lift, run, bus, lift, run").trim().split("\n").drop(60).take(120); val b = book(); ride.forEach { b.add(it.substringBeforeLast(',') + ",0.0") }; b.judge(); assertFalse(b.today.quiet)
        val c = book(); c.again(text("valley road beside a slope")); assertTrue("driven past: nothing to keep", c.today.quiet)
    }
    // ---------- starting by itself ----------
    private fun way(n: String, from: Int) = text(n).trim().split("\n").drop(from).take(18).map { l -> l.split(",").let { p -> doubleArrayOf(p[0].toDouble(), p[1].toDouble(), p[2].toDouble(), p[4].toDouble(), p[5].toDouble()) } }
    @Test fun drivingPastDoesNotStart() {
        for (n in listOf("valley road beside a slope", "valley road, slowly behind a tractor", "train", "ski bus with stops", "pass road down", "pass road up")) for (again in listOf(false, true)) { var was: Pair<String, Long>? = null
            for (k in 30..240 step 30) { val j = Auto.judge(way(n, k), slopes, again, was); assertFalse("$n at $k: ${j.kind}", j.go); was = if (j.kind.isEmpty()) null else j.kind to 60L } }
    }
    /** without roads on the map only what drives far from every slope is a vehicle for sure; the rest stays skiing */
    @Test fun withoutRoadsSkiingStaysSkiing() {
        fun bare(t: String) = book().also { b -> b.travel.roads = false; b.travel.near = { a, o -> slopes.close(a, o).also { it[2] = Double.POSITIVE_INFINITY } }; b.again(t) }
        assertTrue(bare(text("train")).today.quiet); for (t in tracks()) if ("c" !in t.getString("want")) assertEquals(t.getString("name"), 0, bare(t.getString("text")).spans.size)
    }
    @Test fun skiingNeverTurnsIntoAVehicleOnTheWay() {
        for (t in tracks()) { val want = t.getString("want"); val b = book(); var on = 0; var was = false
            t.getString("text").trim().split("\n").forEachIndexed { i, l -> b.add(l); if (i % 20 == 19) { b.judge(); val now = b.driving() != null; if (now && !was) on++; was = now } }
            assertTrue("${t.getString("name")}: $on", if ("c" !in want) on == 0 else if (want == "c") on == 1 else on <= 1) }
    }
    @Test fun skiingAndRidingStart() {
        val day = "lift, run, bus, lift, run"; for (again in listOf(false, true)) {
            assertTrue("lift", Auto.judge(way(day, 200), slopes, again, null).go || Auto.judge(way(day, 260), slopes, again, "lift" to 60L).go); assertTrue("run", Auto.judge(way("long flat run", 100), slopes, again, null).go || Auto.judge(way("long flat run", 160), slopes, again, "run" to 60L).go) }
        val still = way(day, 5); assertFalse(Auto.judge(still, slopes, false, null).go); assertTrue(Auto.judge(still, slopes, false, "stand" to 60L).go); assertFalse("standing at the lift doesn't go on with a day", Auto.judge(still, slopes, true, "stand" to 60L).go); assertFalse(Auto.judge(still, slopes, false, "stand" to 5000L).go)
    }
    @Test fun openingTheAppNeverPutsALookOff() {
        assertEquals("planned in 2 minutes, not in 10", 120L, Auto.sooner(600L, 120L, 0L)); assertEquals("the planned one is over", 1600L, Auto.sooner(1600L, 900L, 1000L)); assertEquals("a nearer one wins", 60L, Auto.sooner(60L, 120L, 0L))
    }
    @Test fun whatComesAfterADay() {
        assertEquals("", Auto.after("", "2026-12-29", false)); assertEquals("yesterday's end says nothing", "", Auto.after("2026-12-28,over", "2026-12-29", false)); assertEquals(Auto.LEFT, Auto.after("2026-12-29,left", "2026-12-29", true))
        assertEquals("recorded, but nobody knows how it finished", Auto.HAND, Auto.after("", "2026-12-29", true)); assertEquals(Auto.OVER, Auto.after("2026-12-29,over", "2026-12-29", true))
        assertTrue(Auto.gone(null)); assertTrue(Auto.gone(Slopes.Hit("lift", "", "", 1200.0))); assertFalse(Auto.gone(Slopes.Hit("lift", "", "", 700.0)))
    }
}
