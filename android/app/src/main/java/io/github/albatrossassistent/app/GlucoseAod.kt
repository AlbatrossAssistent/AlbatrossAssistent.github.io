package io.github.albatrossassistent.app

import android.accessibilityservice.AccessibilityService
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Display
import android.view.Gravity
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.widget.ImageView
import kotlin.math.max

// The big glucose number on the always-on display. Android gives apps no place there, but an accessibility service may draw an
// overlay window (TYPE_ACCESSIBILITY_OVERLAY), and that stays visible while the screen dozes. So: when the screen goes to the
// always-on display, this draws the number (and trend, and how old it is) where the person chose; when the screen turns on it
// takes it away again. Each time it is drawn it moves a few pixels, so it doesn't burn into the screen.
// It reads nothing from the screen (no window content, no events used): it only draws. Turned on in Android's accessibility settings.
class GlucoseAod : AccessibilityService() {
    companion object {
        @Volatile private var self: GlucoseAod? = null
        // is the service switched on in Android's accessibility settings
        fun enabled(c: Context): Boolean = try {
            (Settings.Secure.getString(c.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: "")
                .split(':').any { it.equals("${c.packageName}/${GlucoseAod::class.java.name}", true) || it.equals("${c.packageName}/.GlucoseAod", true) }
        } catch (_: Exception) { false }
        fun running() = self != null
        // a new reading (or settings changed): redraw if the number is up right now
        fun update(c: Context) { val s = self ?: return; s.main.post { s.redraw() } }
        // for the settings page: show it once for 6 seconds, even with the screen on
        fun preview(c: Context) { val s = self ?: return; s.main.post { s.show(force = true); s.main.postDelayed({ if (!s.dozing()) s.remove() }, 6000) } }
    }

    private val main = Handler(Looper.getMainLooper())
    private var view: ImageView? = null
    private var shift = 0; private var step = 1
    private var dm: DisplayManager? = null

    private val screen = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            when (i.action) {
                Intent.ACTION_SCREEN_OFF -> later()
                Intent.ACTION_SCREEN_ON, Intent.ACTION_USER_PRESENT -> { main.removeCallbacksAndMessages(null); remove() }
            }
        }
    }
    private val displays = object : DisplayManager.DisplayListener {
        override fun onDisplayAdded(id: Int) {}
        override fun onDisplayRemoved(id: Int) {}
        override fun onDisplayChanged(id: Int) {
            if (id != Display.DEFAULT_DISPLAY) return
            if (dozing()) { if (view == null) later() } else { main.removeCallbacksAndMessages(null); remove() }
        }
    }

    override fun onServiceConnected() {
        self = this
        dm = getSystemService(DisplayManager::class.java)
        dm?.registerDisplayListener(displays, main)
        val f = IntentFilter().apply { addAction(Intent.ACTION_SCREEN_OFF); addAction(Intent.ACTION_SCREEN_ON); addAction(Intent.ACTION_USER_PRESENT) }
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(screen, f, RECEIVER_NOT_EXPORTED) else registerReceiver(screen, f)
    }
    override fun onAccessibilityEvent(e: AccessibilityEvent?) {}
    override fun onInterrupt() {}
    override fun onDestroy() {
        self = null; remove()
        try { dm?.unregisterDisplayListener(displays) } catch (_: Exception) {}
        try { unregisterReceiver(screen) } catch (_: Exception) {}
        super.onDestroy()
    }

    fun dozing(): Boolean {
        val s = dm?.getDisplay(Display.DEFAULT_DISPLAY)?.state ?: return false
        return s == Display.STATE_DOZE || s == Display.STATE_DOZE_SUSPEND    }
    // the always-on display takes a moment to come up after the screen goes off
    private fun later() { main.removeCallbacksAndMessages(null); main.postDelayed({ if (dozing()) show() }, 1000) }

    private fun wanted(): Boolean { val p = Glucose.prefs(this); return Glucose.on(this) && p.getBoolean("aod", true) && p.contains("last") }

    private fun redraw() { if (view != null) { if (wanted()) show(force = true, move = false) else remove() } }

    fun show(force: Boolean = false, move: Boolean = true) {
        if (!force && !dozing()) return
        if (!wanted()) { remove(); return }
        val p = Glucose.prefs(this)
        val bmp = picture(p.getInt("last", 0), p.getLong("lastAt", 0)) ?: return
        val wm = getSystemService(WindowManager::class.java)
        val w = resources.displayMetrics.widthPixels; val h = resources.displayMetrics.heightPixels
        if (move) { if (kotlin.math.abs(shift) >= 12) step = -step; shift += step }
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = max(0, (w - bmp.width) / 2 + shift)
            y = max(0, ((h - bmp.height) * p.getInt("aodY", 62) / 100) + shift)
        }
        try {
            val v = view
            if (v == null) { view = ImageView(this).apply { setImageBitmap(bmp) }; wm.addView(view, lp) }
            else { v.setImageBitmap(bmp); wm.updateViewLayout(v, lp) }
        } catch (_: Exception) { view = null }
    }

    fun remove() {
        val v = view ?: return; view = null
        try { getSystemService(WindowManager::class.java).removeView(v) } catch (_: Exception) {}
    }

    // the number big, the arrow next to it, and a small line under it; white (dim, as the always-on display wants),
    // red when low and amber when high, if the person picked colours
    private fun picture(v: Int, at: Long): Bitmap? {
        val p = Glucose.prefs(this)
        val dp = resources.displayMetrics.density
        val size = when (p.getString("aodSize", "medium")) { "small" -> 44f; "large" -> 96f; else -> 66f } * dp
        val now = System.currentTimeMillis(); val mins = ((now - at) / 60_000L).coerceAtLeast(0)
        val old = mins >= Glucose.STALE_MIN
        val arrow = if (old) "" else GlucoseLive.trend(Glucose.readings(this))
        val colour = if (!p.getBoolean("aodColour", true)) Color.rgb(230, 230, 230)
            else when { v < Glucose.UNDER -> Color.rgb(255, 90, 90); v > Glucose.HIGH -> Color.rgb(255, 184, 64); else -> Color.rgb(230, 230, 230) }
        val big = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = colour; textSize = size; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD) }
        val mid = Paint(big).apply { textSize = size * 0.62f; typeface = Typeface.DEFAULT }
        val small = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(170, 170, 170); textSize = size * 0.24f }
        val num = if (old) "$v?" else "$v"
        val line = (if (old) "old · $mins min" else if (mins == 0L) "mg/dL · now" else "mg/dL · $mins min")
        val gap = size * 0.12f
        val topW = big.measureText(num) + (if (arrow.isEmpty()) 0f else gap + mid.measureText(arrow))
        val wdt = max(topW, small.measureText(line)).toInt() + 8
        val hgt = (size * 1.0f + small.textSize * 1.6f).toInt() + 8
        if (wdt <= 0 || hgt <= 0) return null
        val b = Bitmap.createBitmap(wdt, hgt, Bitmap.Config.ARGB_8888); val cv = Canvas(b)
        val x0 = (wdt - topW) / 2f; val base = size * 0.86f + 4
        cv.drawText(num, x0, base, big)
        if (arrow.isNotEmpty()) cv.drawText(arrow, x0 + big.measureText(num) + gap, base, mid)
        cv.drawText(line, (wdt - small.measureText(line)) / 2f, base + small.textSize * 1.5f, small)
        return b
    }
}
