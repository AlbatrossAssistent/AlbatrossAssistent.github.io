package io.github.albatrossassistent.shortcuts

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZonedDateTime
import kotlin.math.abs

class NewsTest {
    @Test fun bothKindsOfFeed() {
        val r = Feed.read("""<?xml version="1.0"?><rss version="2.0"><channel><title>Example &amp; Co</title><link>https://example.com/</link><item><title><![CDATA[One <b>big</b> thing]]></title><link>https://example.com/1</link></item>
            <item><title>Two &#8211; &quot;small&quot;</title><link> https://example.com/2?a=1&amp;b=2 </link></item><item><title>Bad</title><link>intent://x#Intent;end</link></item></channel></rss>""", 10)
        assertEquals("Example & Co", r.name); assertEquals(listOf("One big thing" to "https://example.com/1", "Two – \"small\"" to "https://example.com/2?a=1&b=2", "Bad" to ""), r.items)
        val a = Feed.read("""<feed xmlns="http://www.w3.org/2005/Atom"><title type="text">News</title><entry><title type="html">A &amp;amp; B</title><link rel="self" href="https://example.com/no"/><link href="https://example.com/a" /></entry><entry><title>C</title></entry></feed>""", 1)
        assertEquals("News", a.name); assertEquals(listOf("A & B" to "https://example.com/a"), a.items)
        assertEquals(0, Feed.read("<rss><channel><title>x</title></channel></rss>", 5).items.size); assertThrows(Problem::class.java) { Feed.read("<html><title>no</title></html>", 5) }; Feed.read("<item><title>".repeat(20000) + "<rss", 50)
    }
    @Test fun letters() { assertEquals("ä", Feed.letters("text/xml; charset=ISO-8859-1", byteArrayOf(0xE4.toByte()))); assertEquals("ä", Feed.letters(null, "ä".toByteArray())); assertEquals("<?xml encoding='iso-8859-1'?>ä", Feed.letters("text/xml", "<?xml encoding='iso-8859-1'?>ä".toByteArray(Charsets.ISO_8859_1))) }
    @Test fun whenLaterIs() {
        val n = ZonedDateTime.parse("2027-01-01T14:00:00+01:00[Europe/Berlin]"); fun m(s: String) = (Later.moment(s, n) - n.toInstant().toEpochMilli()) / 60_000
        assertEquals(20, m("20")); assertEquals(0, m("0")); assertEquals(270, m("18:30")); assertEquals(19 * 60, m("09:00")); assertEquals(24 * 60, m("2027-01-02 14:00")); for (b in listOf("-5", "soon", "9999999")) assertThrows(Problem::class.java) { Later.moment(b, n) }
    }
    @Test fun timeInFrontOfThePhone() {
        fun e(at: Long, t: Int, a: String = "") = Used.Event(at, t, a)
        val d = Used.count(listOf(e(100, Used.ON), e(110, Used.OPEN), e(120, Used.FRONT, "a"), e(200, Used.FRONT, "b"), e(201, Used.AWAY, "a"), e(300, Used.OFF), e(500, Used.ON), e(510, Used.FRONT, "a")), 0, 600)
        assertEquals(300, d.screen); assertEquals(1, d.unlocks); assertEquals(mapOf("a" to 170L, "b" to 100L), d.apps)
        assertEquals(50, Used.count(listOf(e(50, Used.OFF)), 0, 600).screen); assertEquals(0, Used.count(emptyList(), 0, 600).screen)
    }
    @Test fun tonesGoRoundWithoutAGap() {
        for (k in Rings.kinds()) { val t = System.nanoTime(); val d = Rings.pcm(k); val ms = (System.nanoTime() - t) / 1_000_000; val top = d.maxOf { abs(it.toInt()) }; assertTrue("$k $top", top in 20000..32000); assertTrue("$k ${d.size}", d.size in Rings.RATE * 3..Rings.RATE * 13)
            // the step from the last to the first sample is no bigger than the steps within it
            val most = (1 until d.size).maxOf { abs(d[it] - d[it - 1]) }; assertTrue("$k seam", abs(d[0] - d[d.size - 1]) <= most); val loud = kotlin.math.sqrt(d.sumOf { it.toDouble() * it } / d.size); println("$k ${d.size / Rings.RATE.toDouble()} s, rms ${loud.toInt()}, $ms ms") }
    }
}
