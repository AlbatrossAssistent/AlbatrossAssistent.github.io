package io.github.albatrossassistent.shortcuts

import android.animation.ArgbEvaluator
import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.SystemClock
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.animation.OvershootInterpolator
import android.widget.Chronometer
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.abs

/** what a floating chip shows. progress: 0 to 100, below 0: it is at work and nobody knows how long */
class Chip(val text: String, val sub: String = "", val icon: String = "", val color: String = "", val skin: String = "solid", val progress: Double? = null, val clock: String = "none", val secs: Double = 0.0,
           val buttons: List<Pair<String, String>> = emptyList(), val tap: String = "", val vars: Map<String, String> = emptyMap(), val fx: String = "")

/** The chip over other apps: picture with a ring, text, clock; it can be pushed around, opened and held to close. */
@SuppressLint("ViewConstructor", "ClickableViewAccessibility")
class Pill(c: Context, private val id: String, private val slot: Int, private val gone: () -> Unit) : LinearLayout(c) {
    private fun dp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics).toInt()
    private class Ring(c: Context) : View(c) { var part: Double? = null; var tone = Color.WHITE; private val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND }
        override fun onDraw(k: Canvas) { val f = part ?: return; val w = width * .1f; p.strokeWidth = w; p.color = tone; p.alpha = 60; k.drawArc(w, w, width - w, height - w, 0f, 360f, false, p); p.alpha = 255; k.drawArc(w, w, width - w, height - w, -90f, if (f < 0) 90f else (f.coerceIn(0.0, 100.0) * 3.6).toFloat(), false, p) } }
    private val ring = Ring(c); private val icon = TextView(c); private val main = TextView(c); private val clock = Chronometer(c); private val sub = TextView(c); private val row = LinearLayout(c); private val more = LinearLayout(c); private val head = FrameLayout(c)
    private val shape = GradientDrawable(); private var now = 0; private var at: Chip? = null; private var turn: ObjectAnimator? = null; private var beat: ObjectAnimator? = null; private var wide = false; private var shown = 0.0; private var began = ""
    private val wm = c.getSystemService(WindowManager::class.java)
    private val lp = WindowManager.LayoutParams(-2, -2, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT).apply { gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL; val was = Engine.prefs().getString("pill:$id", null)?.split(","); x = was?.getOrNull(0)?.toIntOrNull() ?: 0; y = was?.getOrNull(1)?.toIntOrNull() ?: dp(6f + 40f * slot) }
    init {
        orientation = VERTICAL; background = shape; setPadding(dp(8f), dp(5f), dp(12f), dp(5f)); val line = LinearLayout(c).apply { gravity = Gravity.CENTER_VERTICAL }
        icon.gravity = Gravity.CENTER; icon.textSize = 12f; head.addView(ring, FrameLayout.LayoutParams(-1, -1)); head.addView(icon, FrameLayout.LayoutParams(-1, -1)); line.addView(head, LayoutParams(dp(25f), dp(25f)).apply { marginEnd = dp(7f) })
        for (t in listOf(main, clock, sub)) { t.textSize = 13f; t.maxLines = 1; t.includeFontPadding = false }; main.typeface = android.graphics.Typeface.DEFAULT_BOLD; main.minHeight = dp(25f); main.gravity = Gravity.CENTER_VERTICAL; clock.setPadding(dp(8f), 0, 0, 0); line.addView(main); line.addView(clock); addView(line)
        more.orientation = VERTICAL; sub.maxLines = 6; sub.maxWidth = dp(260f); more.addView(sub, LayoutParams(-2, -2).apply { topMargin = dp(4f) }); more.addView(row, LayoutParams(-2, -2).apply { topMargin = dp(6f) }); more.visibility = GONE; addView(more)
        var x0 = 0f; var y0 = 0f; var px = 0; var py = 0; var moved = false; val hold = Runnable { if (!moved) { moved = true; performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS); gone() } }
        setOnTouchListener { _, e -> when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> { x0 = e.rawX; y0 = e.rawY; px = lp.x; py = lp.y; moved = false; animate().scaleX(.95f).scaleY(.95f).setDuration(90).start(); postDelayed(hold, 650) }
            MotionEvent.ACTION_MOVE -> if (moved || abs(e.rawX - x0) + abs(e.rawY - y0) > dp(10f)) { if (!moved) { moved = true; removeCallbacks(hold) }; lp.x = px + (e.rawX - x0).toInt(); lp.y = (py + (e.rawY - y0).toInt()).coerceAtLeast(0); if (isAttachedToWindow) wm.updateViewLayout(this, lp) }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> { removeCallbacks(hold); animate().scaleX(1f).scaleY(1f).setDuration(160).start(); if (moved) Engine.prefs().edit().putString("pill:$id", "${lp.x},${lp.y}").apply() else if (e.actionMasked == MotionEvent.ACTION_UP) performClick() } }; true }
    }
    override fun performClick(): Boolean { super.performClick(); val s = at ?: return true; if (s.sub.isNotEmpty() || s.buttons.isNotEmpty()) { wide = !wide; more.visibility = if (wide) VISIBLE else GONE; if (wide) { more.alpha = 0f; more.animate().alpha(1f).setDuration(220).start() } } else if (s.tap.isNotEmpty()) Engine.start(s.tap, "chip", s.vars) else gone(); return true }
    fun show(s: Chip) {
        val first = at == null; val was = at; at = s; val c = runCatching { Color.parseColor(s.color) }.getOrDefault(Color.rgb(28, 29, 33)); if (first) { now = c; dress(c) } else if (c != now || was?.skin != s.skin) ValueAnimator.ofObject(ArgbEvaluator(), now, c).apply { duration = 350; addUpdateListener { now = it.animatedValue as Int; dress(now) } }.start()
        if (!first && was?.text != s.text) main.animate().alpha(.2f).setDuration(110).withEndAction { main.text = s.text.take(40); main.animate().alpha(1f).setDuration(160).start() }.start() else main.text = s.text.take(40)
        icon.text = s.icon; head.visibility = if (s.icon.isEmpty() && s.progress == null) GONE else VISIBLE; sub.text = s.sub.take(300); sub.visibility = if (s.sub.isEmpty()) GONE else VISIBLE
        val p = s.progress; turn?.cancel(); turn = null; ring.rotation = 0f; if (p != null && p >= 0) { ValueAnimator.ofFloat(shown.toFloat(), p.toFloat()).apply { duration = 500; addUpdateListener { shown = (it.animatedValue as Float).toDouble(); ring.part = shown; ring.invalidate() } }.start() } else { ring.part = p; ring.invalidate(); if (p != null) turn = ObjectAnimator.ofFloat(ring, "rotation", 0f, 360f).apply { duration = 900; repeatCount = ValueAnimator.INFINITE; interpolator = android.view.animation.LinearInterpolator(); start() } }
        val key = s.clock + s.secs; if (key != began) { began = key; val base = SystemClock.elapsedRealtime(); clock.stop(); if (s.clock == "up" || s.clock == "down" && s.secs > 0) { clock.visibility = VISIBLE; clock.isCountDown = s.clock == "down"; clock.base = if (s.clock == "down") base + (s.secs * 1000).toLong() else base; clock.start() } else clock.visibility = GONE }
        row.removeAllViews(); for ((t, f) in s.buttons.take(3)) row.addView(TextView(context).apply { text = t.take(24); textSize = 13f; setTextColor(main.currentTextColor); setPadding(dp(12f), dp(9f), dp(12f), dp(9f)); background = GradientDrawable().apply { cornerRadius = dp(14f).toFloat(); setColor(0x33888888) }; setOnClickListener { if (f.isNotEmpty()) Engine.start(f, "chip", s.vars) else gone() } }, LayoutParams(-2, -2).apply { marginEnd = dp(6f) })
        if (was?.fx != s.fx) { beat?.cancel(); beat = null; alpha = 1f; main.scaleX = 1f; if (s.fx == "pulse" || s.fx == "blink") beat = ObjectAnimator.ofFloat(this, "alpha", 1f, if (s.fx == "blink") .25f else .7f).apply { duration = if (s.fx == "blink") 550 else 900; repeatCount = ValueAnimator.INFINITE; repeatMode = ValueAnimator.REVERSE; startDelay = 400; start() } }
        contentDescription = (s.text + " " + s.sub).trim()
        if (first) { wm.addView(this, lp); scaleX = .5f; scaleY = .5f; alpha = 0f; translationY = -dp(16f).toFloat(); animate().scaleX(1f).scaleY(1f).alpha(1f).translationY(0f).setDuration(340).setInterpolator(OvershootInterpolator(1.4f)).start() }
    }
    private fun dress(c: Int) { val dark = resources.configuration.uiMode and 48 == 32; val see = s().let { it == "outline" || it == "soft" || it == "glass" || it == "glow" }; val ink = if (see) (if (dark) Color.WHITE else Color.rgb(17, 17, 17)) else if (Color.luminance(c) > .4f) Color.rgb(17, 17, 17) else Color.WHITE; val base = if (dark) Color.rgb(24, 25, 29) else Color.WHITE
        shape.cornerRadius = dp(19f).toFloat(); when (s()) { "outline" -> { shape.setColor(base); shape.setStroke(dp(2f), c) }; "soft" -> { shape.setColor(ArgbEvaluator().evaluate(.22f, base, c) as Int); shape.setStroke(0, 0) }; "glass" -> { shape.setColor(base and 0xFFFFFF or (0xB0 shl 24)); shape.setStroke(dp(1f), 0x66FFFFFF) }; "glow" -> { shape.setColor(base); shape.setStroke(dp(2f), c) }; else -> { shape.setColor(c); shape.setStroke(1, 0x44888888) } }
        elevation = if (s() == "glow") dp(8f).toFloat() else dp(3f).toFloat(); if (android.os.Build.VERSION.SDK_INT >= 28) { outlineSpotShadowColor = if (s() == "glow") c else Color.BLACK }; for (t in listOf(main, clock, sub)) t.setTextColor(ink); ring.tone = if (see) c else ink; ring.invalidate() }
    private fun s() = at?.skin ?: "solid"
    fun leave() { turn?.cancel(); beat?.cancel(); isEnabled = false; animate().scaleX(.6f).scaleY(.6f).alpha(0f).translationY(-dp(12f).toFloat()).setDuration(190).withEndAction { runCatching { wm.removeView(this) } }.start(); postDelayed({ if (isAttachedToWindow) runCatching { wm.removeView(this) } }, 600) }
}
