package io.github.albatrossassistent.shortcuts

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import org.json.JSONObject

/**
 * Diabetes values from the Gluco app on this phone, which reads them from CamAPS FX. Only ever asks for its state: nothing here can
 * change a setting, stop an alarm or start one. Android lets only apps with the same signature in. The values stay on the phone.
 */
object Gluco {
    private const val NEW = "io.github.albatrossassistent.glucoapp"; private const val OLD = "io.github.albatrossassistent.gluco"
    private const val PERM = "io.github.albatrossassistent.permission.GLUCO"
    private fun has(c: Context, p: String) = runCatching { c.packageManager.getPackageInfo(p, 0) }.isSuccess
    fun pkg(c: Context): String? = if (has(c, NEW)) NEW else if (has(c, OLD)) OLD else null
    fun ok(c: Context) = pkg(c) != null && c.checkSelfPermission(PERM) == android.content.pm.PackageManager.PERMISSION_GRANTED

    @Volatile private var got: Pair<Long, Sugar>? = null
    /** the newest state; asked again after 20 seconds at the earliest, a page asks for many values at once */
    @Synchronized fun now(c: Context, again: Boolean = false): Sugar? {
        val t = System.currentTimeMillis(); got?.let { if (!again && t - it.first in 0..20_000) return it.second }
        val s = if (!ok(c)) null else runCatching { Uri.parse("content://${pkg(c)}.link").let { u -> c.contentResolver.acquireUnstableContentProviderClient(u)?.use { it.call("state", "more", null) } }?.getString("json")?.let { Sugar(JSONObject(it).put("boosts", States.boosts()), t).also(States::learn) } }.getOrNull()
        got = s?.let { t to it }; return s
    }
    /** what a page needs to say where a value is: which Gluco there is, whether it answers, and every value with its age */
    fun about(c: Context): JSONObject { val j = JSONObject().put("app", pkg(c) ?: "").put("allowed", ok(c)); val s = now(c, true); j.put("answers", s != null); if (s != null) j.put("age", s.age ?: -1).put("values", s.about()); pkg(c)?.let { p -> runCatching { j.put("version", c.packageManager.getPackageInfo(p, 0).versionName) } }; return j }
    fun value(c: Context, name: String) = now(c)?.value(name) ?: ""

    private fun waiting() = Engine.triggers().map { it.second }.filter { it.optString("t") == "glucose" || it.optString("t") == "loop" }
    private fun wanted(c: Context) = waiting().isNotEmpty() || States.used().any { it in Sugar.STATES } || Home.shows(c, Sugar.WORDS)
    /** looks now, starts what fits, and plans the next look: shortly after the next value is due (they come every five minutes) */
    @Synchronized fun look(c: Context) {
        val am = c.getSystemService(AlarmManager::class.java); val pi = PendingIntent.getBroadcast(c, 21, Intent(c, SugarReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        if (!wanted(c) || pkg(c) == null) { am.cancel(pi); return }
        val s = now(c, true); val t = System.currentTimeMillis()
        if (s != null) {
            val p = Engine.prefs(); val mem = runCatching { JSONObject(p.getString("sugar", "{}")!!) }.getOrDefault(JSONObject()); val hits = s.hits(waiting(), mem)
            p.edit().putString("sugar", mem.toString()).commit()
            States.sugar(s)
            val e = mapOf("hit" to hits.joinToString("\n"), "value" to s.value("glucose_last"), "arrow" to s.value("glucose_arrow"), "rate" to s.value("glucose_rate"), "age" to s.value("glucose_age"), "bolus" to s.value("bolus_last"), "carbs" to s.value("meal_carbs"))
            if (hits.any { it.startsWith("glucose:") }) Engine.event("glucose", e); if (hits.any { it.startsWith("loop:") }) Engine.event("loop", e)
            Home.refresh(c)
        }
        val due = if (s?.last == null) t + 5 * Sugar.MIN else (s.lastAt + 5 * Sugar.MIN + 20_000).let { if (it < t + 45_000) t + Sugar.MIN * (if ((s.age ?: 0) > 30) 5 else 1) else minOf(it, t + 6 * Sugar.MIN) }
        if (Allow.exact(c)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, due, pi) else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, due, pi)
    }
}
class SugarReceiver : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { val done = goAsync(); Engine.soon { try { Gluco.look(c.applicationContext) } finally { done.finish() } } } }
