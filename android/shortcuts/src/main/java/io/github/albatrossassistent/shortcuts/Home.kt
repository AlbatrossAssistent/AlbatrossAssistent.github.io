package io.github.albatrossassistent.shortcuts

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject

/** What the phone's home screen shows: widgets, quick tiles and icons for shortcuts. */
object Home {
    private val KINDS = mapOf("one" to OneWidget::class.java, "info" to InfoWidget::class.java, "panel" to PanelWidget::class.java, "sugar" to SugarWidget::class.java, "screen" to ScreenWidget::class.java)
    private fun ids(c: Context, k: Class<*>) = AppWidgetManager.getInstance(c).getAppWidgetIds(ComponentName(c, k))
    /** does something on the home screen show one of these values */
    fun shows(c: Context, w: Regex) = ids(c, SugarWidget::class.java).isNotEmpty() || ids(c, InfoWidget::class.java).any { w.containsMatchIn(conf(it).toString()) } || ids(c, ScreenWidget::class.java).any { w.containsMatchIn(Store.screen(conf(it).optString("screen")).toString()) }
    fun conf(id: Int): JSONObject = runCatching { JSONObject(Engine.prefs().getString("widget_$id", "{}")!!) }.getOrDefault(JSONObject())
    /** what the widgets on the home screen say: their texts can hold values too */
    fun words(): String = runCatching { ids(Engine.app, InfoWidget::class.java).joinToString { conf(it).toString() } }.getOrDefault("")
    fun configure(c: Context, id: Int, j: String) { Engine.prefs().edit().putString("widget_$id", j).apply(); Engine.refresh() }

    @Volatile private var due = false
    fun refresh(c: Context) { if (due) return; due = true; Engine.soon { Thread.sleep(400); due = false; val m = AppWidgetManager.getInstance(c); for ((_, k) in KINDS) for (id in m.getAppWidgetIds(ComponentName(c, k))) paint(c, m, id, k); icons(c); for (t in TILES) runCatching { TileService.requestListeningState(c, ComponentName(c, t)) } } }

    private fun go(c: Context, id: String): PendingIntent = if (id.isNotEmpty()) Live.runs(c, id, "widget") else PendingIntent.getActivity(c, 3, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
    private fun paint(c: Context, m: AppWidgetManager, id: Int, k: Class<*>) {
        val j = conf(id)
        val v = when (k) {
            OneWidget::class.java -> RemoteViews(c.packageName, R.layout.w_one).apply { val f = Store.flow(j.optString("flow")); setTextViewText(R.id.icon, f?.optString("icon")?.ifEmpty { "⚡" } ?: "?"); setTextViewText(R.id.name, f?.optString("name") ?: "Choose again"); setOnClickPendingIntent(R.id.root, go(c, f?.optString("id") ?: "")) }
            InfoWidget::class.java -> RemoteViews(c.packageName, R.layout.w_info).apply { setTextViewText(R.id.name, Pop.fillOne(j.optString("title"), true)); setViewVisibility(R.id.name, if (j.optString("title").isEmpty()) View.GONE else View.VISIBLE); setTextViewText(R.id.text, Pop.fillOne(j.optString("text", "{time}"), true)); setOnClickPendingIntent(R.id.root, go(c, j.optString("flow"))) }
            SugarWidget::class.java -> sugar(c, j)
            ScreenWidget::class.java -> Draw.screen(c, j.optString("screen"), id)
            else -> RemoteViews(c.packageName, R.layout.w_panel).apply { val l = Store.flows().filter { !it.optBoolean("hide") && !it.optBoolean("sub") }.sortedByDescending { it.optBoolean("star") }
                for ((i, cell) in CELLS.withIndex()) { val f = l.getOrNull(i); setViewVisibility(cell, if (f == null) View.INVISIBLE else View.VISIBLE); if (f != null) { val e = f.optString("icon").ifEmpty { "⚡" }; setTextViewText(cell, android.text.SpannableString(e + "\n" + f.optString("name")).apply { setSpan(android.text.style.RelativeSizeSpan(2f), 0, e.length, 0) }); setOnClickPendingIntent(cell, go(c, f.optString("id"))) } } }
        }
        m.updateAppWidget(id, v)
    }
    /** the glucose widget as it will look, for the page that sets it up. work: away from the screen's thread; the picture on it */
    fun preview(c: Context, j: JSONObject): () -> Bitmap { val r = sugar(c, j); return { val d = c.resources.displayMetrics.density; val w = (300 * d).toInt(); val h = (150 * d).toInt(); val v = r.apply(c, android.widget.FrameLayout(c))
        v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY)); v.layout(0, 0, w, h); Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { v.draw(Canvas(it)) } } }
    private fun sugar(c: Context, j: JSONObject) = RemoteViews(c.packageName, R.layout.w_sugar).apply {
        setTextViewTextSize(R.id.text, android.util.TypedValue.COMPLEX_UNIT_SP, when (j.optString("size")) { "l" -> 44f; "xl" -> 60f; else -> 32f })
        val s = Gluco.now(c); val v = s?.value("glucose") ?: ""; val mg = s?.fresh; val clock = if (s != null && s.lastAt > 0) java.time.Instant.ofEpochMilli(s.lastAt).atZone(java.time.ZoneId.systemDefault()).toLocalTime().toString().take(5) else ""
        setTextViewText(R.id.text, if (s == null) "–" else if (v.isEmpty()) "– –" else v + " " + s.value("glucose_arrow")); setTextColor(R.id.text, if (mg == null) c.getColor(R.color.w_soft) else if (mg < 70) 0xFFE5484D.toInt() else if (mg > 180) 0xFFD98200.toInt() else c.getColor(R.color.w_text))
        setTextViewText(R.id.name, if (s == null) Lang.t(if (Gluco.pkg(c) == null) "Gluco isn't on this phone" else "No answer from Gluco") else (if (v.isEmpty()) Lang.t("No new value since") + " " + clock.ifEmpty { "–" } else s.value("glucose_unit") + ", " + clock) + s.value("insulin_active").let { if (it.isEmpty()) "" else ", $it ${Lang.t("U")}" } + (if (j.optString("mode") == "true" && s != null) listOf("boost" to "Boost", "easeoff" to "Ease-off").mapNotNull { (n, t) -> s.mode(n)?.takeIf { it.first }?.let { ", $t" + (it.second?.let { m -> " $m min" } ?: "") } }.joinToString("") else ""))
        val l = (if (j.optInt("hours", 3) > 3) s?.long else s?.readings)?.filter { it.first > System.currentTimeMillis() - j.optInt("hours", 3) * 3600_000L }?.map { it.second / if (s?.mmol == true) 18.0 else 1.0 } ?: emptyList(); val k = if (s?.mmol == true) 18.0 else 1.0
        setViewVisibility(R.id.curve, if (l.size < 2) View.GONE else View.VISIBLE); if (l.size > 1 && s != null) setImageViewBitmap(R.id.curve, Draw.curve(l, 600, 200, 70 / k, 180 / k, c.getColor(R.color.w_text), if (j.optString("ahead") == "true") s?.points.orEmpty().map { it.second / k } else emptyList(), j.optString("tint") == "true"))
        val f = j.optString("flow"); setOnClickPendingIntent(R.id.root, if (f.isNotEmpty()) go(c, f) else Gluco.pkg(c)?.let { c.packageManager.getLaunchIntentForPackage(it) }?.let { PendingIntent.getActivity(c, 8, it, PendingIntent.FLAG_IMMUTABLE) } ?: go(c, ""))
    }
    private val CELLS = listOf(R.id.c1, R.id.c2, R.id.c3, R.id.c4, R.id.c5, R.id.c6, R.id.c7, R.id.c8)

    // ---------- icons: a long press on the app's icon, and icons of their own ----------
    private fun picture(f: JSONObject): Icon {
        val n = 216; val b = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888); val v = Canvas(b); v.drawColor(runCatching { Color.parseColor(f.optString("color")) }.getOrDefault(0xFF3B5BDB.toInt()))
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 84f; textAlign = Paint.Align.CENTER; color = Color.WHITE }; v.drawText(f.optString("icon").ifEmpty { "⚡" }, n / 2f, n / 2f - (p.descent() + p.ascent()) / 2, p); return Icon.createWithAdaptiveBitmap(b)
    }
    private fun info(c: Context, f: JSONObject) = ShortcutInfo.Builder(c, f.getString("id")).setShortLabel(f.optString("name").ifBlank { "Shortcut" }.take(24)).setIcon(picture(f)).setIntent(Intent(c, RunActivity::class.java).setAction(Intent.ACTION_RUN).putExtra("id", f.getString("id")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)).build()
    private var iconsWere = ""
    private fun icons(c: Context) { val l = Store.flows().filter { !it.optBoolean("hide") && !it.optBoolean("sub") }.sortedByDescending { it.optBoolean("star") }.take(4); val key = l.joinToString { it.optString("id") + it.optString("name") + it.optString("icon") + it.optString("color") }; if (key == iconsWere) return; iconsWere = key; runCatching { c.getSystemService(ShortcutManager::class.java).dynamicShortcuts = l.map { info(c, it) } } }
    fun pin(c: Context, id: String): Boolean { val f = Store.flow(id) ?: return false; return runCatching { c.getSystemService(ShortcutManager::class.java).requestPinShortcut(info(c, f), null) }.getOrDefault(false) }

    // ---------- quick tiles ----------
    val TILES = listOf(Tile1::class.java, Tile2::class.java, Tile3::class.java, Tile4::class.java)
    fun tile(n: Int): JSONObject? = Store.flow(Store.db.optJSONArray("tiles")?.optString(n) ?: "")
    fun addTile(a: android.app.Activity, n: Int) { if (Build.VERSION.SDK_INT >= 33 && n in 0..3) a.getSystemService(android.app.StatusBarManager::class.java).requestAddTileService(ComponentName(a, TILES[n]), tile(n)?.optString("name") ?: "Shortcut ${n + 1}", Icon.createWithResource(a, R.drawable.ic_stat), a.mainExecutor) {} }
}

abstract class RunTile(private val n: Int) : TileService() {
    override fun onStartListening() { val t = qsTile ?: return; val f = Home.tile(n); t.label = f?.optString("name") ?: "Shortcut ${n + 1}"; t.icon = Icon.createWithResource(this, R.drawable.ic_stat); t.state = if (f != null && Engine.isRunning(f.optString("id"))) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE; if (Build.VERSION.SDK_INT >= 29) t.subtitle = if (f == null) "Not set" else null; t.updateTile()
        val text = f?.optString("tile") ?: ""; if (text.isNotEmpty() && Build.VERSION.SDK_INT >= 29) Engine.soon { val x = Pop.fillOne(text, true); android.os.Handler(android.os.Looper.getMainLooper()).post { runCatching { qsTile?.let { it.subtitle = x; it.updateTile() } } } } }
    override fun onClick() { val f = Home.tile(n); if (f != null) Engine.start(f.optString("id"), "quick tile") else open() }
    @Suppress("DEPRECATION", "StartActivityAndCollapseDeprecated") private fun open() { val i = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 4, i, PendingIntent.FLAG_IMMUTABLE)) else startActivityAndCollapse(i) }
}
class Tile1 : RunTile(0)
class Tile2 : RunTile(1)
class Tile3 : RunTile(2)
class Tile4 : RunTile(3)

abstract class AnyWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = Home.refresh(c)
    override fun onDeleted(c: Context, ids: IntArray) { val e = Engine.prefs().edit(); for (i in ids) e.remove("widget_$i"); e.apply() }
}
class OneWidget : AnyWidget()
class InfoWidget : AnyWidget()
class PanelWidget : AnyWidget()
class SugarWidget : AnyWidget() { override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) { super.onUpdate(c, m, ids); Engine.soon { Gluco.look(c.applicationContext) } } }
class ScreenWidget : AnyWidget()
