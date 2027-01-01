package io.github.albatrossassistent.shortcuts

import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.Build
import org.json.JSONObject
import java.time.LocalDate
import java.time.ZoneId

/** How long the phone was used today and on the days before. Read from Android's own list, stays on the phone. */
object Used {
    val NAMES = listOf("screen_time", "unlocks", "apps_today", "screen_week")
    class Event(val at: Long, val type: Int, val app: String = "")
    class Day(val screen: Long, val unlocks: Int, val apps: Map<String, Long>)
    const val ON = 15; const val OFF = 16; const val OPEN = 18; const val FRONT = 1; const val AWAY = 2; const val DOWN = 26
    /** events of a day, in order; to: its end, or now */
    fun count(l: List<Event>, from: Long, to: Long): Day {
        val first = l.firstOrNull { it.type == ON || it.type == OFF }; var on = if (first?.type == OFF) from else -1L; var screen = 0L; var open = 0; val apps = HashMap<String, Long>(); var app = ""; var since = 0L
        fun leave(at: Long) { if (app.isNotEmpty()) apps.merge(app, maxOf(0, at - since), Long::plus); app = "" }
        for (e in l) when (e.type) {
            ON -> if (on < 0) on = e.at
            OFF, DOWN -> { if (on >= 0) screen += e.at - on; on = -1; leave(e.at) }
            OPEN -> open++
            FRONT -> if (e.app != app) { leave(e.at); app = e.app; since = e.at }
            AWAY -> if (e.app == app) leave(e.at)
        }
        if (on >= 0) screen += to - on; leave(to); return Day(screen, open, apps)
    }
    private var got: Pair<Long, Map<String, String>>? = null
    @Synchronized fun value(c: Context, n: String): String {
        if (Build.VERSION.SDK_INT < 28 || !Allow.has(c, "usage")) return ""; val now = System.currentTimeMillis()
        val v = got?.takeIf { now - it.first in 0..30_000 }?.second ?: read(c, now).also { got = now to it }; return v[n].orEmpty()
    }
    private fun read(c: Context, now: Long): Map<String, String> {
        val m = c.getSystemService(UsageStatsManager::class.java); val zone = ZoneId.systemDefault(); val today = LocalDate.now(zone); fun start(d: LocalDate) = d.atStartOfDay(zone).toInstant().toEpochMilli()
        fun events(a: Long, b: Long): List<Event> { val out = ArrayList<Event>(); val q = m.queryEvents(a, b) ?: return out; val e = UsageEvents.Event(); while (q.hasNextEvent()) { q.getNextEvent(e); if (e.eventType in setOf(ON, OFF, OPEN, FRONT, AWAY, DOWN)) out += Event(e.timeStamp, e.eventType, e.packageName.orEmpty()) }; return out }
        val day = count(events(start(today), now), start(today), now)
        // Android forgets the single events after some days: what was counted once is kept
        val p = Engine.prefs(); val kept = runCatching { JSONObject(p.getString("used", "{}")!!) }.getOrDefault(JSONObject()); val old = (6L downTo 1L).map { today.minusDays(it) }; var more = false
        for (d in old) if (!kept.has("$d")) { val l = events(start(d), start(d.plusDays(1))); if (l.isNotEmpty()) { kept.put("$d", count(l, start(d), start(d.plusDays(1))).screen / 60_000); more = true } }
        if (more) { for (k in kept.keys().asSequence().toList()) if (k < "${today.minusDays(7)}") kept.remove(k); p.edit().putString("used", kept.toString()).apply() }
        val apps = day.apps.filter { it.value >= 60_000 && it.key != c.packageName && c.packageManager.getLaunchIntentForPackage(it.key) != null }.entries.sortedByDescending { it.value }.take(5).joinToString("\n") { "${Phone.appName(it.key)}: ${it.value / 60_000} min" }
        return mapOf("screen_time" to "${day.screen / 60_000}", "unlocks" to "${day.unlocks}", "apps_today" to apps, "screen_week" to (old.filter { kept.has("$it") }.map { "${kept.optLong("$it")}" } + "${day.screen / 60_000}").joinToString(","))
    }
}
