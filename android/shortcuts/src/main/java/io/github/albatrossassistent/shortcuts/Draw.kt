package io.github.albatrossassistent.shortcuts

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject

/** A screen of the user as a home screen widget, and the pictures widgets need. A widget can't slide or type: sliders show their value, text fields theirs. */
object Draw {
    fun curve(l: List<Double>, w: Int, h: Int, low: Double, high: Double, ink: Int, next: List<Double> = emptyList(), tint: Boolean = false): Bitmap {
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); val c = Canvas(b); val p = Paint(Paint.ANTI_ALIAS_FLAG); if (l.size < 2) return b
        val range = high > low; var lo = (l + next).min(); var hi = (l + next).max(); if (range) { lo = minOf(lo, low); hi = maxOf(hi, high) }; if (hi - lo < 1e-9) { hi += 1; lo -= 1 }; val m = h * .08f
        fun y(v: Double) = (h - m - (v - lo) / (hi - lo) * (h - 2 * m)).toFloat()
        fun x(i: Int) = m + i * (w - 2 * m) / (l.size + next.size - 1)
        if (range) { p.color = 0x2B40C057; c.drawRoundRect(RectF(0f, y(high), w.toFloat(), y(low)), 12f, 12f, p) }
        // below the range red, above it orange
        val a = (y(high) / h).coerceIn(0f, 1f); val z = (y(low) / h).coerceIn(a, 1f)
        if (tint && range) p.shader = android.graphics.LinearGradient(0f, 0f, 0f, h.toFloat(), intArrayOf(0xFFD98200.toInt(), 0xFFD98200.toInt(), ink, ink, 0xFFE5484D.toInt(), 0xFFE5484D.toInt()), floatArrayOf(0f, a, a, z, z, 1f), android.graphics.Shader.TileMode.CLAMP)
        p.style = Paint.Style.STROKE; p.strokeWidth = h / 28f; p.strokeCap = Paint.Cap.ROUND; p.strokeJoin = Paint.Join.ROUND; p.color = ink; c.drawPath(Path().apply { moveTo(x(0), y(l[0])); for (i in 1 until l.size) lineTo(x(i), y(l[i])) }, p)
        p.style = Paint.Style.FILL; c.drawCircle(x(l.size - 1), y(l.last()), h / 18f, p); p.alpha = 150; for ((i, v) in next.withIndex()) if (i % 2 == 1) c.drawCircle(x(l.size + i), y(v), h / 40f, p); return b
    }
    private fun ring(f: Float, text: String, col: Int, ink: Int): Bitmap { val n = 260; val b = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888); val c = Canvas(b); val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 24f; strokeCap = Paint.Cap.ROUND; color = 0x33888888 }; val r = RectF(20f, 20f, n - 20f, n - 20f)
        c.drawArc(r, 0f, 360f, false, p); if (f > 0) { p.color = col; c.drawArc(r, -90f, 360 * f, false, p) }; p.style = Paint.Style.FILL; p.color = ink; p.textAlign = Paint.Align.CENTER; p.textSize = 64f; c.drawText(text.take(6), n / 2f, n / 2f + 22f, p); return b }
    private fun bar(f: Float, col: Int): Bitmap { val b = Bitmap.createBitmap(600, 26, Bitmap.Config.ARGB_8888); val c = Canvas(b); val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x33888888 }; c.drawRoundRect(RectF(0f, 0f, 600f, 26f), 13f, 13f, p); if (f > 0) { p.color = col; c.drawRoundRect(RectF(0f, 0f, 600 * f, 26f), 13f, 13f, p) }; return b }

    private val CELLS = mapOf(1 to R.layout.w_c1, 2 to R.layout.w_c2, 3 to R.layout.w_c3, 4 to R.layout.w_c4)
    fun screen(c: Context, id: String, widget: Int): RemoteViews {
        val root = RemoteViews(c.packageName, R.layout.w_screen); root.removeAllViews(R.id.root); val s = Store.screen(id); val ink = c.getColor(R.color.w_text); val open = PendingIntent.getActivity(c, 3, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        if (s == null) { root.addView(R.id.root, RemoteViews(c.packageName, R.layout.w_text).apply { setTextViewText(R.id.text, Lang.t("Choose again")); setOnClickPendingIntent(R.id.text, open) }); return root }
        val free = s.optBoolean("free"); fun wide(o: JSONObject) = if (free) (o.optDouble("pw", 50.0) / 25).let { Math.ceil(it - .2).toInt() }.coerceIn(1, 4) else o.optInt("w", 4).coerceIn(1, 4)
        val items = Run.list(s.optJSONArray("items")).filter { it.optInt("p") == 0 && it.optString("k") != "space" }.let { l -> if (free) l.sortedWith(compareBy({ (it.optDouble("y") / 8).toInt() }, { it.optDouble("x") })) else l }.take(24)
        var row: RemoteViews? = null; var left = 0
        for ((n, it) in items.withIndex()) {
            val w = wide(it); if (row == null || w > left) { row?.let { r -> fill(c, r, left); root.addView(R.id.root, r) }; row = RemoteViews(c.packageName, R.layout.w_row); left = 4 }
            row!!.addView(R.id.row, RemoteViews(c.packageName, CELLS[w]!!).apply { addView(R.id.cell, item(c, it, ink, widget * 40 + n)) }); left -= w
        }
        row?.let { fill(c, it, left); root.addView(R.id.root, it) }; root.setOnClickPendingIntent(R.id.root, open); return root
    }
    private fun fill(c: Context, r: RemoteViews, left: Int) { if (left > 0) r.addView(R.id.row, RemoteViews(c.packageName, CELLS[left]!!)) }
    private fun item(c: Context, o: JSONObject, ink: Int, n: Int): RemoteViews {
        fun t(k: String) = Pop.fillOne(o.optString(k), true)
        fun num(s: String) = Text.num(s)?.toFloat() ?: 0f
        val col = runCatching { Color.parseColor(o.optString("color")) }.getOrNull(); val text = t("text"); val part = { v: String -> num(v) / (num(t("max").ifEmpty { "100" }).takeIf { it > 0 } ?: 100f) }
        fun text(s: String, size: Float, color: Int = ink) = RemoteViews(c.packageName, when (o.optString("align")) { "center" -> R.layout.w_text_c; "right" -> R.layout.w_text_r; else -> R.layout.w_text }).apply { setTextViewText(R.id.text, s); setTextViewTextSize(R.id.text, android.util.TypedValue.COMPLEX_UNIT_SP, size); setTextColor(R.id.text, color) }
        fun pic(b: Bitmap, head: String, value: String = "") = RemoteViews(c.packageName, R.layout.w_pic).apply { setImageViewBitmap(R.id.curve, b); setTextViewText(R.id.name, listOf(head, value).filter { it.isNotEmpty() }.joinToString("  ")); setViewVisibility(R.id.name, if (head.isEmpty() && value.isEmpty()) View.GONE else View.VISIBLE) }
        val flow = o.optString("flow")
        return when (o.optString("k")) {
            "text" -> text(text, when (o.optString("size")) { "s" -> 12f; "l" -> 21f; "xl" -> 36f; else -> 15f }, col ?: ink)
            "button" -> RemoteViews(c.packageName, R.layout.w_button).apply { setTextViewText(R.id.text, listOf(o.optString("icon"), text).filter { it.isNotEmpty() }.joinToString(" ")); if (col != null) { setInt(R.id.text, "setBackgroundColor", col); setTextColor(R.id.text, if (Color.luminance(col) > .5f) Color.BLACK else Color.WHITE) }; if (flow.isNotEmpty()) setOnClickPendingIntent(R.id.text, Live.runs(c, flow, "widget")) }
            "switch" -> { val v = o.optString("var"); val on = Text.truth(Store.get(v) ?: ""); text((if (on) "☑ " else "☐ ") + text, 15f).apply { setOnClickPendingIntent(R.id.text, PendingIntent.getBroadcast(c, 50_000 + n, Intent(c, TurnReceiver::class.java).setAction("turn.$n").putExtra("var", v).putExtra("on", !on).putExtra("flow", flow), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)) } }
            "slider", "input", "stepper", "choice" -> text(text + ": " + (Store.get(o.optString("var")) ?: "–"), 14f)
            "bar" -> t("value").let { pic(bar(part(it).coerceIn(0f, 1f), col ?: 0xFF4C6EF5.toInt()), text, it) }
            "gauge" -> t("value").let { pic(ring(part(it).coerceIn(0f, 1f), it, col ?: 0xFF4C6EF5.toInt(), ink), text) }
            "chart" -> { val l = t("value").split(",", "\n", ";").mapNotNull { Text.num(it.trim()) }; pic(curve(l, 600, 200, num(t("low")).toDouble(), num(t("high")).toDouble(), col ?: ink, tint = o.optString("tint") == "true"), text) }
            "list" -> text(t("list").lines().filter { it.isNotBlank() }.take(8).joinToString("\n") { "• " + it.trim() }, 14f)
            "map" -> text("🗺️ " + Lang.t("Map"), 14f)
            else -> text("", 12f)
        }
    }
}
/** a tap on a switch in a widget */
class TurnReceiver : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { val v = i.getStringExtra("var") ?: ""; val on = if (i.getBooleanExtra("on", false)) "true" else "false"; val f = i.getStringExtra("flow") ?: ""; if (Run.NAME.matches(v)) Phone.setGlobal(v, on); if (f.isNotEmpty()) Engine.start(f, "widget", mapOf("item" to on)) } }
