package io.github.albatrossassistent.gluco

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
import android.graphics.Rect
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
import io.github.albatrossassistent.app.Glucose
import io.github.albatrossassistent.app.GlucoseLive
import io.github.albatrossassistent.app.R
import kotlin.math.max

// The glucose value on the always-on display. Android gives apps no place there, but an accessibility service may draw an
// overlay window (TYPE_ACCESSIBILITY_OVERLAY), which stays visible while the screen dozes. When the screen goes to the always-on
// display this draws the value Albatross last sent; when the screen turns on it takes it away. Each time it is drawn it moves a
// few pixels, so it doesn't burn into the screen. It reads nothing from the screen: no events, no window content.
class GlucoAod : AccessibilityService() {
    companion object {
        @Volatile private var self: GlucoAod? = null
        fun enabled(c: Context): Boolean = try {
            (Settings.Secure.getString(c.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: "")
                .split(':').any { android.content.ComponentName.unflattenFromString(it) == android.content.ComponentName(c, GlucoAod::class.java) }
        } catch (_: Exception) { false }
        fun running() = self != null
        fun update() { val s = self ?: return; s.main.post { s.redraw() } }
        fun preview() { val s = self ?: return; s.main.post { s.previewUntil = System.currentTimeMillis() + 6000; s.show(force = true) } }

        // the phone's Google font when there is one (Pixel phones have Google Sans), else the normal one
        fun font(style: Int): Typeface {
            val plain = Typeface.create(Typeface.DEFAULT, style)
            for (f in listOf("google-sans-flex", "google-sans", "google-sans-display", "google-sans-text")) {
                val t = Typeface.create(f, style); if (t != plain && t != Typeface.DEFAULT) return t
            }
            return Typeface.create("sans-serif", style)
        }

        fun picture(c: Context): Bitmap? {
            val p = Glucose.prefs(c); if (!p.contains("last")) return null
            val v = p.getInt("last", 0); val at = p.getLong("lastAt", 0)
            val dp = c.resources.displayMetrics.density
            val size = when (p.getString("aodSize", "medium")) { "small" -> 46f; "large" -> 100f; else -> 70f } * dp
            val mins = ((System.currentTimeMillis() - at) / 60_000L).coerceAtLeast(0)
            val old = mins >= Glucose.STALE_MIN
            val arrow = if (old || !p.getBoolean("aodArrow", true)) "" else GlucoseLive.trend(Glucose.readings(c))
            val dim = p.getInt("aodDim", 85) / 100f
            val shade = { col: Int -> Color.argb((255 * dim).toInt(), Color.red(col), Color.green(col), Color.blue(col)) }
            val grey = Color.rgb(236, 236, 240)
            val colour = shade(if (!p.getBoolean("aodColour", true)) grey
                else when { v < Glucose.UNDER -> Color.rgb(255, 99, 99); v > Glucose.HIGH -> Color.rgb(255, 190, 80); else -> grey })
            val big = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = colour; textSize = size; typeface = font(Typeface.BOLD); letterSpacing = -0.03f }
            val arr = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = colour; textSize = size * 0.55f; typeface = font(Typeface.NORMAL) }
            val small = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = shade(Color.rgb(180, 180, 188)); textSize = size * 0.21f; typeface = font(Typeface.BOLD); letterSpacing = 0.06f }
            val num = Glucose.fmt(c, v)
            val unit = Glucose.unitName(c).uppercase()
            val line = if (!p.getBoolean("aodTime", true)) unit else if (old) "$unit · NO NEW READING" else if (mins == 0L) "$unit · NOW" else "$unit · $mins MIN"
            val nb = Rect(); big.getTextBounds(num, 0, num.length, nb)
            val ab = Rect(); if (arrow.isNotEmpty()) arr.getTextBounds(arrow, 0, arrow.length, ab)
            val gap = size * 0.1f
            val topW = big.measureText(num) + (if (arrow.isEmpty()) 0f else gap + ab.width())
            val lineW = small.measureText(line)
            val pad = (8 * dp).toInt()
            val w = max(topW, lineW).toInt() + pad * 2
            val h = nb.height() + (small.textSize * 2.3f).toInt() + pad * 2
            val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); val cv = Canvas(b)
            val x0 = (w - topW) / 2f; val base = pad - nb.top.toFloat()
            cv.drawText(num, x0, base, big)
            if (arrow.isNotEmpty()) {
                val mid = base + (nb.top + nb.bottom) / 2f
                cv.drawText(arrow, x0 + big.measureText(num) + gap - ab.left, mid - (ab.top + ab.bottom) / 2f, arr)
            }
            val lb = base + nb.bottom + small.textSize * 1.8f
            cv.drawText(line, (w - lineW) / 2f, lb, small)
            return b
        }
    }

    private val main = Handler(Looper.getMainLooper())
    private var view: ImageView? = null
    private var shift = 0; private var step = 1
    private var dm: DisplayManager? = null
    @Volatile private var previewUntil = 0L
    private fun previewing() = System.currentTimeMillis() < previewUntil
    // only on the always-on display: the screen dozing and the phone not in use (or a short preview from the settings)
    private fun allowed() = previewing() || (dozing() && getSystemService(android.os.PowerManager::class.java)?.isInteractive != true)
    // a guard of its own (not cleared with the other timers): while the picture shows, every 2 s, gone as soon as the phone is in use.
    // Screen-on broadcasts can come late or not at all, so they aren't the only way it goes away.
    private val guardH = Handler(Looper.getMainLooper())
    private val guard = object : Runnable { override fun run() { if (view == null) return; if (!allowed()) remove() else guardH.postDelayed(this, 2000) } }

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
            if (dozing()) { if (view == null) later() } else { main.removeCallbacksAndMessages(null); if (!previewing()) remove() }
        }
    }

    override fun onServiceConnected() {
        self = this
        dm = getSystemService(DisplayManager::class.java)
        dm?.registerDisplayListener(displays, main)
        val f = IntentFilter().apply { addAction(Intent.ACTION_SCREEN_OFF); addAction(Intent.ACTION_SCREEN_ON); addAction(Intent.ACTION_USER_PRESENT) }
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(screen, f, RECEIVER_NOT_EXPORTED) else registerReceiver(screen, f)
    }
    // an app or the lock screen opening a window: the phone is in use, so the picture goes
    private var stoppedWith = 0
    override fun onKeyEvent(event: android.view.KeyEvent): Boolean {
        val key = event.keyCode
        if (key != android.view.KeyEvent.KEYCODE_VOLUME_UP && key != android.view.KeyEvent.KEYCODE_VOLUME_DOWN) return false
        if (event.action == android.view.KeyEvent.ACTION_UP && stoppedWith == key) { stoppedWith = 0; return true }
        if (event.action != android.view.KeyEvent.ACTION_DOWN) return false
        if (event.repeatCount > 0) return stoppedWith == key
        if (!Glucose.highSoundActive(this) || !Glucose.prefs(this).getBoolean("keyStop", true)) return false
        stoppedWith = key
        Glucose.stopHigh(this)
        return true
    }

    override fun onAccessibilityEvent(e: AccessibilityEvent?) { if (view != null && !allowed()) remove() }
    override fun onInterrupt() {}
    override fun onDestroy() {
        self = null; guardH.removeCallbacksAndMessages(null); remove()
        try { dm?.unregisterDisplayListener(displays) } catch (_: Exception) {}
        try { unregisterReceiver(screen) } catch (_: Exception) {}
        super.onDestroy()
    }

    fun dozing(): Boolean {
        val s = dm?.getDisplay(Display.DEFAULT_DISPLAY)?.state ?: return false
        return s == Display.STATE_DOZE || s == Display.STATE_DOZE_SUSPEND
    }
    private fun later() { main.removeCallbacksAndMessages(null); main.postDelayed({ if (allowed()) show() }, 1000) }
    private fun wanted() = Glucose.on(this) && Glucose.prefs(this).contains("last") && Glucose.prefs(this).getBoolean("aod", true)
    private fun redraw() { if (view != null) { if (wanted() && allowed()) show(force = true, move = false) else remove() } }

    fun show(force: Boolean = false, move: Boolean = true) {
        if (!force && !allowed()) return
        if (!wanted()) { remove(); return }
        val bmp = picture(this) ?: return
        val wm = getSystemService(WindowManager::class.java)
        val w = resources.displayMetrics.widthPixels; val h = resources.displayMetrics.heightPixels
        if (move && Glucose.prefs(this).getBoolean("aodShift", true)) { if (kotlin.math.abs(shift) >= 12) step = -step; shift += step }
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = max(0, (w - bmp.width) / 2 + shift)
            y = max(0, ((h - bmp.height) * Glucose.prefs(this@GlucoAod).getInt("aodY", 62) / 100) + shift)
        }
        try {
            val v = view
            if (v == null) { view = ImageView(this).apply { setImageBitmap(bmp) }; wm.addView(view, lp) }
            else { v.setImageBitmap(bmp); wm.updateViewLayout(v, lp) }
            guardH.removeCallbacks(guard); guardH.postDelayed(guard, 2000)
        } catch (_: Exception) { view = null }
    }

    fun remove() {
        val v = view ?: return; view = null
        try { getSystemService(WindowManager::class.java).removeView(v) } catch (_: Exception) {}
    }
}
