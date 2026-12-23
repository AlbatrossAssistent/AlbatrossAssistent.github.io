package io.github.albatrossassistent.gluco

import kotlin.math.abs

/**
 * Reads the numbers of CamAPS's insulin scale (left of the graph) by the shape of their digits. Text recognition often skips
 * these few thin, lone digits ("2", "4", "6"), always in the same way, and without them the whole graph can't be read.
 * Only a number with its tick on the axis counts, and at least two are needed: [CamapsChart] then checks that they
 * fit each other and the graph's bottom line, so a digit read wrong is refused, not used.
 */
internal object CamapsDigits {
    private const val GW = 10
    private const val GH = 14
    // Roboto Light, the font of the graph's labels: darkness 0-9 on a 10x14 grid over the digit, and its width / height
    private val SHAPES = mapOf(
        "0" to ("00479974000673113761382000028366000000669300000039920000002992000000299200000029920000002993000000386600000066382000028306731137600047997400" to 0.615),
        "1" to ("00001245793468876699654211029900000002990000000299000000029900000002990000000299000000029900000002990000000299000000029900000002990000000299" to 0.346),
        "2" to ("01589962001761115820660000066083000003702000000470000000073000000046100000038100000037200000027200000017200000017300000016411111114999999999" to 0.654),
        "3" to ("01579985202762112582760000006772000000390000000058000000148300056786200002335851000000017610000000397300000029671000006717721125720147998510" to 0.615),
        "4" to ("00000077000000058700000028470000017337000005603700002710370001730037000550003700371000370088777789872222224722000000370000000037000000003700" to 0.692),
        "5" to ("17999999961731111110282000000039000000003901111000496788761037300027820000000086000000004900000000397200000049760000018528521126710158998510" to 0.577),
        "6" to ("00014797100048631100038300000027300000004713565200767744684099300003839600000067930000003993000000397500000057382000018405831127610037998400" to 0.615),
        "7" to ("99999999991111111165000000027200000005500000001820000000560000000182000000056000000027200000005600000001820000000560000000182000000056000000" to 0.654),
        "8" to ("00379985200583112682382000006738000000393810000047056100037300487686200474224740471000017583000000399300000039760000006727621126820158998510" to 0.615),
        "9" to ("00489973001672113750481000028384000000679300000039940000003957000000791861002679016888634800011110650000000283000000175000012576000069852000" to 0.615),
    )
    private val GRIDS = SHAPES.mapValues { (_, s) -> DoubleArray(GW * GH) { (s.first[it] - '0') / 9.0 } }

    /** how dark a pixel is, 0..1; coloured ones (the blue lines and title) don't count */
    private fun ink(p: Int): Double {
        val r = p shr 16 and 255; val g = p shr 8 and 255; val b = p and 255
        return if (b - r > 40) 0.0 else ((235 - (r + g + b) / 3.0) / 165).coerceIn(0.0, 1.0)
    }

    /** the digit in the box l..r, t..b (r and b not included), or null when no digit clearly fits */
    private fun digit(px: IntArray, w: Int, l: Int, t: Int, r: Int, b: Int): Char? {
        val cw = r - l; val ch = b - t
        val g = DoubleArray(GW * GH) { i ->
            val x0 = (i % GW) * cw / GW.toDouble(); val x1 = (i % GW + 1) * cw / GW.toDouble()
            val y0 = (i / GW) * ch / GH.toDouble(); val y1 = (i / GW + 1) * ch / GH.toDouble()
            var sum = 0.0; var area = 0.0
            for (y in y0.toInt()..minOf(ch - 1, (y1 - 1e-9).toInt())) for (x in x0.toInt()..minOf(cw - 1, (x1 - 1e-9).toInt())) {
                val part = (minOf(x + 1.0, x1) - maxOf(x.toDouble(), x0)) * (minOf(y + 1.0, y1) - maxOf(y.toDouble(), y0))
                sum += part * ink(px[(t + y) * w + l + x]); area += part
            }
            sum / area
        }
        val fits = GRIDS.map { (d, s) -> g.indices.sumOf { abs(g[it] - s[it]) } / g.size + abs(cw / ch.toDouble() - SHAPES.getValue(d).second) / 2 to d[0] }.sortedBy { it.first }
        return fits[0].second.takeIf { fits[0].first <= 0.17 && fits[0].first <= 0.85 * fits[1].first }
    }

    /** The scale's numbers, each at the height of its tick. Empty when the axis or its numbers aren't found. */
    fun scale(px: IntArray, w: Int, h: Int): List<OcrBox> {
        fun dark(x: Int, y: Int) = ink(px[y * w + x]) > 0.7
        // the axis: the first column at the left that is dark over a third of the picture's height without a gap
        var axis = -1; var top = 0; var bottom = 0
        for (x in w / 25 until w / 5) {
            var from = -1
            for (y in h / 5 until h) {
                if (dark(x, y)) { if (from < 0) from = y; if (y - from > h / 3) { axis = x; top = from; bottom = y } } else from = -1
            }
            if (axis >= 0) break
        }
        if (axis < 0) return emptyList()
        val x0 = maxOf(0, axis - w / 24); val x1 = axis - 14        // the ticks reach 13 pixels out of the axis
        if (x1 - x0 < 20) return emptyList()
        val out = mutableListOf<OcrBox>()
        var y = maxOf(0, top - 20)
        val end = minOf(h - 1, bottom + 5)
        fun inkRow(y: Int) = (x0 until x1).any { ink(px[y * w + it]) > 0.25 }
        while (y <= end) {
            if (!inkRow(y)) { y++; continue }
            val t = y; while (y <= end && inkRow(y)) y++
            if (y - t in 18..40) number(px, w, x0, t, x1, y)?.let { (text, l, r) ->
                val tick = (t until y).filter { dark(axis - 6, it) && dark(axis - 9, it) }
                if (tick.isNotEmpty()) { val at = tick.average().toInt(); out += OcrBox(text, l, at - 12, r, at + 12) }
            }
        }
        return out
    }

    /** the digits (and a decimal comma) between the rows t and b: the text, its left and its right end */
    private fun number(px: IntArray, w: Int, x0: Int, t: Int, x1: Int, b: Int): Triple<String, Int, Int>? {
        val text = StringBuilder(); var left = -1; var right = 0; var x = x0
        fun inkCol(x: Int) = (t until b).any { ink(px[it * w + x]) > 0.25 }
        while (x < x1) {
            if (!inkCol(x)) { x++; continue }
            val l = x; while (x < x1 && inkCol(x)) x++
            val rows = (t until b).filter { y -> (l until x).any { ink(px[y * w + it]) > 0.25 } }
            val tall = rows.last() + 1 - rows.first()
            text.append(if (tall < (b - t) / 2) { if (rows.first() > (t + b) / 2) ',' else return null }
                else digit(px, w, l, rows.first(), x, rows.last() + 1) ?: return null)
            if (left < 0) left = l
            right = x
        }
        return if (left < 0) null else Triple(text.toString(), left, right)
    }
}
