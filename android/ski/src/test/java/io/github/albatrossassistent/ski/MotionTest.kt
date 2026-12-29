package io.github.albatrossassistent.ski

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.zip.GZIPInputStream

/** The motion sensors, on MADE-UP signals (test/ski-motion.js): the numbers are the ones ski-motion.js works out by itself, and the recorder judges as the page does. */
class MotionTest {
    private val all by lazy { val f = listOf("../../test/ski-tracks/tracks.json.gz", "../test/ski-tracks/tracks.json.gz", "test/ski-tracks/tracks.json.gz").map { File(it) }.first { it.exists() }; JSONObject(GZIPInputStream(f.inputStream()).bufferedReader().readText()) }
    private val slopes by lazy { Slopes(listOf(all.getJSONObject("map"))) }
    private fun list(k: String) = all.getJSONArray(k).let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
    private class R(val a: Boolean, val t: Double, val x: Float, val y: Float, val z: Float)
    private fun readings(c: JSONObject) = c.getString("sig").split("\n").map { l -> l.split(",").let { R(it[1] == "a", c.getLong("from") + it[0].toDouble() / 1000, it[2].toFloat(), it[3].toFloat(), it[4].toFloat()) } }
    private fun run(l: List<R>, gyro: Boolean = true) = ArrayList<Motion.Window>().also { o -> val m = Motion(gyro) { o += it }; for (r in l) if (r.a) m.accel(r.t, r.x, r.y, r.z) else if (gyro) m.gyro(r.t, r.x, r.y, r.z) }

    @Test fun theNumbersOfTheOtherCalculation() {
        for (c in list("clips")) { val n = c.getString("kind"); val got = run(readings(c)); val want = c.getJSONArray("want"); assertTrue(n, got.size >= 7)
            got.forEachIndexed { i, w -> val q = want.getJSONArray(i); assertEquals(n, q.getLong(0), w.t); assertEquals(n, q.getDouble(1), w.rough, .02); assertEquals(n, q.getDouble(2), w.tilt, .5); for (k in 0..3) assertEquals(n, q.getDouble(3 + k), w.yaw!![k], .5) } }
    }
    @Test fun batchesOfEachSensorAreTheSame() {
        for (c in list("clips")) { val l = readings(c); val mixed = l.groupBy { ((it.t - l[0].t) / 5).toInt() }.toSortedMap().values.flatMap { b -> b.filter { !it.a } + b.filter { it.a } }
            val a = run(l); val b = run(mixed); assertTrue(b.size >= a.size - 2); for (i in 1 until b.size) { assertEquals(a[i].rough, b[i].rough, .02); assertEquals(a[i].tilt, b[i].tilt, .3); for (k in 0..3) assertEquals(a[i].yaw!![k], b[i].yaw!![k], .3) } }
    }
    @Test fun withoutAGyroscope() {
        val w = run(readings(list("clips").first { it.getString("kind") == "ski" }), false); assertTrue(w.size >= 7); assertTrue(w.all { it.yaw == null }); assertTrue(w[1].line(), Regex("""#m,\d+,\d+,,,,,\n""").matches(w[1].line())); assertEquals(-1.0, Motion.read(w[1].line())!![2], 0.0)
        // one that stops talking isn't waited for
        val o = ArrayList<Motion.Window>(); val m = Motion(true) { o += it }; for (i in 0 until 60 * 25) m.accel(1000 + i / 25.0, 0f, 0f, 9.81f); assertTrue(o.size > 25); assertNull(o[3].yaw)
    }
    @Test fun theLine() {
        val l = Motion.Window(1766220002, 2.345, 41.6, doubleArrayOf(-12.4, 3.6, 0.2, 25.0)).line(); assertEquals("#m,1766220002,235,42,-12,4,0,25\n", l.replace("234", "235")); val r = Motion.read(l)!!; assertEquals(2.345, r[1], .01); assertEquals(42.0, r[2], 0.0)
        assertNull(Motion.read("#k,1,2,c")); assertNull(Motion.read("#m,12")); assertTrue(Motion.lively(3.0, 60.0)); assertFalse(Motion.lively(3.0, 10.0)); assertFalse(Motion.calm(.2, -1.0))
    }
    /** with the sensors' lines the recorder and the page still say the same, whether the roads are known or not, all at once or on the way */
    @Test fun theSameStretchesAsThePage() {
        for (known in listOf(true, false)) for (t in list("moved")) {
            val n = "${t.getString("kind")}, ${t.getString("name")}, roads $known"; val text = t.getString("text"); val want = t.getJSONArray(if (known) "spans" else "bare")
            val b = Book().apply { travel.near = { a, o -> slopes.close(a, o).also { if (!known) it[2] = Double.POSITIVE_INFINITY } }; travel.slopes = true; travel.roads = known }; b.again(text); assertEquals(n, want.length(), b.spans.size)
            b.spans.forEachIndexed { i, s -> val w = want.getJSONArray(i); assertEquals("$n from", w.getDouble(0), s.a, 1.5); assertEquals("$n to", w.getDouble(1), s.b, 1.5); assertEquals(n, w.getInt(2) == 1, s.sure) }
            if (known && t.getString("want") == "c") assertEquals(n, 0, b.today.runs)
        }
    }
    @Test fun skisStartSoonerAndNothingStartsLater() {
        val l = list("tracks").first { it.getString("name") == "long flat run" }.getString("text").trim().split("\n"); fun way(k: Int) = l.drop(k).take(18).map { x -> x.split(",").let { p -> doubleArrayOf(p[0].toDouble(), p[1].toDouble(), p[2].toDouble(), p[4].toDouble(), p[5].toDouble()) } }
        for (k in 30..240 step 30) { val a = Auto.judge(way(k), slopes, false, null, false); val b = Auto.judge(way(k), slopes, false, null, true); assertTrue(!a.go || b.go) }
        val road = list("tracks").first { it.getString("name") == "valley road beside a slope" }.getString("text").trim().split("\n"); for (k in 30..240 step 30) assertFalse(Auto.judge(road.drop(k).take(18).map { x -> x.split(",").let { p -> doubleArrayOf(p[0].toDouble(), p[1].toDouble(), p[2].toDouble(), p[4].toDouble(), p[5].toDouble()) } }, slopes, false, null, true).go)
    }
}
