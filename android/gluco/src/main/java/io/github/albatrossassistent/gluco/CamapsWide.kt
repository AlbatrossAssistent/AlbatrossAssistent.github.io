package io.github.albatrossassistent.gluco

import android.content.Context
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject

/**
 * Turns a screenshot of CamAPS's landscape graph into numbers: Google's on-device text recognition finds the labels, then
 * [CamapsChart] reads the lines and markers. The picture never leaves the phone and is dropped right after reading.
 * Events of the last 48 hours are kept, so a meal stays known after it scrolls off the graph.
 */
internal object CamapsWide {
    private const val PREFS = "camaps_chart"
    private const val KEEP = 48 * 3_600_000L
    private val main = Handler(Looper.getMainLooper())

    // a marker's frame is sometimes read as a bracket or bar: "(2,10 IE"
    private fun clean(t: String) = t.trim().trim { it in "()[]{}|!" }.trim()

    fun read(c: Context, bitmap: Bitmap, takenAt: Long, done: (String) -> Unit) {
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        recognizer.process(InputImage.fromBitmap(bitmap, 0))
            .addOnSuccessListener { text ->
                val boxes = mutableListOf<OcrBox>()
                for (line in text.textBlocks.flatMap { it.lines }) {
                    val r = line.boundingBox ?: continue
                    boxes += OcrBox(clean(line.text), r.left, r.top, r.right, r.bottom)
                    if (!CamapsChart.label(clean(line.text))) for (word in line.elements) {
                        val e = word.boundingBox ?: continue
                        boxes += OcrBox(clean(word.text), e.left, e.top, e.right, e.bottom)
                    }
                }
                val w = bitmap.width; val h = bitmap.height
                // kept only in case it can't be read: then saved (this one picture, in Gluco's own folder) for finding out why
                val png = runCatching { java.io.ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray() }.getOrNull()
                val px = IntArray(w * h).also { bitmap.getPixels(it, 0, w, 0, 0, w, h) }
                bitmap.recycle()
                recognizer.close()
                Thread {
                    val status = try {
                        val chart = CamapsChart.read(px, w, h, boxes, takenAt)
                        if (chart == null) { keepFailed(c, png, boxes, CamapsChart.why); "Couldn't read the graph: ${CamapsChart.why} (${w}×$h, ${boxes.size} labels)." }
                        else if (!CamapsBasal.plausible(chart.delivered, chart.usual)) "Read the graph, but its insulin scale came out wrong (${chart.delivered.maxOfOrNull { it.rate }} U/h): not used."
                        else { save(c, chart, takenAt); dropFailed(c); CamapsEntries.confirmMarkers(c, chart.events); "Read the graph: ${chart.delivered.size} rate steps, ${chart.events.size} markers." }
                    } catch (e: RuntimeException) { "Could not read the graph: ${e.javaClass.simpleName}" }
                    main.post { done(status) }
                }.start()
            }
            .addOnFailureListener { e -> bitmap.recycle(); recognizer.close(); done("Text recognition failed: ${e.message}") }
    }

    // the last picture that could not be read, with what text recognition found in it: Android/data/<Gluco>/files/diag/
    private fun diag(c: Context) = c.getExternalFilesDir("diag")
    private fun keepFailed(c: Context, png: ByteArray?, boxes: List<OcrBox>, why: String) = runCatching {
        val d = diag(c) ?: return@runCatching
        png?.let { java.io.File(d, "graph-unread.png").writeBytes(it) }
        java.io.File(d, "graph-unread.txt").writeText("why: $why\n" + boxes.joinToString("\n") { "${it.text}\t${it.left},${it.top},${it.right},${it.bottom}" })
    }
    private fun dropFailed(c: Context) = runCatching { diag(c)?.listFiles()?.forEach { it.delete() } }

    private fun seg(s: CamapsChart.Segment) = JSONObject().put("start", s.start).put("end", s.end).put("rate", s.rate).put("planned", s.planned)
    private fun ev(e: CamapsChart.Event) = JSONObject().put("at", e.at).put("kind", e.kind).put("units", e.units ?: JSONObject.NULL)
        .put("grams", e.grams ?: JSONObject.NULL).put("until", e.until ?: JSONObject.NULL).put("ongoing", e.ongoing)

    private fun save(c: Context, chart: CamapsChart.Chart, takenAt: Long) {
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val json = JSONObject().put("readAt", takenAt).put("from", chart.from).put("to", chart.to)
            .put("delivered", JSONArray(chart.delivered.map(::seg))).put("usual", JSONArray(chart.usual.map(::seg)))
            .put("events", JSONArray(chart.events.map(::ev)))
        // merge markers: the same kind within 3 minutes is the same marker, the newest reading of it wins
        val old = runCatching { JSONArray(p.getString("events", "[]")) }.getOrDefault(JSONArray())
        val kept = (0 until old.length()).map { old.getJSONObject(it) }.filter { o ->
            takenAt - o.getLong("at") < KEEP && chart.events.none { it.kind == o.getString("kind") && kotlin.math.abs(it.at - o.getLong("at")) < 180_000 } &&
                // gone from a part of the graph that is still shown: it was misread before
                o.getLong("at") !in chart.from..chart.to
        }
        // text recognition sometimes drops a decimal ("1,3 IE" read as "1 IE"): a new reading that is just the whole part of an
        // earlier, more exact reading of the same marker keeps the exact one
        val fresh = chart.events.map { e ->
            val o = (0 until old.length()).map { old.getJSONObject(it) }.firstOrNull { it.getString("kind") == e.kind && kotlin.math.abs(it.getLong("at") - e.at) < 180_000 && !it.isNull("units") }
            val ou = o?.getDouble("units")
            if (e.units != null && ou != null && ou % 1.0 != 0.0 && e.units == kotlin.math.floor(ou)) e.copy(units = ou) else e
        }
        val events = (kept + fresh.map(::ev)).sortedBy { it.getLong("at") }
        // where CamAPS added or took away insulin, with the glucose beside it (see CamapsBasal)
        val changes = CamapsBasal.analyze(chart.delivered, chart.usual, io.github.albatrossassistent.app.Glucose.readings(c), takenAt)
        val basal = JSONArray(CamapsBasal.merge(changes(c), changes, chart.from, chart.to, takenAt, KEEP).map(CamapsBasal::toJson))
        // the rates themselves (given and usual), 48 hours of them: the basal line under Gluco's graphs, and the forecast
        val prior = rates(c)
        val delivered = CamapsBasal.mergeRates(prior.first, chart.delivered, chart.from, takenAt, KEEP)
        val usual = CamapsBasal.mergeRates(prior.second, chart.usual, chart.from, takenAt, KEEP)
        val rates = JSONObject().put("delivered", JSONArray(delivered.map(::seg))).put("usual", JSONArray(usual.map(::seg)))
        p.edit().putString("chart", json.toString()).putString("events", JSONArray(events).toString()).putString("basal", basal.toString())
            .putString("rates", rates.toString()).putLong("readOk", takenAt).apply()
    }

    private fun segs(a: JSONArray?) = if (a == null) emptyList() else (0 until a.length()).mapNotNull { i -> runCatching { a.getJSONObject(i).let {
        CamapsChart.Segment(it.getLong("start"), it.getLong("end"), it.getDouble("rate"), it.optBoolean("planned")) } }.getOrNull() }
    /** the kept rates: (given, usual). Before 1.2.39 only the newest graph was kept: then that one. */
    fun rates(c: Context): Pair<List<CamapsChart.Segment>, List<CamapsChart.Segment>> {
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        // a store holding anything from a misread graph (possible before 1.2.39) is dropped whole: its other pieces can't be trusted either
        for (k in listOf("rates", "chart")) {
            val raw = p.getString(k, null) ?: continue
            val j = runCatching { JSONObject(raw) }.getOrNull() ?: continue
            val d = segs(j.optJSONArray("delivered")); val u = segs(j.optJSONArray("usual"))
            if (CamapsBasal.plausible(d, u)) return d to u
        }
        return emptyList<CamapsChart.Segment>() to emptyList()
    }
    /** when the graph was last read well (0: never) */
    fun readAt(c: Context): Long = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).let { it.getLong("readOk", 0).takeIf { v -> v > 0 } ?: runCatching { JSONObject(it.getString("chart", null) ?: "{}").optLong("readAt", 0) }.getOrDefault(0) }

    /** the stored changes of the insulin rate, newest last */
    fun changes(c: Context): List<CamapsBasal.Change> {
        val a = runCatching { JSONArray(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("basal", "[]")) }.getOrDefault(JSONArray())
        return (0 until a.length()).mapNotNull { runCatching { CamapsBasal.fromJson(a.getJSONObject(it)) }.getOrNull() }
            .filter { CamapsBasal.plausibleRate(it.rate) && CamapsBasal.plausibleRate(it.usual) }   // left from a misread graph (before 1.2.39)
    }

    fun state(c: Context): JSONObject {
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val chart = runCatching { JSONObject(p.getString("chart", null) ?: return@runCatching null) }.getOrNull()
        val events = runCatching { JSONArray(p.getString("events", "[]")) }.getOrDefault(JSONArray())
        val now = System.currentTimeMillis(); val list = changes(c)
        val day = CamapsBasal.totals(list, now - 24 * 3_600_000L, now); val three = CamapsBasal.totals(list, now - 3 * 3_600_000L, now)
        val basal = JSONObject().put("changes", JSONArray(list.map(CamapsBasal::toJson)))
            .put("added3h", Math.round(three.first * 100) / 100.0).put("removed3h", Math.round(three.second * 100) / 100.0)
            .put("added24h", Math.round(day.first * 100) / 100.0).put("removed24h", Math.round(day.second * 100) / 100.0)
        val (delivered, usual) = rates(c)
        val rates = JSONObject().put("delivered", JSONArray(delivered.map(::seg))).put("usual", JSONArray(usual.map(::seg))).put("readAt", readAt(c)).put("fromSpare", fromSpare(c))
        return JSONObject().put("chart", chart ?: JSONObject.NULL).put("events", events).put("basal", basal).put("rates", rates)
            .put("status", p.getString("status", "")).put("statusAt", p.getLong("statusAt", 0))
    }

    private val SHARED = listOf("chart", "events", "basal", "rates")
    /** for the patient's phone (CamapsPeer "chart"): what this phone has read of CamAPS's graph */
    fun export(c: Context): JSONObject {
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val j = JSONObject().put("readOk", readAt(c))
        for (k in SHARED) p.getString(k, null)?.let { j.put(k, it) }
        return j.put("values", SpareValues.export(c))
    }
    /** the spare phone's readings: taken when newer than this phone's own, so the basal and markers show here too */
    fun import(c: Context, j: JSONObject): Boolean {
        val at = j.optLong("readOk", 0)
        if (at <= 0 || at <= readAt(c) || at > System.currentTimeMillis() + 300_000L) return false
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        for (k in SHARED) if (j.has(k)) p.putString(k, j.getString(k))
        p.putLong("readOk", at).putLong("fromSpare", at).apply()
        return true
    }
    /** when the kept readings came from the spare phone: the time it read them (0: read here) */
    fun fromSpare(c: Context): Long = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong("fromSpare", 0).takeIf { it == readAt(c) } ?: 0

    fun status(c: Context, text: String) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        .putString("status", text).putLong("statusAt", System.currentTimeMillis()).apply()
}
