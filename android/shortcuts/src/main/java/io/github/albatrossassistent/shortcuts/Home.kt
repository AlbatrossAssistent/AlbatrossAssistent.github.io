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
    private val KINDS = mapOf("one" to OneWidget::class.java, "info" to InfoWidget::class.java, "panel" to PanelWidget::class.java)
    fun conf(id: Int): JSONObject = runCatching { JSONObject(Engine.prefs().getString("widget_$id", "{}")!!) }.getOrDefault(JSONObject())
    fun configure(c: Context, id: Int, j: String) { Engine.prefs().edit().putString("widget_$id", j).apply(); refresh(c) }

    @Volatile private var due = false
    fun refresh(c: Context) { if (due) return; due = true; Engine.soon { Thread.sleep(400); due = false; val m = AppWidgetManager.getInstance(c); for ((_, k) in KINDS) for (id in m.getAppWidgetIds(ComponentName(c, k))) paint(c, m, id, k); icons(c); for (t in TILES) runCatching { TileService.requestListeningState(c, ComponentName(c, t)) } } }

    private fun go(c: Context, id: String): PendingIntent = if (id.isNotEmpty()) Live.runs(c, id, "widget") else PendingIntent.getActivity(c, 3, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
    private fun paint(c: Context, m: AppWidgetManager, id: Int, k: Class<*>) {
        val j = conf(id)
        val v = when (k) {
            OneWidget::class.java -> RemoteViews(c.packageName, R.layout.w_one).apply { val f = Store.flow(j.optString("flow")); setTextViewText(R.id.icon, f?.optString("icon")?.ifEmpty { "⚡" } ?: "?"); setTextViewText(R.id.name, f?.optString("name") ?: "Choose again"); setOnClickPendingIntent(R.id.root, go(c, f?.optString("id") ?: "")) }
            InfoWidget::class.java -> RemoteViews(c.packageName, R.layout.w_info).apply { setTextViewText(R.id.name, Pop.fillOne(j.optString("title"))); setViewVisibility(R.id.name, if (j.optString("title").isEmpty()) View.GONE else View.VISIBLE); setTextViewText(R.id.text, Pop.fillOne(j.optString("text", "{time}"))); setOnClickPendingIntent(R.id.root, go(c, j.optString("flow"))) }
            else -> RemoteViews(c.packageName, R.layout.w_panel).apply { val l = Store.flows().filter { !it.optBoolean("hide") }.sortedByDescending { it.optBoolean("star") }
                for ((i, cell) in CELLS.withIndex()) { val f = l.getOrNull(i); setViewVisibility(cell, if (f == null) View.INVISIBLE else View.VISIBLE); if (f != null) { val e = f.optString("icon").ifEmpty { "⚡" }; setTextViewText(cell, android.text.SpannableString(e + "\n" + f.optString("name")).apply { setSpan(android.text.style.RelativeSizeSpan(2f), 0, e.length, 0) }); setOnClickPendingIntent(cell, go(c, f.optString("id"))) } } }
        }
        m.updateAppWidget(id, v)
    }
    private val CELLS = listOf(R.id.c1, R.id.c2, R.id.c3, R.id.c4, R.id.c5, R.id.c6, R.id.c7, R.id.c8)

    // ---------- icons: a long press on the app's icon, and icons of their own ----------
    private fun picture(f: JSONObject): Icon {
        val n = 216; val b = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888); val v = Canvas(b); v.drawColor(runCatching { Color.parseColor(f.optString("color")) }.getOrDefault(0xFF3B5BDB.toInt()))
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 84f; textAlign = Paint.Align.CENTER; color = Color.WHITE }; v.drawText(f.optString("icon").ifEmpty { "⚡" }, n / 2f, n / 2f - (p.descent() + p.ascent()) / 2, p); return Icon.createWithAdaptiveBitmap(b)
    }
    private fun info(c: Context, f: JSONObject) = ShortcutInfo.Builder(c, f.getString("id")).setShortLabel(f.optString("name").ifBlank { "Shortcut" }.take(24)).setIcon(picture(f)).setIntent(Intent(c, RunActivity::class.java).setAction(Intent.ACTION_RUN).putExtra("id", f.getString("id")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)).build()
    private var iconsWere = ""
    private fun icons(c: Context) { val l = Store.flows().filter { !it.optBoolean("hide") }.sortedByDescending { it.optBoolean("star") }.take(4); val key = l.joinToString { it.optString("id") + it.optString("name") + it.optString("icon") + it.optString("color") }; if (key == iconsWere) return; iconsWere = key; runCatching { c.getSystemService(ShortcutManager::class.java).dynamicShortcuts = l.map { info(c, it) } } }
    fun pin(c: Context, id: String): Boolean { val f = Store.flow(id) ?: return false; return runCatching { c.getSystemService(ShortcutManager::class.java).requestPinShortcut(info(c, f), null) }.getOrDefault(false) }

    // ---------- quick tiles ----------
    val TILES = listOf(Tile1::class.java, Tile2::class.java, Tile3::class.java, Tile4::class.java)
    fun tile(n: Int): JSONObject? = Store.flow(Store.db.optJSONArray("tiles")?.optString(n) ?: "")
    fun addTile(a: android.app.Activity, n: Int) { if (Build.VERSION.SDK_INT >= 33 && n in 0..3) a.getSystemService(android.app.StatusBarManager::class.java).requestAddTileService(ComponentName(a, TILES[n]), tile(n)?.optString("name") ?: "Shortcut ${n + 1}", Icon.createWithResource(a, R.drawable.ic_stat), a.mainExecutor) {} }
}

abstract class RunTile(private val n: Int) : TileService() {
    override fun onStartListening() { val t = qsTile ?: return; val f = Home.tile(n); t.label = f?.optString("name") ?: "Shortcut ${n + 1}"; t.icon = Icon.createWithResource(this, R.drawable.ic_stat); t.state = if (f != null && Engine.isRunning(f.optString("id"))) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE; if (Build.VERSION.SDK_INT >= 29) t.subtitle = if (f == null) "Not set" else null; t.updateTile() }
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
