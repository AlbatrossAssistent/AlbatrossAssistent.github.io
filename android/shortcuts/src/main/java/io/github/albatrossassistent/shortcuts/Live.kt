package io.github.albatrossassistent.shortcuts

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.Icon
import android.os.Build
import org.json.JSONObject

/**
 * Notifications with buttons, and live chips: a notification that stays and is updated. Android 16 shows it as a Live Update (a chip in
 * the status bar and on the lock screen); before that it is an ordinary lasting notification, and the step can float a chip of our own.
 */
object Live {
    private fun nm(c: Context) = c.getSystemService(NotificationManager::class.java)
    private fun channel(c: Context, how: String): String {
        val (id, name, imp) = when (how) { "silent" -> Triple("silent", "Quiet notifications", NotificationManager.IMPORTANCE_LOW); "loud" -> Triple("loud", "Notifications that pop up", NotificationManager.IMPORTANCE_HIGH); "chip" -> Triple("chip", "Live chips", NotificationManager.IMPORTANCE_DEFAULT); else -> Triple("normal", "Notifications", NotificationManager.IMPORTANCE_DEFAULT) }
        if (nm(c).getNotificationChannel(id) == null) nm(c).createNotificationChannel(NotificationChannel(id, Lang.t(name), imp).apply { if (how == "chip") { setSound(null, null); enableVibration(false); setShowBadge(false); lockscreenVisibility = Notification.VISIBILITY_PUBLIC } })
        return id
    }
    fun runs(c: Context, flow: String, via: String, tag: String = "", vars: Map<String, String> = emptyMap()): PendingIntent = PendingIntent.getBroadcast(c, (flow + via + tag).hashCode(), Intent(c, RunReceiver::class.java).setAction("run.$flow.$tag").putExtra("id", flow).putExtra("via", via).putExtra("tag", tag).putExtra("vars", JSONObject(vars.filterValues { it.length < 2000 }).toString().let { if (it.length < 20_000) it else "{}" }), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    private fun home(c: Context) = PendingIntent.getActivity(c, 2, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
    private fun colour(s: String): Int? = runCatching { Color.parseColor(s) }.getOrNull()

    private fun Notification.Builder.buttons(c: Context, s: JSONObject, run: Run, tag: String) = apply {
        for (b in Run.list(s.optJSONArray("buttons")).take(3)) { val t = run.str(b, "text"); if (t.isNotBlank()) addAction(Notification.Action.Builder(null, t, runs(c, b.optString("flow"), "button “$t”", tag, Phone.hand(b.optString("flow"), run))).build()) }
        val tap = s.optString("tap"); setContentIntent(if (tap.isNotEmpty()) runs(c, tap, "tapped notification", tag, Phone.hand(tap, run)) else home(c))
    }
    fun notify(c: Context, name: String, s: JSONObject, run: Run) {
        val tag = "n:" + run.str(s, "id").ifBlank { name }; val text = run.shown(s, "text")
        val b = Notification.Builder(c, channel(c, s.optString("how", "normal"))).setSmallIcon(R.drawable.ic_stat).setContentTitle(run.shown(s, "title").ifBlank { name }).setContentText(text).setStyle(Notification.BigTextStyle().bigText(text))
            .setShowWhen(true).setOngoing(s.optBoolean("stay")).setAutoCancel(!s.optBoolean("stay")).buttons(c, s, run, tag)
        colour(Rules.pick(s.optJSONArray("rules"), run::fill)?.first?.ifEmpty { null } ?: s.optString("color"))?.let { b.setColor(it) }
        nm(c).notify(tag, 5, b.build())
    }
    fun off(c: Context, id: String) = nm(c).cancel("n:$id", 5)
    fun drop(c: Context, tag: String) { if (tag.startsWith("n:")) nm(c).cancel(tag, 5) }

    fun chips(c: Context) = Build.VERSION.SDK_INT >= 36 && try { nm(c).javaClass.getMethod("canPostPromotedNotifications").invoke(nm(c)) as Boolean } catch (_: Exception) { false }
    fun chip(c: Context, name: String, s: JSONObject, run: Run) {
        val id = run.str(s, "id").ifBlank { name }; val tag = "c:$id"; val text = run.shown(s, "text"); val short = run.shown(s, "short").take(12); val live = chips(c); val secs = run.num(s, "secs", 0.0)
        val b = Notification.Builder(c, channel(c, "chip")).setContentTitle(run.shown(s, "title").ifBlank { name }).setContentText(text).setStyle(Notification.BigTextStyle().bigText(text)).setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_STATUS).setVisibility(Notification.VISIBILITY_PUBLIC).buttons(c, s, run, tag)
        // without Live Updates the short text itself becomes the little picture in the status bar
        b.setSmallIcon(if (!live && short.isNotBlank() && short.length <= 4) icon(short) else Icon.createWithResource(c, R.drawable.ic_stat))
        val rule = Rules.pick(s.optJSONArray("rules"), run::fill); val color = rule?.first?.ifEmpty { null } ?: s.optString("color"); colour(color)?.let { b.setColor(it) }; val face = s.optString("icon"); if (face.isNotEmpty()) b.setLargeIcon(icon(face))
        val p = run.str(s, "progress").let { if (it.isBlank()) null else Text.num(it) }; if (p != null) b.setProgress(100, p.toInt().coerceIn(0, 100), false)
        when (s.optString("clock")) { "down" -> if (secs > 0) b.setShowWhen(true).setWhen(System.currentTimeMillis() + (secs * 1000).toLong()).setUsesChronometer(true).setChronometerCountDown(true); "up" -> b.setShowWhen(true).setWhen(System.currentTimeMillis()).setUsesChronometer(true); else -> b.setShowWhen(false) }
        if (secs > 0) b.setTimeoutAfter((secs * 1000).toLong())
        if (Build.VERSION.SDK_INT >= 36) {                                            // by name: the app is built against Android 15
            if (short.isNotBlank()) runCatching { b.javaClass.getMethod("setShortCriticalText", String::class.java).invoke(b, short) }
            runCatching { b.javaClass.getMethod("setRequestPromotedOngoing", Boolean::class.javaPrimitiveType).invoke(b, true) }
        }
        val fresh = nm(c).activeNotifications.none { it.tag == tag }; nm(c).notify(tag, 6, b.build())
        val f = s.optString("float", "auto"); if (f == "always" || (f == "auto" && !live && Allow.has(c, "overlay"))) {
            val big = run.shown(s, "title"); val main = short.ifBlank { big }.ifBlank { text }; val btn = Run.list(s.optJSONArray("buttons")).map { run.str(it, "text") to it.optString("flow") }.filter { it.first.isNotBlank() }
            Pop.pill(c, id, Chip(main, listOf(big, text).filter { it.isNotBlank() && it != main }.joinToString("\n"), face, color, s.optString("skin", "solid"), p, s.optString("clock", "none"), secs, btn, s.optString("tap"), Phone.hand(s.optString("tap"), run) + btn.fold(emptyMap()) { m, b -> m + Phone.hand(b.second, run) }, rule?.second?.ifEmpty { null } ?: s.optString("fx"))) }
        if (fresh) Tones.ui(c, s.optString("snd"))
    }
    fun chipOff(c: Context, id: String) { nm(c).cancel("c:$id", 6); Pop.pillOff(id) }

    private fun icon(t: String): Icon {
        val n = 96; val b = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888); val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD); textAlign = Paint.Align.CENTER; textSize = n * .9f }
        while (p.measureText(t) > n * .98f && p.textSize > 20f) p.textSize -= 2f
        Canvas(b).drawText(t, n / 2f, n / 2f - (p.descent() + p.ascent()) / 2f, p); return Icon.createWithBitmap(b)
    }
}

/** a tap on a button of a notification or a widget */
class RunReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { i.getStringExtra("tag")?.let { Live.drop(c, it) }; val id = i.getStringExtra("id") ?: return; if (id.isNotEmpty()) Engine.start(id, i.getStringExtra("via") ?: "button", runCatching { JSONObject(i.getStringExtra("vars") ?: "{}").let { j -> j.keys().asSequence().associateWith { j.optString(it) } } }.getOrDefault(emptyMap())) }
}
