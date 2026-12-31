package io.github.albatrossassistent.ski

import android.app.Activity
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.text.SpannableString
import android.text.Spanned
import android.text.TextUtils
import android.text.style.ForegroundColorSpan
import android.text.style.RelativeSizeSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * The glucose value from the Gluco app on this phone (it reads CamAPS FX), only to look at: this never changes a setting or an alarm.
 * Android lets only apps with the same signature in, and the value stays on the phone.
 */
object Sugar {
    private const val NEW = "io.github.albatrossassistent.glucoapp"; private const val OLD = "io.github.albatrossassistent.gluco"
    private const val PERM = "io.github.albatrossassistent.permission.GLUCO"
    private var got: Pair<Long, JSONObject?>? = null
    private fun pkg(c: Context) = listOf(NEW, OLD).firstOrNull { p -> runCatching { c.packageManager.getPackageInfo(p, 0) }.isSuccess }
    /** {text, unit, arrow, age (minutes), old, range: low, in or high}; null without Gluco or without any value */
    @Synchronized fun now(c: Context): JSONObject? {
        val t = System.currentTimeMillis(); got?.let { if (t - it.first in 0..20_000) return it.second }
        val p = pkg(c)
        val s = if (p == null || c.checkSelfPermission(PERM) != PackageManager.PERMISSION_GRANTED) null
            // "unstable": when Gluco stops at that moment (an update), Android doesn't close Ski and its recording with it
            else runCatching { c.contentResolver.acquireUnstableContentProviderClient(Uri.parse("content://$p.link"))?.use { q -> q.call("state", null, null) }?.getString("json")?.let { of(JSONObject(it), t) } }.getOrNull()
        got = t to s; return s
    }
    /** pure, for the tests. A value counts as old after 15 minutes (a new one comes every five) and isn't shown any more after an hour */
    fun of(s: JSONObject, now: Long): JSONObject? {
        val v = s.optInt("last", 0); val at = s.optLong("lastAt", 0L); if (v <= 0 || at <= 0) return null
        val mmol = s.optJSONObject("lock")?.optString("unit") == "mmol"; val age = ((now - at).coerceAtLeast(0) / 60_000).toInt(); val old = age >= 15
        return JSONObject().put("text", if (age >= 60) "" else if (mmol) String.format(Locale.ROOT, "%.1f", v / 18.0) else v.toString()).put("unit", if (mmol) "mmol/L" else "mg/dL").put("age", age).put("old", old)
            .put("arrow", if (old) "" else arrow(s.optJSONArray("readings"))).put("range", if (v < 70) "low" else if (v > 180) "high" else "in")
    }
    /** the same arrow as in Gluco (Trend.kt there): a straight line through the readings of the last 15 minutes, so one jumpy reading doesn't swing it */
    private fun arrow(l: JSONArray?): String {
        if (l == null || l.length() == 0) return ""
        val a = (0 until l.length()).map { l.getJSONArray(it).let { r -> r.getLong(0) to r.getDouble(1) } }; val z = a.last().first; val near = a.filter { z - it.first in 0L..930_000L }
        if (near.size < 2 || z - near.first().first < 285_000L) return ""
        val x = near.map { (it.first - z) / 60_000.0 }; val mx = x.average(); val my = near.map { it.second }.average(); val d = x.sumOf { (it - mx) * (it - mx) }; if (d <= 0) return ""
        val m = x.indices.sumOf { (x[it] - mx) * (near[it].second - my) } / d
        return if (m >= 2.5) "↑" else if (m >= 1) "↗" else if (m <= -2.5) "↓" else if (m <= -1) "↘" else "→"
    }
    fun ago(min: Int) = if (min < 1) "just now" else if (min < 60) "$min min ago" else "${min / 60} h ago"
}

/**
 * The day over the lock screen when the phone is taken out. Android has two doors for a page over the lock screen: a notification for the whole
 * screen, and, for apps that may show over others, opening it directly. Both can be shut, by a setting or by the maker of the phone, and nothing
 * says so: so every try is written down (log) with what came of it, health() lists what is missing, and when the page doesn't come, the
 * notification of the recording moves to a channel the lock screen shows (channel()) and carries the day.
 */
object Front {
    const val TEST = "fronttest"; private const val CH = "wake"; private const val NOTE = 5; private const val LOW = "recording"; private const val SEEN = "day"
    fun on(c: Context) = Days.prefs(c).getString("front", "") != "0"
    private fun nm(c: Context) = c.getSystemService(NotificationManager::class.java)
    /** Android 14 and newer can forbid it */
    fun allowed(c: Context) = Build.VERSION.SDK_INT < 34 || nm(c).canUseFullScreenIntent()
    fun over(c: Context) = Settings.canDrawOverlays(c)
    private fun wake(c: Context): NotificationChannel { nm(c).createNotificationChannel(NotificationChannel(CH, "When you take out the phone", NotificationManager.IMPORTANCE_HIGH).apply { description = "Opens your day over the lock screen, without a sound"; setSound(null, null); enableVibration(false); setShowBadge(false) }); return nm(c).getNotificationChannel(CH) }
    /** what keeps the page shut, the first one first: "" = nothing Android tells us about */
    fun missing(c: Context): String = if (over(c)) "" else if (!nm(c).areNotificationsEnabled()) "notes" else if (wake(c).importance < NotificationManager.IMPORTANCE_HIGH) "channel" else if (!allowed(c)) "full" else ""

    private val ui = Handler(Looper.getMainLooper())
    private fun active(c: Context) = Recorder.running || Recorder.testing
    /** the screen went on. The phone may lock a moment later than that */
    fun woke(c: Context) { if (!on(c) && !Recorder.testing || !active(c)) return; if (locked(c)) show(c) else ui.postDelayed({ if (locked(c)) show(c) else log(c, "The phone was not locked, or unlocked at once (fingerprint or face)", null) }, 500) }
    private fun locked(c: Context) = c.getSystemService(KeyguardManager::class.java).isKeyguardLocked
    private fun show(c: Context) {
        if (FrontActivity.seen) return log(c, "The page was still there and came up", true)
        val m = missing(c); if (m.isNotEmpty()) return log(c, WORDS[m]!!, false)
        val go = Intent(c, FrontActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION).putExtra("test", Recorder.testing)
        if (over(c)) { runCatching { c.startActivity(go) }; ui.postDelayed({ if (FrontActivity.seen) log(c, "The page opened", true) else if (locked(c) && nm(c).areNotificationsEnabled() && allowed(c)) note(c, go) else log(c, "Android didn't open the page", false) }, 1200) }
        else note(c, go)
    }
    /** a notification for the whole screen: Android opens its page over the lock screen, and it is gone again at once */
    private fun note(c: Context, go: Intent) {
        wake(c); val i = PendingIntent.getActivity(c, 9, go, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT); nm(c).cancel(NOTE)
        val e = runCatching { nm(c).notify(NOTE, Notification.Builder(c, CH).setSmallIcon(R.drawable.ic_stat).setContentTitle("Your day on skis").setContentText("Tap to see it").setContentIntent(i).setFullScreenIntent(i, true).setAutoCancel(true).setTimeoutAfter(6000).setVisibility(Notification.VISIBILITY_PUBLIC).setCategory(Notification.CATEGORY_WORKOUT).build()) }.exceptionOrNull()
        if (e != null) return log(c, "Android refused the notification: " + (e.message ?: ""), false)
        ui.postDelayed({ if (FrontActivity.seen) log(c, "The page opened", true) else if (!c.getSystemService(PowerManager::class.java).isInteractive) log(c, "The screen went off again before the page could open", null) else if (!locked(c)) log(c, "You unlocked the phone before the page could open", null)
            else log(c, "Android took the notification but didn't open the page" + if (dnd(c)) ". Do not disturb is on, which can hold it back" else "", false) }, 3000)
    }
    fun gone(c: Context) = nm(c).cancel(NOTE)
    private fun dnd(c: Context) = nm(c).currentInterruptionFilter.let { it != NotificationManager.INTERRUPTION_FILTER_ALL && it != NotificationManager.INTERRUPTION_FILTER_UNKNOWN }
    private val WORDS = mapOf("notes" to "Notifications are switched off for Moonbase Ski", "channel" to "The notification \"When you take out the phone\" is switched off or set to silent", "full" to "Android doesn't allow full screen notifications")

    // ---------- what came of it ----------
    /** ok: true = it opened, false = it didn't, null = there was nothing to open */
    fun log(c: Context, what: String, ok: Boolean?) {
        val p = Days.prefs(c); val o = JSONObject().put("at", System.currentTimeMillis()).put("what", what).put("ok", ok ?: JSONObject.NULL).put("test", Recorder.testing)
        val e = p.edit().putString("frontLog", o.toString()); if (ok != null) e.putBoolean("frontFails", !ok); e.apply()
    }
    /** the test runs and nothing was written down since it began */
    fun waiting(c: Context) = System.currentTimeMillis() - (runCatching { JSONObject(Days.prefs(c).getString("frontLog", "") ?: "").getLong("at") }.getOrDefault(0L)) > 95_000
    /** for the settings: what is allowed, what is missing, and the last try */
    fun health(c: Context): JSONObject = JSONObject().put("on", on(c)).put("notes", nm(c).areNotificationsEnabled()).put("channel", wake(c).importance >= NotificationManager.IMPORTANCE_HIGH).put("full", allowed(c)).put("over", over(c)).put("missing", missing(c))
        .put("secure", c.getSystemService(KeyguardManager::class.java).isDeviceSecure).put("dnd", dnd(c)).put("maker", Build.MANUFACTURER.lowercase()).put("testing", Recorder.testing).put("location", Recorder.allowed(c)).put("last", runCatching { JSONObject(Days.prefs(c).getString("frontLog", "") ?: "") }.getOrNull() ?: JSONObject.NULL)
    /** the settings page of Android that belongs to it */
    fun settings(a: Activity, what: String) {
        val own = Uri.parse("package:${a.packageName}"); val i = when (what) {
            "notes" -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, a.packageName)
            "channel" -> { wake(a); Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, a.packageName).putExtra(Settings.EXTRA_CHANNEL_ID, CH) }
            "full" -> if (Build.VERSION.SDK_INT >= 34) Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, own) else null
            "over" -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, own)
            "lock" -> Intent(Settings.ACTION_SECURITY_SETTINGS)
            else -> null }
        if (i == null || runCatching { a.startActivity(i) }.isFailure) runCatching { a.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, own)) }
    }

    // ---------- the day in the recording's notification ----------
    /** the quiet channel, or, when the page over the lock screen can't come, one the lock screen shows (without a sound too) */
    fun channel(c: Context): String {
        if (!on(c) || missing(c).isEmpty() && !Days.prefs(c).getBoolean("frontFails", false)) return LOW
        if (nm(c).getNotificationChannel(SEEN) == null) nm(c).createNotificationChannel(NotificationChannel(SEEN, "Your day on the lock screen", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "Used while recording when the page over the lock screen can't open"; setSound(null, null); enableVibration(false); setShowBadge(false); lockscreenVisibility = Notification.VISIBILITY_PUBLIC })
        return SEEN
    }
    private fun speed(b: JSONObject, k: String) = (b.optDouble(k, 0.0) * (if (b.optBoolean("mph")) 2.23694 else 3.6)).roundToInt()
    fun short(c: Context): String { val b = Link.board(c); val n = b.optInt("runs"); return "Top ${speed(b, "top")} ${if (b.optBoolean("mph")) "mph" else "km/h"}, $n ${if (n == 1) "run" else "runs"}" }
    /** changes when another slope is the last one */
    fun last(c: Context): String = Link.board(c).optJSONArray("slopes")?.optJSONObject(0)?.let { it.optString("title") + it.optString("from") } ?: ""
    fun lines(c: Context): String {
        val b = Link.board(c); val mph = b.optBoolean("mph"); val g = Sugar.now(c); fun far(m: Double) = String.format(Locale.US, "%.1f", m / (if (mph) 1609.34 else 1000.0)) + if (mph) " mi" else " km"
        return listOfNotNull("Average ${speed(b, "avg")} ${if (mph) "mph" else "km/h"}, length ${far(b.optDouble("skied", 0.0))}", b.optJSONArray("slopes")?.optJSONObject(0)?.let { r -> "Last slope: ${r.optString("title")}${r.optString("no").let { if (it.isEmpty() || r.optString("title").endsWith(" $it")) "" else " ($it)" }}, ${(r.optDouble("top", 0.0) * (if (mph) 2.23694 else 3.6)).roundToInt()} ${if (mph) "mph" else "km/h"}, ${far(r.optDouble("far", 0.0))}" },
            g?.takeIf { it.optString("text").isNotEmpty() }?.let { "Glucose ${it.optString("text")} ${it.optString("unit")} ${it.optString("arrow")}".trim() + ", " + Sugar.ago(it.optInt("age")) + if (it.optBoolean("old")) ", old. Look in CamAPS" else "" }).joinToString("\n")
    }
}

class FrontActivity : Activity() {
    companion object {
        /** on the screen now. Not "exists": a page left behind when the phone was unlocked must not keep the next one away */
        @Volatile var seen = false; private val work = Executors.newSingleThreadExecutor()
    }
    private val ui = Handler(Looper.getMainLooper())
    private lateinit var where: TextView; private lateinit var here: TextView; private lateinit var top: TextView
    private val vals = ArrayList<TextView>(); private lateinit var runs: LinearLayout; private lateinit var runsTitle: TextView
    private lateinit var sugar: LinearLayout; private lateinit var sugarV: TextView; private lateinit var sugarAge: TextView
    // the calm look (C:/Burrow/Design/RULES.md), light or dark as the phone is
    private val dark get() = resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK == android.content.res.Configuration.UI_MODE_NIGHT_YES
    private fun c(light: Long, night: Long) = (if (dark) night else light).toInt()
    private val bg get() = c(0xFFF2F2F7, 0xFF000000); private val group get() = c(0xFFFFFFFF, 0xFF1C1C1E); private val fg get() = c(0xFF000000, 0xFFFFFFFF); private val soft get() = c(0xFF6C6C70, 0xFF98989F)
    /** only opened from the settings, to see how it looks */
    private val test get() = intent.getBooleanExtra("test", false)

    private fun dp(v: Number) = (v.toFloat() * resources.displayMetrics.density).roundToInt()
    private fun text(size: Float, color: Int = fg, bold: Boolean = false) = TextView(this).apply {
        setTextSize(TypedValue.COMPLEX_UNIT_PX, size * resources.displayMetrics.density * resources.configuration.fontScale.coerceIn(.85f, 1.25f)); setTextColor(color); typeface = Typeface.create(if (bold) "sans-serif-medium" else "sans-serif", Typeface.NORMAL); fontFeatureSettings = "tnum"; includeFontPadding = false }
    private fun line(left: Int) = View(this).apply { setBackgroundColor(c(0x2E3C3C43, 0x99545458)); layoutParams = LinearLayout.LayoutParams(-1, maxOf(1, dp(.7f))).apply { marginStart = dp(left) } }
    /** a group: rows on white with round corners */
    private fun box(gap: Int) = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; background = GradientDrawable().apply { cornerRadius = dp(14).toFloat(); setColor(group) }; layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(gap) } }
    private fun row(g: LinearLayout, name: String): TextView {
        val r = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; minimumHeight = dp(46); setPadding(dp(16), dp(8), dp(16), dp(8)) }
        if (g.childCount > 0) g.addView(line(16)); r.addView(text(17f).apply { text = name }, LinearLayout.LayoutParams(0, -2, 1f)); val v = text(17f, soft); r.addView(v); g.addView(r); return v
    }
    private lateinit var page: LinearLayout

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        if (Build.VERSION.SDK_INT >= 27) setShowWhenLocked(true) else @Suppress("DEPRECATION") window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED)
        Front.gone(this)
        page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(30), dp(16), dp(20)); setBackgroundColor(bg)
            setOnClickListener { finish() }; contentDescription = "Your day on skis. Tap to close"
        }
        page.addView(text(34f).apply { text = "Today"; typeface = Typeface.create("sans-serif", Typeface.BOLD); letterSpacing = -.02f; setPadding(dp(4), 0, dp(4), 0) })
        where = text(16f, soft).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }; here = badge("", "", 22).apply { visibility = View.GONE }
        page.addView(LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; minimumHeight = dp(25); setPadding(dp(4), dp(3), dp(4), 0); addView(here); addView(where, LinearLayout.LayoutParams(0, -2, 1f)) })
        page.addView(text(16f, soft, true).apply { text = "Top speed"; setPadding(dp(4), dp(18), dp(4), 0) })
        top = text(92f, bold = true).apply { letterSpacing = -.045f; maxLines = 1; setPadding(dp(1), 0, 0, 0) }; page.addView(top)
        val g = box(8); for (n in listOf("Average", "Runs", "Length")) vals += row(g, n); page.addView(g)
        runsTitle = text(20f, bold = true).apply { text = "Last slopes"; setPadding(dp(4), dp(20), dp(4), 0) }; page.addView(runsTitle)
        runs = box(8); page.addView(runs)
        sugar = box(8).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; minimumHeight = dp(58); setPadding(dp(16), dp(8), dp(16), dp(8)); visibility = View.GONE }
        sugar.addView(LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; addView(text(17f).apply { text = "Glucose" }); sugarAge = text(14f, soft).apply { setPadding(0, dp(3), dp(8), 0) }; addView(sugarAge) }, LinearLayout.LayoutParams(0, -2, 1f))
        sugarV = text(17f, bold = true); sugar.addView(sugarV); page.addView(sugar)
        page.addView(View(this), LinearLayout.LayoutParams(-1, 0, 1f))
        page.addView(text(13f, soft).apply { text = "Tap to close"; gravity = Gravity.CENTER; setPadding(0, dp(14), 0, 0) }, LinearLayout.LayoutParams(-1, -2))
        setContentView(page)
        @Suppress("DEPRECATION") run { window.statusBarColor = bg; window.navigationBarColor = bg }
        if (Build.VERSION.SDK_INT >= 30) page.setOnApplyWindowInsetsListener { v, i -> val s = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()); v.setPadding(dp(16) + s.left, dp(14) + s.top, dp(16) + s.right, dp(14) + s.bottom); i }
        if (Build.VERSION.SDK_INT >= 30) window.insetsController?.setSystemBarsAppearance(if (dark) 0 else 24, 24)
    }
    override fun onNewIntent(i: Intent?) { super.onNewIntent(i); if (i != null) intent = i; Front.gone(this) }
    override fun onResume() { super.onResume(); seen = true; again.run() }
    override fun onPause() { ui.removeCallbacks(again); super.onPause() }
    /** the phone was unlocked and something else is in front: the page is done. With the screen off it stays, and is there at the next look */
    override fun onStop() { seen = false; super.onStop(); if (!isChangingConfigurations && !getSystemService(KeyguardManager::class.java).isKeyguardLocked && getSystemService(PowerManager::class.java).isInteractive) finish() }
    override fun onDestroy() { seen = false; super.onDestroy() }
    private val again = object : Runnable { override fun run() {
        if (!Recorder.running && !test) { finish(); return }
        val c = applicationContext; work.execute { val b = runCatching { Link.board(c) }.getOrNull(); val g = Sugar.now(c); ui.post { if (!isDestroyed && b != null) paint(b, g) } }
        ui.postDelayed(this, 2000)
    } }

    /** a slope's number in its colour */
    private fun badge(no: String, diff: String, size: Int) = text(size * .46f, Color.WHITE, true).apply { gravity = Gravity.CENTER; layoutParams = LinearLayout.LayoutParams(dp(size), dp(size)).apply { marginEnd = dp(if (size < 28) 8 else 12) }; mark(this, no, diff, size) }
    private fun mark(v: TextView, no: String, diff: String, size: Int) { v.text = if (no.length > 4) "" else no; v.setTextSize(TypedValue.COMPLEX_UNIT_PX, size * (if (no.length > 2) .36f else .46f) * resources.displayMetrics.density); v.background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(colour(diff)); if (dark) setStroke(dp(1), 0x66FFFFFF) } }
    /** a number with its unit, small, behind it */
    private fun unit(v: String, u: String, size: Float) = SpannableString("$v $u").apply { setSpan(RelativeSizeSpan(size), v.length, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE); setSpan(ForegroundColorSpan(soft), v.length, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE) }
    private fun paint(b: JSONObject, g: JSONObject?) {
        val mph = b.optBoolean("mph"); val su = if (mph) "mph" else "km/h"
        fun v(x: Double) = (x * (if (mph) 2.23694 else 3.6)).roundToInt().toString()
        fun far(m: Double) = String.format(Locale.US, "%.1f", m / (if (mph) 1609.34 else 1000.0))
        val fu = if (mph) "mi" else "km"
        where.text = b.optString("doing"); val now = b.optJSONObject("now")?.takeIf { it.optString("diff").isNotEmpty() || it.optString("no").isNotEmpty() }; here.visibility = if (now == null) View.GONE else View.VISIBLE; where.setTextColor(if (b.has("now")) fg else soft); if (now != null) mark(here, now.optString("no"), now.optString("diff"), 22); top.text = unit(v(b.optDouble("top", 0.0)), su, 22f / 92f)
        vals[0].text = unit(v(b.optDouble("avg", 0.0)), su, 1f); vals[1].text = b.optInt("runs").toString(); vals[2].text = unit(far(b.optDouble("skied", 0.0)), fu, 1f)
        val l = b.optJSONArray("slopes") ?: JSONArray(); val h = resources.configuration.screenHeightDp; val most = if (h < 680) 1 else if (h < 790) 2 else 3
        runs.removeAllViews(); runsTitle.visibility = if (l.length() == 0) View.GONE else View.VISIBLE
        for (k in 0 until minOf(most, l.length())) { val r = l.getJSONObject(k)
            if (k > 0) runs.addView(line(56))
            runs.addView(LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; minimumHeight = dp(52); setPadding(dp(16), dp(6), dp(16), dp(6))
                addView(badge(r.optString("no"), r.optString("diff"), 28))
                addView(LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; addView(text(17f).apply { text = r.optString("title"); maxLines = 1; ellipsize = TextUtils.TruncateAt.END }); addView(text(14f, soft).apply { text = "${SimpleDateFormat("HH:mm", Locale.US).format(Date((r.optDouble("from") * 1000).toLong()))}, ${far(r.optDouble("far", 0.0))} $fu"; setPadding(0, dp(2), 0, 0) }) }, LinearLayout.LayoutParams(0, -2, 1f))
                addView(text(17f, soft).apply { text = "${v(r.optDouble("top", 0.0))} $su" }) }) }
        runs.visibility = runsTitle.visibility
        sugar.visibility = if (g == null) View.GONE else View.VISIBLE
        if (g != null) {
            val old = g.optBoolean("old"); val t = g.optString("text"); sugarAge.text = if (t.isEmpty()) "No value for ${Sugar.ago(g.optInt("age")).removeSuffix(" ago")}. Look in CamAPS" else Sugar.ago(g.optInt("age")) + if (old) ", old. Look in CamAPS" else ""
            sugarV.text = if (t.isEmpty()) "–" else unit(t + (g.optString("arrow").let { if (it.isEmpty()) "" else " $it" }), g.optString("unit"), 1f)
            sugarV.setTextColor(if (old) soft else when (g.optString("range")) { "low" -> c(0xFFD70015, 0xFFFF6961); "high" -> c(0xFFB25000, 0xFFFFB340); else -> fg })
        }
    }
    private fun colour(d: String) = when (d) { "novice" -> 0xFF1F8547; "easy" -> 0xFF1766C4; "intermediate" -> 0xFFCC2B2B; "advanced", "expert", "extreme" -> 0xFF1C1C1E; "freeride" -> 0xFFB8650F; else -> 0xFF7C7C82 }.toInt()
}
