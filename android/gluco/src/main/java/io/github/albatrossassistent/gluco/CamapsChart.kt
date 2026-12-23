package io.github.albatrossassistent.gluco

import java.util.Calendar
import kotlin.math.abs
import kotlin.math.roundToInt

/** A text line found in the screenshot by text recognition, in screen pixels. */
internal data class OcrBox(val text: String, val left: Int, val top: Int, val right: Int, val bottom: Int) {
    val cx get() = (left + right) / 2
    val cy get() = (top + bottom) / 2
    val width get() = right - left
}

/**
 * Reads CamAPS FX's landscape graph ("Bildschirm drehen"): the solid blue line is the insulin delivery rate that was given
 * (and, after now, will be given); the dotted blue line is the usual basal rate; boxes above the graph are boluses ("4,9 IE")
 * and carbohydrates ("25 g"). A bolus box with a carb box on the same tick is a meal, a bolus alone a correction, a short carb
 * box alone a hypo treatment, and a carb box drawn as a long bar a slowly absorbed meal that CamAPS covers over its length.
 * Everything is a reading of a picture: times to about a minute, rates to about 0.05 U/h.
 */
internal object CamapsChart {
    data class Segment(val start: Long, val end: Long, val rate: Double, val planned: Boolean = false)
    data class Event(val at: Long, val kind: String, val units: Double? = null, val grams: Double? = null,
                     val until: Long? = null, val ongoing: Boolean = false)
    data class Chart(val from: Long, val to: Long, val delivered: List<Segment>, val usual: List<Segment>, val events: List<Event>)

    private val time = Regex("""([01]?\d|2[0-3])[:.]([0-5]\d)""")
    private val number = Regex("""\d{1,2}(?:[.,]\d{1,2})?""")
    private val bolus = Regex("""(\d{1,2}[.,]\d{1,2}|\d{1,2})\s*(?:IE|U|UI|E)""", RegexOption.IGNORE_CASE)
    private val carbs = Regex("""(\d{1,3})\s*g""", RegexOption.IGNORE_CASE)

    /** Whether a recognized line is one whole label this reader uses (otherwise its words are tried one by one). */
    fun label(text: String) = listOf(time, number, bolus, carbs).any { it.matches(text.trim()) }

    private fun blue(p: Int): Boolean {
        val r = p shr 16 and 255; val g = p shr 8 and 255; val b = p and 255
        return b > 190 && r in 20..130 && g in 95..185 && b - r > 90
    }
    private fun white(p: Int) = (p shr 16 and 255) > 249 && (p shr 8 and 255) > 249 && (p and 255) > 249

    /** [px] is the screenshot as ARGB, row by row; [now] is when it was taken. Null when this is not the graph. */
    /** why the last picture could not be read (empty: it was read) */
    @Volatile var why = ""
    private fun fail(reason: String): Chart? { why = reason; return null }
    fun read(px: IntArray, w: Int, h: Int, boxes: List<OcrBox>, now: Long, zone: java.util.TimeZone = java.util.TimeZone.getDefault()): Chart? {
        readWith(px, w, h, boxes, now, zone)?.let { return it }
        if (w <= h) return null
        // text recognition missed or misread the insulin scale's lone digits: read them by their shape and try once more
        val first = why
        val digits = CamapsDigits.scale(px, w, h)
        if (digits.size < 2) { why = "$first; by shape: ${digits.size} numbers"; return null }
        return readWith(px, w, h, boxes.filterNot { scaleLabel(it, w) } + digits, now, zone)
            ?: fail("$first; by shape (${digits.joinToString(" ") { it.text }}): $why")
    }
    private fun scaleLabel(b: OcrBox, w: Int) = b.right < w * 0.2 && number.matches(b.text.trim())
    private fun readWith(px: IntArray, w: Int, h: Int, boxes: List<OcrBox>, now: Long, zone: java.util.TimeZone): Chart? {
        why = ""
        if (w <= h) return fail("the picture is upright, not landscape")
        // time axis: hh:mm labels under the graph
        val times = boxes.mapNotNull { b -> time.matchEntire(b.text.trim())?.let { b to (it.groupValues[1].toInt() * 60 + it.groupValues[2].toInt()) } }
            .filter { it.first.cy > h / 2 }.sortedBy { it.first.cx }
        if (times.size < 2) return fail("fewer than 2 times (hh:mm) found under the graph: " + times.size)
        var wrap = 0; var last = -1
        val ticks = times.map { (b, m) -> if (m < last) wrap += 1440; last = m; b.cx.toDouble() to (m + wrap).toDouble() }
        val (x0, m0) = ticks.first(); val (x1, m1) = ticks.last()
        val perPx = (m1 - m0) / (x1 - x0)
        if (perPx <= 0) return fail("the times under the graph don't run left to right")
        // which day: the last label is within a few hours of now
        val cal = Calendar.getInstance(zone).apply { timeInMillis = now; set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }
        var midnight = cal.timeInMillis
        while (midnight + (m1 * 60_000).toLong() > now + 4 * 3_600_000L) midnight -= 86_400_000L
        while (midnight + (m1 * 60_000).toLong() < now - 20 * 3_600_000L) midnight += 86_400_000L
        fun at(x: Double) = midnight + ((m0 + (x - x0) * perPx) * 60_000).roundToLong()

        // rate axis on the left, glucose axis on the right
        val rateBoxes = boxes.filter { scaleLabel(it, w) }
        if (rateBoxes.isEmpty()) return fail("no insulin scale (numbers) found at the left")
        val left = rateBoxes.maxOf { it.right } + 15
        val right = (boxes.filter { it.left > w * 0.8 && number.matches(it.text.trim()) }.minOfOrNull { it.left } ?: (w - 60)) - 15
        // the rate axis starts at 0 on the graph's bottom line (dark, across the graph, just above the times)
        fun dark(p: Int) = ((p shr 16 and 255) + (p shr 8 and 255) + (p and 255)) / 3 < 110
        fun darkRow(y: Int): Boolean { var n = 0; var x = left; while (x <= right) { if (dark(px[y * w + x])) n++; x += 2 }; return n * 2 >= (right - left) * 0.6 }
        val zeroY: Double? = run {
            var y = times.minOf { it.first.top } - 2
            while (y > h / 3 && !darkRow(y)) y--
            if (y <= h / 3) null else { var t = y; while (t > h / 3 && darkRow(t - 1)) t--; (t + y) / 2.0 }
        }
        val rateLabels = rateBoxes.map { it.cy.toDouble() to it.text.trim().replace(',', '.').toDouble() }
            .filter { zeroY == null || it.first < zeroY - 8 }.distinctBy { it.second }
        if (rateLabels.isEmpty()) return fail("the insulin scale's numbers are all at or below the bottom line")
        // Two labels: the line through them, if it meets 0 at the bottom line. One label (text recognition often misses a lone "6"),
        // or two that don't agree with the bottom line: the scale from 0 at the bottom, when the labels agree on it. Else not read.
        val perPxZero = zeroY?.let { z -> rateLabels.filter { it.second > 0 && z - it.first >= 40 }.map { it.second / (z - it.first) } }.orEmpty()
        val zeroScale = perPxZero.sorted().let { l -> if (l.isEmpty()) null else l[l.size / 2].takeIf { m -> l.all { abs(it - m) <= 0.12 * m } } }
        val (ya, ra) = rateLabels.minBy { it.first }; val (yb, rb) = rateLabels.maxBy { it.first }
        val twoOk = rateLabels.size >= 2 && yb - ya >= 20 && ra > rb &&
            (zeroY == null || abs(rb + (yb - zeroY) * (ra - rb) / (yb - ya)) <= 0.3)
        if (!twoOk && (zeroY == null || zeroScale == null)) return fail("the insulin scale didn't add up (" + rateLabels.size + " numbers, bottom line " + (if (zeroY == null) "not found" else "found") + ")")
        fun rate(y: Double) = if (twoOk) rb + (yb - y) * (ra - rb) / (yb - ya) else (zeroY!! - y) * zeroScale!!

        val bolusBoxes = boxes.filter { bolus.matchEntire(it.text.trim()) != null && it.cy < ya }
        val carbBoxes = boxes.filter { carbs.matchEntire(it.text.trim()) != null && it.cy < ya }
        val top = ((bolusBoxes + carbBoxes).maxOfOrNull { it.bottom } ?: 0) + 12
        val bottom = times.minOf { it.first.top } - 4
        fun inBox(x: Int, y: Int) = boxes.any { x in it.left..it.right && y in it.top..it.bottom }

        // horizontal run of blue through (x, y)
        fun run(x: Int, y: Int): Int {
            var a = x; var b = x
            while (a > left && blue(px[y * w + a - 1])) a--
            while (b < right && blue(px[y * w + b + 1])) b++
            return b - a + 1
        }
        // delivered: per column, the solid (long-run) blue line
        val levels = arrayOfNulls<Double>(w)
        for (x in left..right) {
            val ys = (top..bottom).filter { y -> blue(px[y * w + x]) && !inBox(x, y) && run(x, y) >= 12 }
            if (ys.isEmpty() || ys.last() - ys.first() > 14) continue      // nothing, or a vertical step
            levels[x] = rate((ys.first() + ys.last()) / 2.0)
        }
        val nowX = x0 + ((now - midnight) / 60_000.0 - m0) / perPx
        val delivered = mutableListOf<Segment>()
        var sx = -1; var sum = 0.0; var n = 0
        fun close(end: Int) {
            if (sx < 0 || end - sx < 3) { sx = -1; return }
            val r = (sum / n * 20).roundToInt() / 20.0
            val split = nowX.toInt()
            if (split in (sx + 1) until end) {
                delivered += Segment(at(sx.toDouble()), at(split.toDouble()), r)
                delivered += Segment(at(split.toDouble()), at(end.toDouble()), r, planned = true)
            } else delivered += Segment(at(sx.toDouble()), at(end.toDouble()), r, planned = sx >= nowX)
            sx = -1
        }
        for (x in left..right + 1) {
            val v = if (x <= right) levels[x] else null
            if (v != null && sx >= 0 && abs(v - sum / n) < 0.04) { sum += v; n++; continue }
            close(x)
            if (v != null) { sx = x; sum = v; n = 1 }
        }
        // merge pieces split by a step column into one when the rate is the same
        val merged = delivered.fold(mutableListOf<Segment>()) { acc, s ->
            val p = acc.lastOrNull()
            if (p != null && p.rate == s.rate && p.planned == s.planned && s.start - p.end < 3 * 60_000L) acc[acc.size - 1] = p.copy(end = s.end) else acc += s
            acc
        }

        // usual rate: rows made of short dashes
        val usual = mutableListOf<Segment>()
        val dashRows = (top..bottom).mapNotNull { y ->
            var x = left; var dashes = 0; var first = -1; var lastX = -1
            while (x <= right) {
                if (blue(px[y * w + x])) {
                    val s = x; while (x <= right && blue(px[y * w + x])) x++
                    if (x - s in 2..7) { dashes++; if (first < 0) first = s; lastX = x }
                } else x++
            }
            if (dashes >= 15) Triple(y, first, lastX) else null
        }
        var group = mutableListOf<Triple<Int, Int, Int>>()
        fun flush() {
            if (group.isNotEmpty()) {
                val y = group.map { it.first }.average()
                usual += Segment(at(group.minOf { it.second }.toDouble()), at(group.maxOf { it.third }.toDouble()), (rate(y) * 20).roundToInt() / 20.0)
            }
            group = mutableListOf()
        }
        for (row in dashRows) { if (group.isNotEmpty() && row.first - group.last().first > 1) flush(); group += row }
        flush()

        // boluses and carbohydrates
        fun extent(b: OcrBox): Pair<Int, Int> {
            fun walk(start: Int, step: Int): Int {
                var x = start; var lastInk = start; var whites = 0
                while (x in 1 until w - 1 && whites < 4) {
                    val other = boxes.firstOrNull { it !== b && x in it.left..it.right && b.cy in it.top..it.bottom }
                    if (other != null) { x = if (step > 0) other.right + 1 else other.left - 1; lastInk = x; whites = 0; continue }
                    if (white(px[b.cy * w + x])) whites++ else { whites = 0; lastInk = x }
                    x += step
                }
                return lastInk
            }
            return walk(b.left - 1, -1) to walk(b.right + 1, 1)
        }
        // a long bar starts at its own label; a short box drawn on top of someone else's bar is still short
        // ongoing = still absorbing at "now"; until = where the bar ends, null when it runs off the chart
        fun endOf(r: Int) = if (r >= right - 5) null else at(r.toDouble())
        fun bar(c: OcrBox): Int? { val (l, r) = extent(c); return if (r - l > 3 * c.width + 60 && c.cx - l < 2 * c.width + 50) r else null }
        val events = mutableListOf<Event>()
        val usedCarbs = mutableSetOf<OcrBox>()
        for (b in bolusBoxes) {
            val units = bolus.matchEntire(b.text.trim())!!.groupValues[1].replace(',', '.').toDouble()
            val c = carbBoxes.filter { abs(it.cx - b.cx) < 40 && it.top >= b.top }.minByOrNull { it.top }
            if (c != null) {
                usedCarbs += c
                val g = carbs.matchEntire(c.text.trim())!!.groupValues[1].toDouble()
                events += Event(at(b.cx.toDouble()), "meal", units = units, grams = g)
            } else events += Event(at(b.cx.toDouble()), "correction", units = units)
        }
        for (c in carbBoxes - usedCarbs) {
            val g = carbs.matchEntire(c.text.trim())!!.groupValues[1].toDouble()
            val r = bar(c)
            if (r != null) {
                events += Event(at(c.cx.toDouble()), "slowMeal", grams = g, until = endOf(r), ongoing = r > nowX)
            } else events += Event(at(c.cx.toDouble()), "hypoTreatment", grams = g)
        }
        // a meal's carb box can itself be a long bar
        for ((i, e) in events.withIndex()) if (e.kind == "meal") {
            val c = carbBoxes.firstOrNull { abs(at(it.cx.toDouble()) - e.at) < 120_000 } ?: continue
            val r = bar(c) ?: continue
            events[i] = e.copy(kind = "slowMeal", until = endOf(r), ongoing = r > nowX)
        }
        return Chart(at(left.toDouble()), at(right.toDouble()), merged, usual, events.sortedBy { it.at })
    }

    private fun Double.roundToLong() = kotlin.math.round(this).toLong()
}
