package io.github.albatrossassistent.app

import android.app.Activity
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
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

// The full-screen "Stop alarm" of the diabetes alarm: over the lock screen, the screen turns on. Stop is quiet for an hour.
// The low alarm (under 70 for an hour) blinks: the page flashes between bright red and dark red until it is stopped.
class AlarmActivity : Activity() {
    companion object { const val CLOSE = "io.github.albatrossassistent.app.ALARM_CLOSE" }
    private val closer = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { finish() } }

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true) }
        else @Suppress("DEPRECATION") window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val test = intent.getBooleanExtra("test", false)
        val low = intent.getBooleanExtra("low", false) || (!test && Glucose.low(this))
        val p = Glucose.prefs(this)
        val dp = { n: Int -> TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, n.toFloat(), resources.displayMetrics).toInt() }
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(28), dp(28), dp(28), dp(28)); setBackgroundColor(Color.parseColor("#B3261E")) }
        fun text(s: String, size: Float, bold: Boolean = false) = TextView(this).apply {
            this.text = s; textSize = size; setTextColor(Color.WHITE); gravity = Gravity.CENTER; if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD); setPadding(0, dp(6), 0, dp(6))
        }
        val v = p.getInt("last", p.getInt("alarmV", 0)); val since = p.getLong("alarmSince", 0)
        box.addView(text(if (test) (if (low) "Test: low alarm" else "Test alarm") else if (low) "Glucose LOW" else "Glucose high", 30f, true))
        if (!test) {
            box.addView(text("$v mg/dL", 64f, true))
            if (since > 0) { val m = (System.currentTimeMillis() - since) / 60000
                box.addView(text(if (low && Glucose.urgent(this)) "under ${Glucose.URGENT}: urgent low. Eat or drink something sugary now" else if (low) "under ${Glucose.UNDER} for ${m / 60} h ${m % 60} min: eat or drink something sugary" else "above ${Glucose.HIGH} for ${m / 60} h ${m % 60} min, not coming down", 18f)) }
        } else box.addView(text("This is how the diabetes alarm looks and sounds.", 18f))
        val stop = Button(this).apply {
            text = "Stop alarm"; textSize = 26f; setTextColor(Color.parseColor("#B3261E")); isAllCaps = false
            background = GradientDrawable().apply { setColor(Color.WHITE); cornerRadius = dp(40).toFloat() }
            setPadding(dp(24), dp(20), dp(24), dp(20))
            setOnClickListener { if (test) sendBroadcast(Intent(this@AlarmActivity, GlucoseReceiver::class.java).setAction("testdone")) else Glucose.stop(this@AlarmActivity); finish() }
        }
        box.addView(stop, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(36) })
        if (!test) box.addView(text("Quiet for ${if (low && Glucose.urgent(this)) Glucose.URGENT_QUIET_MIN else Glucose.QUIET_MIN} minutes after Stop. A backup only: keep CamAPS FX's own alerts on.", 14f))
        val open = Button(this).apply {
            text = "Open Albatross"; isAllCaps = false; setTextColor(Color.WHITE); setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener {
                val km = getSystemService(KeyguardManager::class.java)
                val go = { startActivity(Intent(this@AlarmActivity, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); finish() }
                if (km.isKeyguardLocked) km.requestDismissKeyguard(this@AlarmActivity, object : KeyguardManager.KeyguardDismissCallback() { override fun onDismissSucceeded() { go() } }) else go()
            }
        }
        box.addView(open)
        setContentView(box)
        if (low) {
            // blinking red: bright and dark every half second, until Stop (a plain timer: it blinks even with animations off)
            val colors = intArrayOf(Color.parseColor("#FF1744"), Color.parseColor("#5C0011")); var i = 0
            val tick = object : Runnable { override fun run() { box.setBackgroundColor(colors[i++ % 2]); blinker.postDelayed(this, 500) } }
            blinker.post(tick)
        }
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(closer, IntentFilter(CLOSE), Context.RECEIVER_NOT_EXPORTED)
        else @Suppress("UnspecifiedRegisterReceiverFlag") registerReceiver(closer, IntentFilter(CLOSE))
    }
    private val blinker = android.os.Handler(android.os.Looper.getMainLooper())
    override fun onDestroy() { blinker.removeCallbacksAndMessages(null); try { unregisterReceiver(closer) } catch (_: Exception) {}; super.onDestroy() }
}
