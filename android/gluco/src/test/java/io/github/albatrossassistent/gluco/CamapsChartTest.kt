package io.github.albatrossassistent.gluco

import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// A graph drawn like CamAPS FX 1.4 draws it on a 2400x1080 landscape screen (colours, line widths and dash pattern measured
// on a Pixel 6a), with the situations from real screenshots: a meal, a correction, a long meal with a meal on top of it,
// carbs alone, and basal steps that run past "now".
class CamapsChartTest {
    private val utc = TimeZone.getTimeZone("UTC")
    private val day = 1_796_947_200_000L                // 2026-12-11 00:00 UTC
    private fun hm(h: Int, m: Int, s: Int = 0) = day + ((h * 60 + m) * 60 + s) * 1000L
    private fun y(rate: Double) = (881 - 89 * rate).toInt()   // "4" at y 525, "2" at y 703

    private fun picture(): Pair<IntArray, List<OcrBox>> {
        val w = 2400; val h = 1080
        val px = IntArray(w * h) { 0xFFFFFFFF.toInt() }
        fun rect(l: Int, t: Int, r: Int, b: Int, c: Int) { for (y in t until b) for (x in l until r) px[y * w + x] = c }
        val blue = 0xFF4388EB.toInt(); val axis = 0xFF4C4C4C.toInt()
        rect(196, 345, 198, 884, axis); rect(196, 883, 2197, 885, axis)
        // usual rate, dotted: 4 px dashes, 5 px gaps, 4 px thick
        var x = 200; while (x < 2190) { rect(x, y(0.25) - 2, x + 4, y(0.25) + 2, blue); x += 9 }
        // delivered rate, solid steps 6 px thick
        val steps = listOf(200 to 0.5, 712 to 2.4, 1060 to 3.7, 1300 to 1.0, 1900 to 0.3, 2190 to 0.3)
        for (i in 0 until steps.size - 1) {
            val (x0, r0) = steps[i]; val (x1, _) = steps[i + 1]
            rect(x0, y(r0) - 3, x1 + 3, y(r0) + 3, blue)
            if (i + 1 < steps.size - 1) { val a = y(r0); val b = y(steps[i + 1].second); rect(x1 - 3, minOf(a, b) - 3, x1 + 3, maxOf(a, b) + 3, blue) }
        }
        // boxes: light grey fill with a grey border
        fun box(l: Int, t: Int, r: Int, b: Int) { rect(l, t, r, b, 0xFFCDCDCD.toInt()); rect(l + 2, t + 2, r - 2, b - 2, 0xFFF2F2F2.toInt()) }
        box(625, 288, 2198, 330)                 // long meal bar, 35 g, still going
        box(1096, 237, 1192, 280); box(1096, 288, 1192, 330)   // meal on top of it: 4,9 IE + 25 g
        box(1731, 237, 1827, 280)               // correction 1,5 IE
        box(360, 288, 450, 330)                 // carbs alone, 15 g
        val ocr = listOf(OcrBox("4", 160, 505, 180, 545), OcrBox("2", 160, 683, 180, 723),
            OcrBox("100", 2215, 735, 2270, 770), OcrBox("200", 2215, 605, 2270, 640),
            OcrBox("15:00", 1025, 900, 1101, 936), OcrBox("16:00", 1692, 900, 1768, 936),
            OcrBox("35 g", 652, 295, 700, 323), OcrBox("4,9 IE", 1115, 243, 1173, 273), OcrBox("25 g", 1120, 295, 1168, 323),
            OcrBox("1,5 IE", 1750, 243, 1808, 273), OcrBox("15 g", 381, 295, 429, 323))
        return px to ocr
    }

    private fun near(expected: Long, actual: Long?, what: String) =
        assertTrue("$what: expected ${expected / 1000}, got ${actual?.div(1000)}", actual != null && kotlin.math.abs(actual - expected) <= 120_000)

    @Test fun readsTheGraph() {
        val (px, ocr) = picture()
        val chart = CamapsChart.read(px, 2400, 1080, ocr, now = hm(16, 30), zone = utc)!!

        val rates = chart.delivered.map { it.rate to it.planned }
        assertEquals(listOf(0.5 to false, 2.4 to false, 3.7 to false, 1.0 to false, 0.3 to false, 0.3 to true), rates)
        near(hm(15, 0), chart.delivered[2].start, "3.7 U/h starts")     // x 1060 is 14:59.7
        near(hm(16, 30), chart.delivered[5].start, "planned from now")
        assertEquals(listOf(0.25), chart.usual.map { it.rate })

        val kinds = chart.events.map { it.kind }
        assertEquals(listOf("hypoTreatment", "slowMeal", "meal", "correction"), kinds)
        val (hypo, slow, meal, corr) = chart.events
        assertEquals(15.0, hypo.grams); assertEquals(35.0, slow.grams); assertTrue(slow.ongoing); near(hm(16, 42), slow.until, "slow meal end")
        assertEquals(4.9, meal.units); assertEquals(25.0, meal.grams); near(hm(15, 7, 17), meal.at, "meal")
        assertEquals(1.5, corr.units); assertNull(corr.grams); near(hm(16, 4, 24), corr.at, "correction")
    }

    // seen on a phone: with a high basal CamAPS labels its axis only "3" and "6", and text recognition missed the "6"
    @Test fun oneRateLabelIsEnoughWithTheBottomLine() {
        val (px, ocr) = picture()
        val chart = CamapsChart.read(px, 2400, 1080, ocr.filter { it.text != "4" }, now = hm(16, 30), zone = utc)!!
        val want = listOf(0.5, 2.4, 3.7, 1.0, 0.3, 0.3)
        assertEquals(want.size, chart.delivered.size)
        for ((r, s) in want.zip(chart.delivered)) assertTrue("rate $r read as ${s.rate}", kotlin.math.abs(r - s.rate) <= 0.06)
    }

    // a label read wrong ("7" for "4") no longer gives a wrong scale: the reading is refused
    @Test fun labelsThatDisagreeAreNotTrusted() {
        val (px, ocr) = picture()
        assertNull(CamapsChart.read(px, 2400, 1080, ocr.map { if (it.text == "4") it.copy(text = "7") else it }, now = hm(16, 30), zone = utc))
    }

    // the scale's digits as they look on the phone (darkness 0-9)
    private val shapes = mapOf(
        '6' to listOf("00000001589930000", "00000189998720000", "00004996200000000", "00049920000000000", "00299000000000000", "00892000000000000", "03950000000000000", "07910000000000000", "09800001210000000", "29502799999600000", "49359964359992000", "59995000000599000", "69940000000059600", "69900000000009900", "79500000000006920", "79200000000004940", "69200000000003950", "69200000000003950", "49400000000004940", "19700000000007920", "08910000000009900", "03980000000069400", "00698100000598000", "00069964359980000", "00002899999500000", "00000001210000000"),
        '4' to listOf("00000000006990000", "00000000019990000", "00000000089990000", "00000000595990000", "00000001970990000", "00000008910990000", "00000049400990000", "00000198000990000", "00000891000990000", "00004940000990000", "00019800000990000", "00089100000990000", "00495000000990000", "01980000000990000", "07920000000990000", "49500000000990000", "99000000001990000", "99999999999999997", "66666666668996664", "00000000000990000", "00000000000990000", "00000000000990000", "00000000000990000", "00000000000990000", "00000000000990000"),
        '2' to listOf("00000001000000000", "00016999996100000", "00499854589950000", "04992000002994000", "19900000000299000", "69300000000079300", "99000000000049500", "99000000000039600", "21000000000039500", "00000000000069200", "00000000000099000", "00000000000693000", "00000000002970000", "00000000009900000", "00000000089300000", "00000000794000000", "00000006960000000", "00000049700000000", "00000398000000000", "00002990000000000", "00019910000000000", "00099200000000000", "00893000000000000", "07940000000000000", "59977777777777760", "59999999999999990"),
    )
    /** draws a number of the scale with its tick, centred at the height of [rate] */
    private fun drawScale(px: IntArray, digit: Char, rate: Double) {
        val at = y(rate); val rows = shapes.getValue(digit)
        for ((j, row) in rows.withIndex()) for ((i, ch) in row.withIndex()) if (ch > '0') {
            val v = 255 - (ch - '0') * 22; px[(at - rows.size / 2 + j) * 2400 + 158 + i] = (0xFF shl 24) or (v shl 16) or (v shl 8) or v
        }
        for (x in 184 until 196) for (dy in -1..0) px[(at + dy) * 2400 + x] = 0xFF4C4C4C.toInt()
    }

    // seen on a phone (23 December): text recognition found none of the scale's numbers, every time, so the graph was never read
    @Test fun readsTheScaleByShapeWhenTextRecognitionMissesIt() {
        val (px, ocr) = picture()
        drawScale(px, '4', 4.0); drawScale(px, '2', 2.0); drawScale(px, '6', 6.0)
        assertEquals(listOf("6", "4", "2"), CamapsDigits.scale(px, 2400, 1080).map { it.text })
        for (left in listOf(ocr.filter { it.text !in setOf("4", "2") }, ocr.map { if (it.text == "4") it.copy(text = "7") else it })) {
            val chart = CamapsChart.read(px, 2400, 1080, left, now = hm(16, 30), zone = utc)!!
            for ((r, s) in listOf(0.5, 2.4, 3.7, 1.0, 0.3, 0.3).zip(chart.delivered)) assertTrue("rate $r read as ${s.rate}", kotlin.math.abs(r - s.rate) <= 0.06)
            assertEquals(4, chart.events.size)
        }
    }

    // numbers that don't fit the bottom line (a "6" where 4 belongs) are refused, also when read by shape
    @Test fun aScaleReadByShapeMustFitToo() {
        val (px, ocr) = picture()
        drawScale(px, '6', 4.0); drawScale(px, '2', 2.0)
        assertNull(CamapsChart.read(px, 2400, 1080, ocr.filter { it.text !in setOf("4", "2") }, now = hm(16, 30), zone = utc))
    }

    @Test fun portraitIsNotTheGraph() {
        assertNull(CamapsChart.read(IntArray(4), 1, 4, emptyList(), now = hm(12, 0), zone = utc))
    }
}
