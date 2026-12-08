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
import android.view.KeyEvent
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

// The full-screen "Stop alarm" of the diabetes alarm: over the lock screen, the screen turns on. Stop is quiet for an hour.
// The low alarm (under 70 for an hour) blinks: the page flashes between bright red and dark red until it is stopped.
open class AlarmActivity : Activity() {
    companion object { const val CLOSE = "io.github.albatrossassistent.app.ALARM_CLOSE" }
    private val closer = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { if (i.action == Glucose.ALARM_UPDATE) showValue() else finish() } }
    private var sugarShortcut = false
    private val silent get() = this is SilentActivity
    private var test = false
    private fun stopNow() { if (test) sendBroadcast(Intent(this, GlucoseReceiver::class.java).setAction("testdone")) else Glucose.stop(this); finish() }
    private fun keyStop() = Glucose.prefs(this).getBoolean("keyStop", true)
    private val power = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { if (!silent && keyStop() && !isFinishing) stopNow() } }
    override fun onKeyDown(code: Int, e: KeyEvent): Boolean {
        if (keyStop() && (code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN)) {
            if (e.repeatCount == 0 && !isFinishing) {
                if (code == KeyEvent.KEYCODE_VOLUME_DOWN && sugarShortcut && !test && Glucose.alarming(this) &&
                    Glucose.low(this) && Glucose.ownNow(this) == null) {
                    Glucose.prefs(this).edit().putLong("sugarEatenAt", System.currentTimeMillis()).apply()
                }
                stopNow()
            }
            return true
        }
        return super.onKeyDown(code, e)
    }
    private var value: TextView? = null; private var ago: TextView? = null
    // the newest sugar level, big, with unit and arrow, and how old it is (updated with every reading while it rings)
    private fun showValue() {
        val t = Glucose.nowText(this); value?.text = t.ifEmpty { "No reading yet" }
        val at = Glucose.prefs(this).getLong("lastAt", 0); val m = (System.currentTimeMillis() - at) / 60000
        ago?.text = if (at <= 0) "" else if (m < 1) "just now" else if (m < 60) "$m min ago" else "${m / 60} h ${m % 60} min ago"
    }

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        if (silent && !Glucose.silentAlarmActive(this)) { finish(); return }
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(!silent) }
        else @Suppress("DEPRECATION") window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or (if (silent) 0 else WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON))
        if (!silent) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        test = intent.getBooleanExtra("test", false)
        val low = intent.getBooleanExtra("low", false) || (!test && Glucose.low(this))
        val p = Glucose.prefs(this)
        val dp = { n: Int -> TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, n.toFloat(), resources.displayMetrics).toInt() }
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(28), dp(28), dp(28), dp(28)); setBackgroundColor(Color.parseColor("#B3261E")) }
        fun text(s: String, size: Float, bold: Boolean = false) = TextView(this).apply {
            this.text = s; textSize = size; setTextColor(Color.WHITE); gravity = Gravity.CENTER; if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD); setPadding(0, dp(6), 0, dp(6))
        }
        val since = p.getLong("alarmSince", 0); val u = Glucose.unitName(this); val nd = !test && Glucose.nodata(this); val own = if (test || nd) null else Glucose.ownNow(this)
        when (if (silent) null else own?.screen) {
            "blue" -> box.setBackgroundColor(Color.rgb(21, 71, 126))
            "dark" -> box.setBackgroundColor(Color.rgb(28, 29, 33))
        }
        sugarShortcut = low && own == null && !nd
        box.addView(text(if (own != null) own.name else if (!test && Glucose.falling(this)) "Falling quickly" else if (test) (if (low) "Test: low alarm" else "Test alarm") else if (nd) "No sensor reading" else if (low) "Glucose LOW" else "Glucose high", 30f, true))
        value = text("", 64f, true).also { box.addView(it) }
        ago = text("", 16f).also { box.addView(it) }
        showValue()
        if (nd) box.addView(text("The last reading from CamAPS FX (above) is over ${Glucose.dur(Glucose.NODATA_MIN)} old. Check the sensor, its connection and CamAPS FX.", 18f))
        else if (!test) {
            if (own != null) {
                box.addView(text(Glucose.ownText(this, own), 18f))
                if (own.message.isNotEmpty()) box.addView(text(own.message, 20f, true))
            }
            else if (Glucose.falling(this)) box.addView(text("Dropping at least ${Glucose.rateText(this, Glucose.fallRate(this).toDouble())} per minute", 18f))
            else if (since > 0) { val m = (System.currentTimeMillis() - since) / 60000
                box.addView(text(if (low && Glucose.urgent(this)) "under ${Glucose.fmt(this, Glucose.URGENT)} $u: urgent low. Eat or drink something sugary now" else if (low) "under ${Glucose.fmt(this, Glucose.UNDER)} $u for ${m / 60} h ${m % 60} min: eat or drink something sugary" else "above ${Glucose.fmt(this, Glucose.HIGH)} $u for ${m / 60} h ${m % 60} min, not coming down", 18f)) }
            if (low) Glucose.eatText(this, p.getInt("last", p.getInt("alarmV", 0))).takeIf { it.isNotEmpty() }?.let { box.addView(text(it, 20f, true)) }
        } else box.addView(text(if (silent) "Vibration only" else "This is how the diabetes alarm looks and sounds.", 18f))
        val stop = Button(this).apply {
            text = "Stop alarm"; textSize = 26f; setTextColor(Color.parseColor("#B3261E")); isAllCaps = false
            background = GradientDrawable().apply { setColor(Color.WHITE); cornerRadius = dp(40).toFloat() }
            setPadding(dp(24), dp(20), dp(24), dp(20))
            setOnClickListener { stopNow() }
        }
        box.addView(stop, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(36) })
        if (keyStop()) box.addView(text(if (sugarShortcut) "Volume up to dismiss\nVolume down to confirm sugar eaten" else "Press either volume button to dismiss", 16f, true))
        if (!test) box.addView(text("Quiet for ${if (low && Glucose.urgent(this)) Glucose.URGENT_QUIET_MIN else Glucose.QUIET_MIN} minutes after Stop. A backup only: keep CamAPS FX's own alerts on.", 14f))
        val open = Button(this).apply {
            text = "Open Albatross"; isAllCaps = false; setTextColor(Color.WHITE); setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener {
                val km = getSystemService(KeyguardManager::class.java)
                val go = { startActivity(GlucoseHost.openIntent(this@AlarmActivity).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); finish() }
                if (km.isKeyguardLocked) km.requestDismissKeyguard(this@AlarmActivity, object : KeyguardManager.KeyguardDismissCallback() { override fun onDismissSucceeded() { go() } }) else go()
            }
        }
        box.addView(open)
        setContentView(android.widget.ScrollView(this).apply { isFillViewport = true; addView(box) })
        if (!silent && low && (own == null || own.screen == "standard")) {
            // blinking red: bright and dark every half second, until Stop (a plain timer: it blinks even with animations off)
            val colors = intArrayOf(Color.parseColor("#FF1744"), Color.parseColor("#5C0011")); var i = 0
            val tick = object : Runnable { override fun run() { box.setBackgroundColor(colors[i++ % 2]); blinker.postDelayed(this, 500) } }
            blinker.post(tick)
        }
        val f = IntentFilter(CLOSE).apply { addAction(Glucose.ALARM_UPDATE) }
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(closer, f, Context.RECEIVER_NOT_EXPORTED)
        else @Suppress("UnspecifiedRegisterReceiverFlag") registerReceiver(closer, f)
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(power, IntentFilter(Intent.ACTION_SCREEN_OFF), Context.RECEIVER_NOT_EXPORTED)
        else @Suppress("UnspecifiedRegisterReceiverFlag") registerReceiver(power, IntentFilter(Intent.ACTION_SCREEN_OFF))
        blinker.postDelayed(object : Runnable { override fun run() { showValue(); blinker.postDelayed(this, 30_000) } }, 30_000)    // keeps "x min ago" current
    }
    private val blinker = android.os.Handler(android.os.Looper.getMainLooper())
    override fun onDestroy() { blinker.removeCallbacksAndMessages(null); try { unregisterReceiver(closer) } catch (_: Exception) {}; try { unregisterReceiver(power) } catch (_: Exception) {}; super.onDestroy() }
}
