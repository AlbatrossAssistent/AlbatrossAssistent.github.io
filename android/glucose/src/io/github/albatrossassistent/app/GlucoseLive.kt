package io.github.albatrossassistent.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.Icon
import android.os.Build

// The glucose value on the lock screen and the always-on display: a quiet, ongoing notification whose status-bar icon IS the
// number (drawn as a picture), so it shows wherever the phone shows notification icons, the always-on display included. The
// big text has the value, the trend arrow and how old it is. On Android 16 it also asks to be a "Live Update", which phones
// show as a chip in the status bar and on the always-on display. (The weather spot itself, Google's "At a Glance", is not
// open to other apps.) Updated with every reading; after 20 minutes without one it says the value is old.
object GlucoseLive {
    private const val CH = "glucose_live"
    const val NOTE = 7710

    /** Set by Gluco: while CamAPS's meal/bolus screens are open, (chip, line) saying what was recognised there. */
    @Volatile var extra: (() -> Pair<String, String>?)? = null

    // The chip only has room for a few characters: a longer text (the carbs and the units) and Android shows just the logo.
    // So a long chip text scrolls: FIT characters at a time, one step every STEP ms, re-posted only while it is that long.
    private const val FIT = 6
    private const val STEP = 500L
    private val ticker = android.os.Handler(android.os.Looper.getMainLooper())
    private var scrolling: String? = null
    private var pos = 0
    private var tick: Runnable? = null
    @Synchronized private fun chipText(c: Context, full: String): String {
        tick?.let(ticker::removeCallbacks)
        if (full.length <= FIT) { scrolling = null; return full }
        if (full != scrolling) { scrolling = full; pos = 0 }
        val loop = "$full   "; val at = pos % loop.length
        val shown = (loop + loop).substring(at, at + FIT)
        val app = c.applicationContext
        tick = Runnable { pos++; redraw(app) }.also { ticker.postDelayed(it, if (at == 0) 3 * STEP else STEP) }
        return shown
    }

    fun on(c: Context) = Glucose.prefs(c).getBoolean("live", true) && Glucose.on(c)

    // the direction over the last 15 minutes: ↑ ↗ → ↘ ↓ (by mg/dL per minute, like CGM apps)
    fun trend(l: List<Pair<Long, Int>>): String {
        if (l.size < 2) return ""
        val last = l.last(); val ref = l.lastOrNull { last.first - it.first >= 5 * 60_000L } ?: return ""    // the newest reading at least 5 minutes older
        val perMin = (last.second - ref.second).toDouble() / ((last.first - ref.first) / 60_000.0)
        return when { perMin >= 2 -> "↑"; perMin >= 1 -> "↗"; perMin <= -2 -> "↓"; perMin <= -1 -> "↘"; else -> "→" }
    }

    // the number as a white-on-transparent status-bar icon (Android tints it; the shape is what counts)
    private fun icon(text: String): Icon {
        val size = 96; val b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888); val cv = Canvas(b)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD); textAlign = Paint.Align.CENTER }
        p.textSize = size * 0.9f
        while (p.measureText(text) > size * 0.98f && p.textSize > 20f) p.textSize -= 2f
        val y = size / 2f - (p.descent() + p.ascent()) / 2f
        cv.drawText(text, size / 2f, y, p)
        return Icon.createWithBitmap(b)
    }

    fun show(c: Context, v: Int, l: List<Pair<Long, Int>>, at: Long) {
        GlucoseHost.changed(c)               // the always-on number (Albatross Gluco), the PC
        post(c, v, l, at)
    }

    /** Puts the bar up again with the last reading, without telling anyone of a new value (the entry line changed). */
    fun redraw(c: Context) {
        val p = Glucose.prefs(c)
        if (on(c) && p.contains("last")) post(c, p.getInt("last", 0), Glucose.readings(c), p.getLong("lastAt", 0))
    }

    private fun post(c: Context, v: Int, l: List<Pair<Long, Int>>, at: Long) {
        if (!on(c) || !GlucoseHost.active(c)) { hide(c); return }      // Albatross: Gluco shows it once it runs the alarm
        val nm = c.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CH) == null) nm.createNotificationChannel(NotificationChannel(CH, "Glucose on the lock screen", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "The current glucose value on the lock screen and the always-on display"; setSound(null, null); enableVibration(false); setShowBadge(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        })
        val old = System.currentTimeMillis() - at > Glucose.STALE_MIN * 60_000L
        val arrow = if (old) "" else trend(l)
        val mins = ((System.currentTimeMillis() - at) / 60_000L).coerceAtLeast(0)
        val state = when { v < Glucose.URGENT -> "urgent low"; v < Glucose.UNDER -> "low"; v > Glucose.HIGH -> "high"; else -> "" }
        val title = "${Glucose.fmt(c, v)} ${Glucose.unitName(c)} $arrow".trim() + if (state.isNotEmpty()) " · $state" else ""
        val entry = try { extra?.invoke() } catch (_: RuntimeException) { null }
        val text = entry?.second ?: ((if (old) "Old: no reading for $mins min" else if (mins == 0L) "Just now" else "$mins min ago") + " · CamAPS FX · Albatross")
        val open = PendingIntent.getActivity(c, 11, GlucoseHost.openIntent(c).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)
        // Android 16 shows a "Live Update" chip: the small icon plus the short text. With the number as the icon the value
        // showed twice there, so with the chip the icon is the Albatross logo and the chip text carries the value.
        val chip = Build.VERSION.SDK_INT >= 36 && try { nm.javaClass.getMethod("canPostPromotedNotifications").invoke(nm) as Boolean } catch (_: Exception) { false }
        val b = Notification.Builder(c, CH).apply { if (chip) setSmallIcon(R.drawable.ic_stat) else setSmallIcon(icon(if (old) "--" else v.toString())) }.setContentTitle(title).setContentText(text)
            .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setCategory(Notification.CATEGORY_STATUS).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(open).setLocalOnly(true)
        if (chip) {
            // Android 16 Live Updates: a chip with the value (methods called by name: this app is built against Android 15)
            try { b.javaClass.getMethod("setShortCriticalText", String::class.java).invoke(b, chipText(c, entry?.first ?: if (old) "--" else "$v$arrow")) } catch (_: Exception) {}
            try { b.javaClass.getMethod("setRequestPromotedOngoing", Boolean::class.javaPrimitiveType).invoke(b, true) } catch (_: Exception) {}
        }
        try { nm.notify(NOTE, b.build()) } catch (_: SecurityException) {}
    }

    // the app opened: put it up now (with the last reading) instead of waiting for the next one
    fun refresh(c: Context) {
        val p = Glucose.prefs(c)
        if (on(c) && p.contains("last")) show(c, p.getInt("last", 0), Glucose.readings(c), p.getLong("lastAt", 0)) else hide(c)
    }

    // what could keep it off the lock screen / always-on display, for the settings page
    fun status(c: Context): org.json.JSONObject {
        val nm = c.getSystemService(NotificationManager::class.java)
        val ch = nm.getNotificationChannel(CH)
        val j = org.json.JSONObject().put("on", on(c)).put("sdk", Build.VERSION.SDK_INT)
            .put("notifications", nm.areNotificationsEnabled())
            .put("channel", ch?.importance ?: -1)
            .put("shown", try { nm.activeNotifications.any { it.id == NOTE } } catch (_: Exception) { false })
            .put("host", GlucoseHost.extra(c)).put("aod", Glucose.prefs(c).getBoolean("aod", true))
            .put("aodSize", Glucose.prefs(c).getString("aodSize", "medium")).put("aodY", Glucose.prefs(c).getInt("aodY", 62)).put("aodColour", Glucose.prefs(c).getBoolean("aodColour", true))
            .put("aodArrow", Glucose.prefs(c).getBoolean("aodArrow", true)).put("aodTime", Glucose.prefs(c).getBoolean("aodTime", true))
            .put("aodShift", Glucose.prefs(c).getBoolean("aodShift", true)).put("aodDim", Glucose.prefs(c).getInt("aodDim", 85)).put("unit", Glucose.unit(c)).put("hook", (Glucose.prefs(c).getString("hook", "") ?: "").isNotEmpty()).put("pcAt", Glucose.prefs(c).getLong("pcAt", 0)).put("pcErr", Glucose.prefs(c).getString("pcErr", ""))
            .put("lockscreen", try { android.provider.Settings.Secure.getInt(c.contentResolver, "lock_screen_show_notifications", 1) == 1 } catch (_: Exception) { true })
        if (Build.VERSION.SDK_INT >= 36) j.put("promoted", try { nm.javaClass.getMethod("canPostPromotedNotifications").invoke(nm) as Boolean } catch (_: Exception) { true })
        return j
    }

    fun hide(c: Context) { tick?.let(ticker::removeCallbacks); scrolling = null; try { c.getSystemService(NotificationManager::class.java).cancel(NOTE) } catch (_: Exception) {} }
}
