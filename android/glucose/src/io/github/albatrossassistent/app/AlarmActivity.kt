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
    private var preview = false
    private fun stopNow() { if (preview) { finish(); return }; if (test) sendBroadcast(Intent(this, GlucoseReceiver::class.java).setAction("testdone")) else Glucose.stop(this); finish() }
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
        preview = intent.getBooleanExtra("preview", false)
        if (silent && !preview && !Glucose.silentAlarmActive(this)) { finish(); return }
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(!silent) }
        else @Suppress("DEPRECATION") window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or (if (silent) 0 else WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON))
        if (!silent) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        test = intent.getBooleanExtra("test", false) || preview
        val low = intent.getBooleanExtra("low", false) || (!test && Glucose.low(this))
        val p = Glucose.prefs(this)
        val dp = { n: Int -> TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, n.toFloat(), resources.displayMetrics).toInt() }
        // the design made in Gluco for this alarm (or the one being previewed); anything not set stays as it always was
        val key = intent.getStringExtra("key") ?: if (test) (if (low) "low" else "high") else Glucose.ringingKey(this)
        val look = (if (preview) intent.getStringExtra("look")?.let { runCatching { org.json.JSONObject(it) }.getOrNull() } else null) ?: Glucose.look(this, key) ?: org.json.JSONObject()
        fun col(k: String, def: String) = runCatching { Color.parseColor(look.optString(k).ifEmpty { def }) }.getOrDefault(Color.parseColor(def))
        fun show(k: String) = look.optBoolean(k, true)
        val fg = col("fg", "#FFFFFF")
        val face = when (look.optString("font")) {
            "serif" -> android.graphics.Typeface.SERIF; "mono" -> android.graphics.Typeface.MONOSPACE
            "condensed" -> android.graphics.Typeface.create("sans-serif-condensed", android.graphics.Typeface.NORMAL)
            "black" -> android.graphics.Typeface.create("sans-serif-black", android.graphics.Typeface.NORMAL)
            else -> android.graphics.Typeface.DEFAULT
        }
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(28), dp(28), dp(28), dp(28)); setBackgroundColor(Color.parseColor("#B3261E")) }
        fun text(s: String, size: Float, bold: Boolean = false) = TextView(this).apply {
            this.text = s; textSize = size; setTextColor(fg); gravity = Gravity.CENTER; typeface = face; if (bold) setTypeface(face, android.graphics.Typeface.BOLD); setPadding(0, dp(6), 0, dp(6))
        }
        if (look.optBoolean("bright", false)) window.attributes = window.attributes.apply { screenBrightness = 1f }
        if (look.optBoolean("showClock", false)) clock = text("", 22f).also { box.addView(it); it.text = android.text.format.DateFormat.getTimeFormat(this).format(java.util.Date()) }
        val since = p.getLong("alarmSince", 0); val u = Glucose.unitName(this); val nd = !test && Glucose.nodata(this)
        val own = if (preview) Glucose.owns(this).find { "custom_" + it.id == key } else if (test || nd) null else Glucose.ownNow(this)
        when (if (silent) null else own?.screen) {
            "blue" -> box.setBackgroundColor(Color.rgb(21, 71, 126))
            "dark" -> box.setBackgroundColor(Color.rgb(28, 29, 33))
        }
        if (look.has("bg")) box.setBackgroundColor(col("bg", "#B3261E"))
        sugarShortcut = low && own == null && !nd && !preview
        val names = mapOf("high" to "Glucose high", "low" to "Glucose LOW", "urgent" to "Urgent low", "nodata" to "No sensor reading", "fall" to "Falling quickly")
        val title = look.optString("title").ifEmpty { if (preview) own?.name ?: names[key] ?: "Alarm" else "" }
        val titleSize = when (look.optString("titleSize")) { "s" -> 22f; "l" -> 40f; else -> 30f }
        box.addView(text(title.ifEmpty { if (own != null) own.name else if (!test && Glucose.falling(this)) "Falling quickly" else if (test) (if (low) "Test: low alarm" else "Test alarm") else if (nd) "No sensor reading" else if (low) "Glucose LOW" else "Glucose high" }, titleSize, true))
        val big = when (look.optString("size")) { "s" -> 44f; "l" -> 84f; "xl" -> 110f; else -> 64f }
        value = text("", big, true).also { box.addView(it) }
        ago = text("", 16f).also { if (show("showAgo")) box.addView(it) }
        showValue()
        // the last two hours as a small line, with the low and high levels
        if (look.optBoolean("showGraph", false)) box.addView(MiniGraph(this, Glucose.readings(this), fg), LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(110)).apply { setMargins(0, dp(8), 0, dp(8)) })
        if (look.optBoolean("showForecast", false) && !nd) GlucoseHost.predict(this, 30)?.let { box.addView(text("In 30 min about ${Glucose.fmt(this, Math.round(it).toInt())} $u (forecast)", 17f)) }
        look.optString("message").takeIf { it.isNotEmpty() }?.let { box.addView(text(it, 22f, true)) }
        val ruleAt = box.childCount
        if (nd) box.addView(text("The last reading from CamAPS FX (above) is over ${Glucose.dur(Glucose.NODATA_MIN)} old. Check the sensor, its connection and CamAPS FX.", 18f))
        else if (!test) {
            if (own != null) {
                box.addView(text(Glucose.ownText(this, own), 18f))
                if (own.message.isNotEmpty()) box.addView(text(own.message, 20f, true))
            }
            else if (Glucose.falling(this)) box.addView(text("Dropping at least ${Glucose.rateText(this, Glucose.fallRate(this).toDouble())} per minute", 18f))
            else if (since > 0) { val m = (System.currentTimeMillis() - since) / 60000
                box.addView(text(if (low && Glucose.urgent(this)) "under ${Glucose.fmt(this, Glucose.URGENT)} $u: urgent low. Eat or drink something sugary now" else if (low) "under ${Glucose.fmt(this, Glucose.UNDER)} $u for ${m / 60} h ${m % 60} min: eat or drink something sugary" else "above ${Glucose.fmt(this, Glucose.HIGH)} $u for ${m / 60} h ${m % 60} min, not coming down", 18f)) }
            if (low && show("showEat")) Glucose.eatText(this, p.getInt("last", p.getInt("alarmV", 0))).takeIf { it.isNotEmpty() }?.let { box.addView(text(it, 20f, true)) }
        } else box.addView(text(if (preview) "Preview: this is how this alarm's screen looks." else if (silent) "Vibration only" else "This is how the diabetes alarm looks and sounds.", 18f))
        if (!show("showRule")) while (box.childCount > ruleAt) box.removeViewAt(ruleAt)
        val (btnText, btnPad) = when (look.optString("btnSize")) { "l" -> 32f to 30; "xl" -> 40f to 44; else -> 26f to 20 }
        val hold = look.optString("stopMode") == "hold"
        val stop = Button(this).apply {
            text = look.optString("stopText").ifEmpty { if (hold) "Hold to stop" else "Stop alarm" }; textSize = btnText; setTextColor(col("buttonText", "#B3261E")); isAllCaps = false; typeface = face
            background = GradientDrawable().apply { setColor(col("button", "#FFFFFF")); cornerRadius = dp(if (look.optString("btnShape") == "square") 8 else 40).toFloat() }
            setPadding(dp(24), dp(btnPad), dp(24), dp(btnPad))
            // "hold to stop": a tap alone does nothing, so it isn't stopped by accident
            if (hold) { setOnLongClickListener { stopNow(); true }; setOnClickListener { text = "Keep holding to stop" } }
            else setOnClickListener { stopNow() }
        }
        // the buttons of one's own (designed in Gluco): each with its text, colours and what a press does
        val mine = look.optJSONArray("buttons")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) } }.orEmpty()
        val ends = mine.any { it.optString("action") in listOf("stop", "snooze", "sugar", "camaps", "gluco") }
        if (look.optBoolean("showStop", true) || !ends) box.addView(stop, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(36) })
        mine.forEachIndexed { i, b ->
            val bfg = runCatching { Color.parseColor(b.optString("fg")) }.getOrDefault(fg)
            val bbg = runCatching { Color.parseColor(b.optString("bg")) }.getOrNull()
            box.addView(Button(this).apply {
                text = b.optString("text"); textSize = btnText * 0.8f; isAllCaps = false; typeface = face; setTextColor(bfg)
                background = GradientDrawable().apply { setColor(bbg ?: Color.TRANSPARENT); if (bbg == null) setStroke(dp(2), bfg); cornerRadius = dp(if (look.optString("btnShape") == "square") 8 else 40).toFloat() }
                setPadding(dp(20), dp(btnPad * 3 / 4), dp(20), dp(btnPad * 3 / 4))
                setOnClickListener { press(b, this) }
            }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(if (i == 0 && stop.parent == null) 36 else 12) })
        }
        // snooze buttons: stop, and this alarm stays quiet for that long
        look.optJSONArray("snooze")?.let { a -> if (a.length() > 0) {
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER }
            for (i in 0 until a.length()) { val m = a.optInt(i); if (m <= 0) continue
                row.addView(Button(this).apply {
                    text = if (m >= 60 && m % 60 == 0) "${m / 60} h" else "$m min"; textSize = 18f; isAllCaps = false; setTextColor(fg)
                    background = GradientDrawable().apply { setColor(Color.TRANSPARENT); setStroke(dp(2), fg); cornerRadius = dp(30).toFloat() }
                    setOnClickListener { if (preview || test) stopNow() else { Glucose.snooze(this@AlarmActivity, m); finish() } }
                }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { setMargins(dp(4), dp(12), dp(4), 0) })
            }
            box.addView(text("Quiet for", 14f)); box.addView(row)
        } }
        if (keyStop() && show("showHint")) box.addView(text(if (sugarShortcut) "Volume up to dismiss\nVolume down to confirm sugar eaten" else "Press either volume button to dismiss", 16f, true))
        if (!test && show("showHint")) box.addView(text("Quiet for ${if (low && Glucose.urgent(this)) Glucose.URGENT_QUIET_MIN else Glucose.QUIET_MIN} minutes after Stop. A backup only: keep CamAPS FX's own alerts on.", 14f))
        val open = Button(this).apply {
            text = "Open Albatross"; isAllCaps = false; setTextColor(Color.WHITE); setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener {
                val km = getSystemService(KeyguardManager::class.java)
                val go = { startActivity(GlucoseHost.openIntent(this@AlarmActivity).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); finish() }
                if (km.isKeyguardLocked) km.requestDismissKeyguard(this@AlarmActivity, object : KeyguardManager.KeyguardDismissCallback() { override fun onDismissSucceeded() { go() } }) else go()
            }
        }
        if (show("showOpen") && !preview) box.addView(open)
        setContentView(android.widget.ScrollView(this).apply { isFillViewport = true; addView(box) })
        val blink = look.optString("blink").ifEmpty { if (low && (own == null || own.screen == "standard")) "fast" else "none" }
        if ((!silent || preview) && blink != "none") {
            // blinking: between two colours until Stop (a plain timer: it blinks even with animations off). The low alarm's default:
            // bright and dark red every half second
            val a = if (look.has("bg")) col("bg", "#FF1744") else Color.parseColor("#FF1744")
            val b = if (look.has("bg2")) col("bg2", "#5C0011") else if (look.has("bg")) Color.BLACK else Color.parseColor("#5C0011")
            var i = 0
            val tick = object : Runnable { override fun run() {
                if (blink == "pulse") { val f = (kotlin.math.sin(i++ * 0.21) + 1) / 2; box.setBackgroundColor(android.graphics.Color.rgb(
                    (Color.red(a) * f + Color.red(b) * (1 - f)).toInt(), (Color.green(a) * f + Color.green(b) * (1 - f)).toInt(), (Color.blue(a) * f + Color.blue(b) * (1 - f)).toInt()))
                    blinker.postDelayed(this, 50) }
                else { box.setBackgroundColor(if (i++ % 2 == 0) a else b); blinker.postDelayed(this, if (blink == "slow") 1000 else 500) }
            } }
            blinker.post(tick)
        }
        // the camera's light flashes too (for someone who may not hear it): every half second until Stop
        if (look.optBoolean("torch", false) && (!silent || preview)) torch()
        val f = IntentFilter(CLOSE).apply { addAction(Glucose.ALARM_UPDATE) }
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(closer, f, Context.RECEIVER_NOT_EXPORTED)
        else @Suppress("UnspecifiedRegisterReceiverFlag") registerReceiver(closer, f)
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(power, IntentFilter(Intent.ACTION_SCREEN_OFF), Context.RECEIVER_NOT_EXPORTED)
        else @Suppress("UnspecifiedRegisterReceiverFlag") registerReceiver(power, IntentFilter(Intent.ACTION_SCREEN_OFF))
        blinker.postDelayed(object : Runnable { override fun run() { showValue(); clock?.text = android.text.format.DateFormat.getTimeFormat(this@AlarmActivity).format(java.util.Date()); blinker.postDelayed(this, 30_000) } }, 30_000)    // keeps "x min ago" current
    }
    // what an own button does. In a test or preview it only closes (nothing is stopped, snoozed or called for real).
    private fun press(b: org.json.JSONObject, view: Button) {
        if (preview || test) { if (b.optString("action") != "silence") stopNow() else view.text = "Sound off (test)"; return }
        when (b.optString("action")) {
            "stop" -> stopNow()
            "snooze" -> { Glucose.snooze(this, b.optInt("min", 30)); finish() }
            "silence" -> { Glucose.silence(this); view.text = "Sound off"; view.isEnabled = false }
            "sugar" -> { Glucose.prefs(this).edit().putLong("sugarEatenAt", System.currentTimeMillis()).apply(); stopNow() }
            "camaps" -> { val i = GlucoseHost.camapsIntent(this); Glucose.stop(this); unlockThen { i?.let { startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } } }
            "gluco" -> { Glucose.stop(this); unlockThen { startActivity(GlucoseHost.openIntent(this).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
            // the dialer with the number typed in (calling is one more tap there): the sound stops, the alarm stays
            "dial" -> { Glucose.silence(this); unlockThen(close = false) { startActivity(Intent(Intent.ACTION_DIAL, android.net.Uri.parse("tel:" + b.optString("number"))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
        }
    }
    private fun unlockThen(close: Boolean = true, go: () -> Unit) {
        val km = getSystemService(KeyguardManager::class.java)
        val run = { runCatching(go); if (close) finish() }
        if (km.isKeyguardLocked) km.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() { override fun onDismissSucceeded() { run() } }) else run()
    }
    private var clock: TextView? = null
    private val blinker = android.os.Handler(android.os.Looper.getMainLooper())
    private var torchId: String? = null
    private fun torch() {
        val cm = getSystemService(android.hardware.camera2.CameraManager::class.java) ?: return
        torchId = runCatching { cm.cameraIdList.firstOrNull { cm.getCameraCharacteristics(it).get(android.hardware.camera2.CameraCharacteristics.FLASH_INFO_AVAILABLE) == true } }.getOrNull() ?: return
        var on = false
        blinker.post(object : Runnable { override fun run() {
            on = !on; runCatching { cm.setTorchMode(torchId!!, on) }
            blinker.postDelayed(this, 500)
        } })
    }
    override fun onDestroy() {
        blinker.removeCallbacksAndMessages(null)
        torchId?.let { id -> runCatching { getSystemService(android.hardware.camera2.CameraManager::class.java).setTorchMode(id, false) } }
        try { unregisterReceiver(closer) } catch (_: Exception) {}; try { unregisterReceiver(power) } catch (_: Exception) {}; super.onDestroy()
    }
}

// the alarm screen's small graph: the last two hours, the low and high levels dashed, the newest reading as a dot
class MiniGraph(c: Context, private val pts: List<Pair<Long, Int>>, private val colour: Int) : android.view.View(c) {
    private val line = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply { color = colour; strokeWidth = resources.displayMetrics.density * 2.5f; style = android.graphics.Paint.Style.STROKE; strokeJoin = android.graphics.Paint.Join.ROUND }
    private val guide = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply { color = colour; alpha = 110; strokeWidth = resources.displayMetrics.density; style = android.graphics.Paint.Style.STROKE; pathEffect = android.graphics.DashPathEffect(floatArrayOf(10f, 10f), 0f) }
    private val dot = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply { color = colour }
    override fun onDraw(cv: android.graphics.Canvas) {
        val now = System.currentTimeMillis(); val from = now - 2 * 3_600_000L
        val l = pts.filter { it.first >= from }; if (l.size < 2) return
        val lo = minOf(l.minOf { it.second }, Glucose.UNDER) - 10; val hi = maxOf(l.maxOf { it.second }, Glucose.HIGH) + 10
        val w = width.toFloat(); val h = height.toFloat(); val pad = resources.displayMetrics.density * 6
        val x = { t: Long -> (t - from).toFloat() / (now - from) * w }; val y = { v: Int -> pad + (1 - (v - lo).toFloat() / (hi - lo)) * (h - 2 * pad) }
        for (lv in listOf(Glucose.UNDER, Glucose.HIGH)) cv.drawLine(0f, y(lv), w, y(lv), guide)
        val path = android.graphics.Path(); l.forEachIndexed { i, p -> if (i == 0) path.moveTo(x(p.first), y(p.second)) else path.lineTo(x(p.first), y(p.second)) }
        cv.drawPath(path, line); cv.drawCircle(x(l.last().first), y(l.last().second), resources.displayMetrics.density * 4.5f, dot)
    }
}
