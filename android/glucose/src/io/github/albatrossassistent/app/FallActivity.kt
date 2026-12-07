package io.github.albatrossassistent.app

import android.app.Activity
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

// "Falling quickly": a calm blue page over the lock screen when the screen was off (Glucose.fallAlert). Not an alarm: no sound,
// OK closes it, and it goes away by itself after a minute.
class FallActivity : Activity() {
    private val h = android.os.Handler(android.os.Looper.getMainLooper())

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true) }
        else @Suppress("DEPRECATION") window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        val v = intent.getIntExtra("v", 0); val r = intent.getDoubleExtra("r", 0.0); val test = intent.getBooleanExtra("test", false)
        val dp = { n: Int -> TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, n.toFloat(), resources.displayMetrics).toInt() }
        val blue = Color.parseColor("#1565C0")
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(28), dp(28), dp(28), dp(28)); setBackgroundColor(blue) }
        fun text(s: String, size: Float, bold: Boolean = false) = TextView(this).apply {
            this.text = s; textSize = size; setTextColor(Color.WHITE); gravity = Gravity.CENTER; if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD); setPadding(0, dp(6), 0, dp(6))
        }
        box.addView(text(if (test) "Test: falling quickly" else "Falling quickly", 30f, true))
        box.addView(text(if (v > 0) "${Glucose.fmt(this, v)} ${GlucoseLive.trend(Glucose.readings(this))}".trim() else "—", 64f, true))
        box.addView(text(Glucose.unitName(this), 16f))
        box.addView(text("Down about ${Glucose.rateText(this, r)} a minute.", 20f))
        Glucose.eatText(this, v).takeIf { it.isNotEmpty() }?.let { box.addView(text(it, 20f, true)) }
        val ok = Button(this).apply {
            text = "OK"; textSize = 24f; setTextColor(blue); isAllCaps = false
            background = GradientDrawable().apply { setColor(Color.WHITE); cornerRadius = dp(40).toFloat() }
            setPadding(dp(24), dp(16), dp(24), dp(16))
            setOnClickListener { finish() }
        }
        box.addView(ok, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(32) })
        box.addView(text("A heads-up, not an alarm. Keep CamAPS FX's own alerts on.", 14f))
        setContentView(box)
        h.postDelayed({ finish() }, 60_000)
    }
    override fun onDestroy() { h.removeCallbacksAndMessages(null); super.onDestroy() }
}
