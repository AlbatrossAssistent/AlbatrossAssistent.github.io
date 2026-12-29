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
            else runCatching { c.contentResolver.call(Uri.parse("content://$p.link"), "state", null, null)?.getString("json")?.let { of(JSONObject(it), t) } }.getOrNull()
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

/** the screen that comes up when the phone wakes while a day is recorded, over the lock screen, until it is tapped away */
object Front {
    private const val CH = "wake"; private const val NOTE = 5
    fun on(c: Context) = Days.prefs(c).getString("front", "") != "0"
    private fun nm(c: Context) = c.getSystemService(NotificationManager::class.java)
    /** Android 14 and newer can forbid it */
    fun allowed(c: Context) = Build.VERSION.SDK_INT < 34 || nm(c).canUseFullScreenIntent()
    private val ui = Handler(Looper.getMainLooper())
    /** the screen went on. Android lets a notification for the whole screen open a page over the lock screen; it is gone again at once */
    fun woke(c: Context) { if (!locked(c)) ui.postDelayed({ if (locked(c)) show(c) }, 400) else show(c) }
    private fun locked(c: Context) = c.getSystemService(KeyguardManager::class.java).isKeyguardLocked
    private fun show(c: Context) {
        if (!on(c) || FrontActivity.open || !Recorder.running || !allowed(c)) return
        nm(c).createNotificationChannel(NotificationChannel(CH, "When you take out the phone", NotificationManager.IMPORTANCE_HIGH).apply { description = "Opens your day over the lock screen, without a sound"; setSound(null, null); enableVibration(false); setShowBadge(false) })
        val i = PendingIntent.getActivity(c, 9, Intent(c, FrontActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        runCatching { nm(c).notify(NOTE, Notification.Builder(c, CH).setSmallIcon(R.drawable.ic_stat).setContentTitle("Your day on skis").setContentIntent(i).setFullScreenIntent(i, true).setAutoCancel(true).setTimeoutAfter(4000).setCategory(Notification.CATEGORY_WORKOUT).build()) }
    }
    fun gone(c: Context) = nm(c).cancel(NOTE)
}

class FrontActivity : Activity() {
    companion object { @Volatile var open = false; private val work = Executors.newSingleThreadExecutor() }
    private val ui = Handler(Looper.getMainLooper())
    private lateinit var where: TextView; private lateinit var top: TextView
    private val vals = ArrayList<TextView>(); private lateinit var runs: LinearLayout; private lateinit var runsTitle: TextView
    private lateinit var sugar: LinearLayout; private lateinit var sugarV: TextView; private lateinit var sugarAge: TextView
    private val soft = 0xFF9DB4CF.toInt()
    /** only opened from the settings, to see how it looks */
    private val test get() = intent.getBooleanExtra("test", false)

    private fun dp(v: Number) = (v.toFloat() * resources.displayMetrics.density).roundToInt()
    private fun text(size: Float, color: Int = Color.WHITE, bold: Boolean = false) = TextView(this).apply {
        setTextSize(TypedValue.COMPLEX_UNIT_DIP, size); setTextColor(color); typeface = Typeface.create(if (bold) "sans-serif-medium" else "sans-serif", Typeface.NORMAL); fontFeatureSettings = "tnum"; includeFontPadding = false }
    private fun line() = View(this).apply { setBackgroundColor(0x24FFFFFF); layoutParams = LinearLayout.LayoutParams(-1, dp(1)) }
    private fun row(name: String): TextView {
        val r = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; setPadding(0, dp(11), 0, dp(11)) }
        r.addView(text(17f, soft).apply { text = name }, LinearLayout.LayoutParams(0, -2, 1f)); val v = text(30f, bold = true); r.addView(v); page.addView(r); page.addView(line()); return v
    }
    private lateinit var page: LinearLayout

    override fun onCreate(b: Bundle?) {
        super.onCreate(b); open = true
        if (Build.VERSION.SDK_INT >= 27) setShowWhenLocked(true) else @Suppress("DEPRECATION") window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED)
        Front.gone(this)
        page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setPadding(dp(26), dp(30), dp(26), dp(20))
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xFF0F3F73.toInt(), 0xFF0A2545.toInt(), 0xFF071426.toInt()))
            setOnClickListener { finish() }; contentDescription = "Your day on skis. Tap to close"
        }
        where = text(16f, soft).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }; page.addView(where)
        page.addView(text(17f, 0xFFFFC46B.toInt(), true).apply { text = "Top speed"; setPadding(0, dp(24), 0, 0) })
        top = text(108f, bold = true).apply { letterSpacing = -.04f; maxLines = 1 }; page.addView(top); page.addView(View(this), LinearLayout.LayoutParams(-1, dp(12))); page.addView(line())
        for (n in listOf("Average speed", "Runs", "Length")) vals += row(n)
        runsTitle = text(14f, soft, true).apply { text = "Last runs"; setPadding(0, dp(20), 0, dp(4)) }; page.addView(runsTitle)
        runs = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }; page.addView(runs)
        page.addView(View(this), LinearLayout.LayoutParams(-1, 0, 1f))
        sugar = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; setPadding(dp(18), dp(13), dp(18), dp(13)); background = GradientDrawable().apply { cornerRadius = dp(20).toFloat(); setColor(0x1FFFFFFF) }; visibility = View.GONE }
        sugar.addView(LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; addView(text(16f, bold = true).apply { text = "Glucose" }); sugarAge = text(13f, soft).apply { setPadding(0, dp(3), 0, 0) }; addView(sugarAge) }, LinearLayout.LayoutParams(0, -2, 1f))
        sugarV = text(30f, bold = true); sugar.addView(sugarV); page.addView(sugar)
        page.addView(text(13f, soft).apply { text = "Tap to close"; gravity = Gravity.CENTER; setPadding(0, dp(14), 0, 0) }, LinearLayout.LayoutParams(-1, -2))
        setContentView(page)
        @Suppress("DEPRECATION") run { window.statusBarColor = 0xFF0F3F73.toInt(); window.navigationBarColor = 0xFF071426.toInt() }
        if (Build.VERSION.SDK_INT >= 30) page.setOnApplyWindowInsetsListener { v, i -> val s = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()); v.setPadding(dp(26) + s.left, dp(18) + s.top, dp(26) + s.right, dp(14) + s.bottom); i }
        if (Build.VERSION.SDK_INT >= 30) window.insetsController?.setSystemBarsAppearance(0, 24)
    }
    override fun onNewIntent(i: Intent?) { super.onNewIntent(i); if (i != null) intent = i; Front.gone(this) }
    override fun onResume() { super.onResume(); again.run() }
    override fun onPause() { ui.removeCallbacks(again); super.onPause() }
    override fun onDestroy() { open = false; super.onDestroy() }
    private val again = object : Runnable { override fun run() {
        if (!Recorder.running && !test) { finish(); return }
        val c = applicationContext; work.execute { val b = runCatching { Link.board(c) }.getOrNull(); val g = Sugar.now(c); ui.post { if (!isDestroyed && b != null) paint(b, g) } }
        ui.postDelayed(this, 2000)
    } }

    /** a number with its unit, small, behind it */
    private fun unit(v: String, u: String, size: Float) = SpannableString("$v $u").apply { setSpan(RelativeSizeSpan(size), v.length, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE); setSpan(ForegroundColorSpan(soft), v.length, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE) }
    private fun paint(b: JSONObject, g: JSONObject?) {
        val mph = b.optBoolean("mph"); val su = if (mph) "mph" else "km/h"
        fun v(x: Double) = (x * (if (mph) 2.23694 else 3.6)).roundToInt().toString()
        fun far(m: Double) = String.format(Locale.US, "%.1f", m / (if (mph) 1609.34 else 1000.0))
        val fu = if (mph) "mi" else "km"
        where.text = b.optString("doing"); top.text = unit(v(b.optDouble("top", 0.0)), su, .24f)
        vals[0].text = unit(v(b.optDouble("avg", 0.0)), su, .55f); vals[1].text = b.optInt("runs").toString(); vals[2].text = unit(far(b.optDouble("skied", 0.0)), fu, .55f)
        val l = b.optJSONArray("rides") ?: JSONArray(); val h = resources.configuration.screenHeightDp; val most = if (h < 620) 1 else if (h < 720) 2 else if (h < 820) 3 else 4
        runs.removeAllViews(); runsTitle.visibility = if (l.length() == 0) View.GONE else View.VISIBLE
        for (k in 0 until minOf(most, l.length())) { val r = l.getJSONObject(k)
            runs.addView(LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; setPadding(0, dp(7), 0, dp(7))
                addView(View(context).apply { background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(colour(r.optString("diff"))); setStroke(dp(1), 0x99FFFFFF.toInt()) } }, LinearLayout.LayoutParams(dp(12), dp(12)).apply { marginEnd = dp(10) })
                addView(text(16f).apply { text = r.optString("name").ifEmpty { "Run ${r.optInt("no")}" }.let { n -> if (n.matches(Regex("\\d+[a-z]?"))) "Slope $n" else n }; maxLines = 1; ellipsize = TextUtils.TruncateAt.END }, LinearLayout.LayoutParams(0, -2, 1f))
                addView(text(16f, soft).apply { text = "${far(r.optDouble("far", 0.0))} $fu"; setPadding(dp(10), 0, dp(14), 0) }); addView(text(16f, bold = true).apply { text = "${v(r.optDouble("top", 0.0))} $su" }) }) }
        sugar.visibility = if (g == null) View.GONE else View.VISIBLE
        if (g != null) {
            val old = g.optBoolean("old"); val t = g.optString("text"); sugarAge.text = if (t.isEmpty()) "No value for ${Sugar.ago(g.optInt("age")).removeSuffix(" ago")}. Look in CamAPS" else Sugar.ago(g.optInt("age")) + if (old) ", old. Look in CamAPS" else ""
            sugarV.text = if (t.isEmpty()) "–" else unit(t + (g.optString("arrow").let { if (it.isEmpty()) "" else " $it" }), g.optString("unit"), .5f)
            sugarV.setTextColor(if (old) soft else when (g.optString("range")) { "low" -> 0xFFFF7B72.toInt(); "high" -> 0xFFFFC46B.toInt(); else -> 0xFF6EE7A0.toInt() })
        }
    }
    private fun colour(d: String) = when (d) { "novice" -> 0xFF2F9E5F; "easy" -> 0xFF1C7ED6; "intermediate" -> 0xFFE03131; "advanced", "expert", "extreme" -> 0xFF15181D; "freeride" -> 0xFFE8890C; else -> 0xFF7D8896 }.toInt()
}
