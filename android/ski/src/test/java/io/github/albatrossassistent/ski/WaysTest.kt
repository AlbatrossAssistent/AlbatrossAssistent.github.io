package io.github.albatrossassistent.ski

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.zip.GZIPInputStream

/** The recorder shows the slopes the app's page shows: the tracks of test/ski-ways.js. */
class WaysTest {
    private val all by lazy { val f = listOf("../../test/ski-tracks/ways.json.gz", "../test/ski-tracks/ways.json.gz", "test/ski-tracks/ways.json.gz").map { File(it) }.first { it.exists() }; JSONObject(GZIPInputStream(f.inputStream()).bufferedReader().readText()) }
    private val slopes by lazy { Slopes(listOf(all.getJSONObject("map"))) }
    private fun tracks() = all.getJSONArray("ways").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
    private fun book() = Book().apply { travel.near = { a, b -> slopes.close(a, b) }; travel.slopes = true; ways.look = { a, b -> slopes.around(a, b) } }
    private fun same(n: String, t: JSONObject, w: List<Ways.Way>) {
        val want = t.getJSONArray("slopes"); assertEquals(n + w.joinToString { " " + it.no + it.name }, want.length(), w.size)
        w.forEachIndexed { i, q -> val o = want.getJSONArray(i); assertEquals(n, o.getString(0), q.no); assertEquals(n, o.getString(1), q.name); assertEquals(n, o.getString(2), q.diff); assertEquals(n, o.getInt(3) == 1, q.off); assertEquals("$n from", o.getDouble(4), q.from, 6.0); assertEquals("$n to", o.getDouble(5), q.to, 6.0) }
    }
    @Test fun theSameSlopesAsThePage() {
        for (t in tracks()) { val n = t.getString("name"); val b = book(); b.again(t.getString("text")); b.ways.run(); same(n, t, b.ways.list())
            // line by line, as the recorder does it, and the map a while later
            val c = book(); var there = false; t.getString("text").trim().split("\n").forEachIndexed { i, l -> c.add(l); if (i == 50) there = true; c.ways.run { _, _ -> there } }; same("$n, live", t, c.ways.list()) }
    }
    /** a break of 10 minutes makes a new run, on the page and here */
    @Test fun theSameRuns() { for (t in tracks()) { val b = book(); b.again(t.getString("text")); assertEquals(t.getString("name"), t.getInt("runs"), b.today.runs) } }
    @Test fun onTheLiftThereIsNoSlope() {
        val l = tracks().first { it.getString("name").startsWith("the same slope twice") }.getString("text").trim().split("\n"); val b = book(); val seen = ArrayList<String>()
        for (x in l) { b.add(x); b.ways.run(); val n = b.ways.now()?.let { if (it.off) "off" else it.no } ?: ""; if (seen.lastOrNull() != n) seen += n }
        assertEquals("", seen[seen.size - 2]); assertEquals("1", seen.last()); val none = book().ways; none.run(); assertNull(none.now()); assertTrue(none.list().isEmpty())
    }
    @Test fun numbersAndNames() {
        fun s(a: String, b: String, c: String = "") = Ways.slope(a, b, c)
        assertTrue(Ways.same(s("Adler", "1"), s("", "1"))); assertTrue(Ways.same(s("Adler, Gams", ""), s("Gams", "4"))); assertFalse(Ways.same(s("Talabfahrt", "5"), s("Talabfahrt", "7"))); assertFalse(Ways.same(s("", "", "easy"), s("", "", "novice")))
        assertEquals("30", s("30", "30").no); assertEquals("", s("30", "30").name); assertEquals("Slope not known", Ways.title(Ways.Way("", "", "", true, 0.0, 0.0, 0.0, 0.0), false)); assertEquals("Slope 30", Ways.title(Ways.Way("30", "", "", false, 0.0, 0.0, 0.0, 0.0)))
    }
}
