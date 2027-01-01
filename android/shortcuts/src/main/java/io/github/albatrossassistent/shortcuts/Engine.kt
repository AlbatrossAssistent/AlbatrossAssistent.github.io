package io.github.albatrossassistent.shortcuts

import android.app.AlarmManager
import android.app.Application
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.provider.CalendarContract
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.ZonedDateTime
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import kotlin.math.min

class App : Application() {
    /** the step "Script" has a process of its own (Script.kt): nothing of the engine starts there */
    override fun onCreate() { super.onCreate(); if (!ScriptService.here()) Engine.begin(this) }
}

/** What the user made (shortcuts, screens, places) and the variables that stay: files only this app can read. Nothing is sent anywhere. */
object Store {
    private lateinit var dir: File
    @Volatile var db = JSONObject(); private set
    private val vars = ConcurrentHashMap<String, String>()
    private val log = ArrayDeque<JSONObject>()
    private var owned = JSONObject(); private var old = JSONObject()
    private val io = Executors.newSingleThreadExecutor()

    fun open(c: Context) {
        dir = c.filesDir
        db = whole(read("db.json")); read("vars.json").let { j -> for (k in j.keys()) vars[k] = j.optString(k) }
        owned = read("own.json"); old = read("old.json"); backup()
        read("log.json").optJSONArray("l")?.let { a -> for (i in 0 until a.length()) log += a.getJSONObject(i) }
    }
    private fun whole(j: JSONObject): JSONObject { for (k in listOf("flows", "screens", "places")) if (j.optJSONArray(k) == null) j.put(k, JSONArray()); if (j.optJSONArray("tiles") == null) j.put("tiles", JSONArray(listOf("", "", "", ""))); return j }
    private fun read(n: String): JSONObject = try { JSONObject(String(AtomicFile(File(dir, n)).readFully())) } catch (_: Exception) { JSONObject() }
    private fun write(n: String, s: String) = io.execute { val f = AtomicFile(File(dir, n)); try { val o = f.startWrite(); try { o.write(s.toByteArray()); f.finishWrite(o) } catch (e: Exception) { f.failWrite(o) } } catch (_: Exception) {} }

    fun chats(): String = synchronized(this) { talks ?: read("chats.json").toString().also { talks = it } }
    fun keepChats(j: String) = synchronized(this) { talks = j; write("chats.json", j) }
    private var talks: String? = null

    fun save(json: String) { db = whole(JSONObject(json)); write("db.json", db.toString()); tidy(); backup() }
    fun flows() = Run.list(db.optJSONArray("flows"))
    fun flow(id: String) = flows().firstOrNull { it.optString("id") == id }
    fun screen(id: String) = Run.list(db.optJSONArray("screens")).firstOrNull { it.optString("id") == id }
    fun places() = Run.list(db.optJSONArray("places"))
    fun switchFlow(id: String, on: Boolean) { val f = flow(id) ?: throw Problem("That shortcut is gone"); f.put("on", on); write("db.json", db.toString()) }

    // ---------- variables that belong to one shortcut (or screen) and its sub-shortcuts ----------
    fun own(o: String, n: String): String? = synchronized(owned) { owned.optJSONObject(o)?.takeIf { it.has(n) }?.optString(n) }
    fun ownAll(o: String): JSONObject = synchronized(owned) { JSONObject((owned.optJSONObject(o) ?: JSONObject()).toString()) }
    fun setOwn(o: String, n: String, v: String?) = synchronized(owned) { if (o.isEmpty()) return@synchronized; val j = owned.optJSONObject(o) ?: JSONObject().also { owned.put(o, it) }; if (v == null) j.remove(n) else j.put(n, v.take(200_000)); if (j.length() == 0) owned.remove(o)
        write("own.json", owned.toString()) }
    /** shortcuts and screens that were deleted take theirs along */
    fun tidy() = synchronized(owned) { val ids = (flows() + Run.list(db.optJSONArray("screens"))).map { it.optString("id") }.toSet(); val gone = owned.keys().asSequence().filter { it !in ids }.toList(); for (k in gone) owned.remove(k); if (gone.isNotEmpty()) write("own.json", owned.toString()) }

    // ---------- how a shortcut was before, and a copy of everything each day ----------
    fun was(id: String): JSONArray = synchronized(old) { old.optJSONArray(id) ?: JSONArray() }
    /** keeps how it was before a change: the last ten */
    fun remember(id: String, json: String) = synchronized(old) { val l = Run.list(old.optJSONArray(id)); if (l.firstOrNull()?.optString("json") == json) return@synchronized
        old.put(id, JSONArray((listOf(JSONObject().put("t", System.currentTimeMillis()).put("json", json)) + l).take(10))); while (old.length() > 200) old.remove(old.keys().next()); write("old.json", old.toString()) }
    private fun days() = File(dir, "backup").apply { mkdirs() }
    private fun backup() { val f = File(days(), java.time.LocalDate.now().toString() + ".json"); if (f.exists() || flows().isEmpty()) return; val s = db.toString(); io.execute { runCatching { f.writeText(s); days().listFiles()!!.sortedByDescending { it.name }.drop(7).forEach { it.delete() } } } }
    fun backups(): List<String> = days().list()?.map { it.removeSuffix(".json") }?.sortedDescending() ?: emptyList()
    fun backup(day: String): String = if (Regex("\\d{4}-\\d\\d-\\d\\d").matches(day)) runCatching { File(days(), "$day.json").readText() }.getOrDefault("") else ""

    fun get(n: String): String? = vars[n]
    fun set(n: String, v: String?) { if (v == null) vars.remove(n) else vars[n] = v.take(200_000); write("vars.json", JSONObject(vars as Map<*, *>).toString()) }
    fun vars() = JSONObject(vars as Map<*, *>)

    fun note(flow: String, via: String, ok: Boolean, msg: String) = synchronized(log) {
        log.addFirst(JSONObject().put("t", System.currentTimeMillis()).put("flow", flow).put("via", via).put("ok", ok).put("msg", msg.take(400))); while (log.size > 200) log.removeLast()
        write("log.json", JSONObject().put("l", JSONArray(log)).toString())
    }
    fun log() = synchronized(log) { JSONArray(log) }
    fun clearLog() = synchronized(log) { log.clear(); write("log.json", "{}") }
}

/** Decides what runs: every trigger ends up in event(), everything started by hand in start(). */
object Engine {
    lateinit var app: Application; private set
    private val pool = Executors.newCachedThreadPool()
    private val running = ConcurrentHashMap<String, Run>()
    private val later = android.os.Handler(android.os.Looper.getMainLooper())
    private val recent = HashMap<String, ArrayDeque<Long>>()
    @Volatile var visible = 0                                                        // the app's own windows on screen

    fun begin(a: Application) { app = a; Store.open(a); refresh() }
    fun prefs(): android.content.SharedPreferences = app.getSharedPreferences("shortcuts", Context.MODE_PRIVATE)
    fun soon(f: () -> Unit) { pool.execute { try { f() } catch (_: Exception) {} } }
    fun isRunning(id: String) = running.containsKey(id)

    /** after a change: what has to be watched, the clock, the places, what the home screen shows */
    fun refresh() { soon { States.sync(); tick(); Watcher.sync(app); Places.sync(app); Moving.sync(app); Gluco.look(app); Ski.look(app); Home.refresh(app) } }
    fun save(json: String) { tick(); Store.save(json); prefs().edit().putLong("checked", System.currentTimeMillis()).apply(); refresh() }

    private fun live() = Store.flows().filter { it.optBoolean("on", true) }
    fun triggers(): List<Pair<JSONObject, JSONObject>> = live().flatMap { f -> Run.list(f.optJSONArray("when")).filter { !it.optBoolean("off") }.map { f to it } }
    fun uses(vararg t: String) = triggers().any { it.second.optString("t") in t }

    /** all triggers rest until then; by hand everything still runs */
    var pausedUntil: Long get() = prefs().getLong("paused", 0L); set(v) { prefs().edit().putLong("paused", v).apply() }
    val paused: Boolean get() = pausedUntil > System.currentTimeMillis()

    /** what happened in the last 24 hours, only in memory: for "when would it have started" */
    private val seen = ArrayDeque<Triple<Long, String, Map<String, String>>>()
    fun would(f: JSONObject): JSONArray {
        val now = ZonedDateTime.now(); val from = now.minusHours(24); val out = ArrayList<Pair<Long, String>>(); val off = { d: java.time.LocalDate -> DayOff.on(d).isNotEmpty() }
        for (t in Run.list(f.optJSONArray("when")).filter { !it.optBoolean("off") }) { val k = t.optString("t")
            if (k in Clock.KINDS) { var x = from; val h = if (k == "sun") here() else null; for (i in 0 until 100) { x = Clock.next(t, x, h, off) ?: break; if (x.isAfter(now)) break; out += x.toInstant().toEpochMilli() to k } }
            else synchronized(seen) { for ((at, type, e) in seen) if (at > from.toInstant().toEpochMilli() && Fits.ok(t, type, e)) out += at to (SAID[type]?.invoke(e) ?: type) } }
        return JSONArray(out.sortedByDescending { it.first }.take(100).map { JSONObject().put("t", it.first).put("via", it.second) })
    }
    fun event(type: String, e: Map<String, String>) {
        synchronized(seen) { seen.addLast(Triple(System.currentTimeMillis(), type, e)); while (seen.size > 600) seen.removeFirst() }
        for (f in triggers().filter { Fits.ok(it.second, type, e) }.map { it.first }.distinctBy { it.optString("id") })
            start(f, SAID[type]?.invoke(e) ?: type, e.mapKeys { "trigger_" + it.key } + ("trigger" to type), true)
    }
    private val SAID: Map<String, (Map<String, String>) -> String> = mapOf(
        "place" to { e -> (if (e["on"] == "leave") "left " else "arrived at ") + e["name"] }, "skiarea" to { e -> (if (e["on"] == "leave") "left the ski area " else "arrived at the ski area ") + e["name"] }, "kind" to { e -> (if (e["on"] == "leave") "left a " else "at a ") + e["id"] },
        "app" to { e -> Phone.appName(e["app"] ?: "") + " " + (if (e["on"] == "open") "opened" else "closed") }, "battery" to { e -> "battery ${e["to"]} %" }, "power" to { e -> "charger ${e["on"]}" },
        "wifi" to { e -> "Wi-Fi ${e["name"]} ${e["on"]}ed" }, "bt" to { e -> "${e["name"]} ${e["on"]}ed" }, "net" to { e -> "internet ${e["on"]}" }, "msg" to { e -> "message in " + e["in"] }, "call" to { e -> when (e["on"]) { "ring" -> "a call"; "answer" -> "a call begins"; "miss" -> "a call wasn't answered"; else -> "a call has ended" } }, "notif" to { e -> "notification from " + Phone.appName(e["app"] ?: "") },
        "screen" to { e -> if (e["on"] == "unlock") "phone unlocked" else "screen ${e["on"]}" }, "boot" to { _ -> "phone started" }, "nfc" to { _ -> "NFC tag" }, "var" to { e -> "${e["name"]} changed" }, "calendar" to { e -> "event ${e["title"]}" },
        "alarm" to { e -> when (e["on"]) { "ring" -> if (e["kind"] == "clock") "alarm clock rings" else "an alarm sounds"; "snooze" -> "alarm put off"; "set" -> "alarm set or changed"; else -> "alarm stopped" } }, "value" to { e -> "value ${e["value"]}" }, "first" to { _ -> "first unlock" }, "vol" to { e -> "volume ${e["to"]} %" }, "heat" to { e -> "battery ${e["to"]} °C" }, "zone" to { e -> "time zone ${e["zone"]}" }, "notifgone" to { e -> "notification gone from " + Phone.appName(e["app"] ?: "") },
        "glucose" to { e -> "glucose ${e["value"]} ${e["arrow"]}" }, "moving" to { e -> "moving: ${e["on"]}" }, "music" to { e -> "music ${e["on"]}" }, "wifinear" to { e -> "${e["name"]} ${e["on"]}" }, "btnear" to { e -> "${e["name"]} ${e["on"]}" }, "state" to { e -> "${States.said(e["what"] ?: "")} ${e["on"]}" }, "loop" to { _ -> "pump and preview" }, "voice" to { e -> "heard “${e["text"]}”" }, "plug" to { _ -> "plug-in" }, "ski" to { e -> "Moonbase Ski: " + when (e["on"]) { "start" -> "day begun"; "end" -> "day finished"; "break" -> "break"; "goon" -> "going on"; "run" -> "run ${e["runs"]}"; "lift" -> "lift ${e["lifts"]}"; "still" -> "${e["to"]} min standing still"; "lifton" -> "on the lift ${e["name"]}"; "liftoff" -> "off the lift ${e["name"]}"; "pisteon" -> "on the piste ${e["name"]}"; "pisteoff" -> "off the piste ${e["name"]}"; "hut" -> "at ${e["name"]}"; "hutoff" -> "left ${e["name"]}"; "queue" -> "${e["to"]} min at ${e["name"]}"; "summit" -> "top of ${e["name"]}"; "newpiste" -> "new piste ${e["name"]}"; "fast" -> "${e["to"]} on a run"; "clock" -> "${e["down"]} min down"; "fall" -> "a sudden stop"; else -> "${e["on"]} ${e["to"]}" } })

    fun start(id: String, via: String, vars: Map<String, String> = emptyMap()): Boolean { val f = Store.flow(id) ?: return false; start(f, via, vars, false); return true }
    /** auto: started by a trigger, so "only if" counts; by hand it always runs */
    private fun start(f: JSONObject, via: String, vars: Map<String, String>, auto: Boolean) {
        val id = f.optString("id"); val name = f.optString("name", "Shortcut"); if (auto && paused) return
        pool.execute {
            val run = Run(f, vars, Phone)
            try { if (auto && !run.checks(f.optJSONArray("only"), f.optBoolean("any"))) { if (System.currentTimeMillis() - (held.put(id, System.currentTimeMillis()) ?: 0L) > 600_000) Store.note(name, via, true, "Not run: “Only if” wasn't true"); return@execute } } catch (e: Exception) { Store.note(name, via, false, "Only if: " + Talk.hush(e.message ?: "", vars)); return@execute }
            if (tooOften(id)) { if (auto) { Store.note(name, via, false, "Started more than 40 times in a minute, so it was switched off"); runCatching { Store.switchFlow(id, false) }; Watcher.sync(app) }; return@execute }
            if (f.optString("again") == "restart") running.remove(id)?.cancel()
            if (running.putIfAbsent(id, run) != null) {                                  // it is running already; but no message gets lost, they wait for each other
                if (vars["trigger"] == "msg") synchronized(queue) { queue.getOrPut(id) { ArrayDeque() }.let { if (it.size < 10) it.addLast { start(f, via, vars, auto) } } }
                return@execute
            }
            val lock = app.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "shortcuts:run").apply { setReferenceCounted(false); acquire(10 * 60_000L) }
            later.postDelayed({ if (running[id] === run) Watcher.sync(app) }, 2000)      // a longer one: Android must not end the app meanwhile
            // outside the app nobody would see that something begins, or that it went wrong
            val tell = !auto && via != "screen" && Store.db.optString("feedback") != "off"; val chip = "run:$id"; var told = false; val face = f.optString("icon", "⚡"); fun over() = tell && visible == 0
            val say = Runnable { if (running[id] === run && over()) { told = true; Pop.pill(app, chip, Chip(name, icon = face, color = f.optString("color"), progress = -1.0)) } }; if (tell) later.postDelayed(say, 350)
            fun end(good: Boolean) { later.removeCallbacks(say); if (tell && visible > 0) Tones.ui(app, if (good) "done" else "fail"); if (told || over() && !good) Pop.pill(app, chip, Chip((if (good) "✓ " else "✗ ") + name, icon = face, color = if (good) "#2B8A3E" else "#C92A2A", secs = 1.8)); done[id] = good to System.currentTimeMillis() }
            try { run.go(); Store.note(name, via, true, ""); end(true) }
            catch (_: Stopped) { Store.note(name, via, true, "Stopped"); end(true) }
            catch (e: Throwable) { end(false); Store.note(name, via, false, Talk.hush(e.message ?: e.javaClass.simpleName, vars)); if (visible > 0 || !auto) Phone.show("$name: ${Lang.t(e.message ?: "")}") }
            finally { running.remove(id, run); synchronized(queue) { queue[id]?.removeFirstOrNull().also { if (queue[id]?.isEmpty() == true) queue.remove(id) } }?.invoke(); if (lock.isHeld) lock.release(); Watcher.sync(app); Home.refresh(app) }
        }
    }
    private val held = ConcurrentHashMap<String, Long>(); private val queue = HashMap<String, ArrayDeque<() -> Unit>>()
    /** how each one ended last, and when: the tiles of the app show it */
    private val done = ConcurrentHashMap<String, Pair<Boolean, Long>>()
    fun ended(): String = JSONObject().also { j -> for ((k, v) in done) if (System.currentTimeMillis() - v.second < 5000) j.put(k, v.first) }.toString()

    // ---------- trying things out in the editor ----------
    @Volatile private var trial: Run? = null; private val steps = ArrayList<JSONObject>()
    /** runs a shortcut (or one step) as it is in the editor, and keeps what each step did. dry: works everything out but does nothing */
    fun test(f: JSONObject, dry: Boolean) { trial?.cancel(); synchronized(steps) { steps.clear() }
        // sub-shortcuts of a draft aren't in the store yet: they come along in "with"
        val more = Run.list(f.optJSONArray("with")).associateBy { it.optString("id") }; val host: Host = if (more.isEmpty()) Phone else object : Host by Phone { override fun flow(id: String) = more[id] ?: Phone.flow(id) }
        val run = Run(f, emptyMap(), host); run.dry = dry; trial = run; val began = System.currentTimeMillis()
        fun say(j: JSONObject) = synchronized(steps) { if (trial === run) { if (steps.size > 400) steps.removeAt(0); steps += j.put("ms", System.currentTimeMillis() - began) } }
        run.trace = { p, s, how, msg -> say(JSONObject().put("p", p).put("s", s).put("how", how).put("msg", msg)) }
        pool.execute { try { run.go(); say(JSONObject().put("how", "end").put("vars", JSONObject(run.all()))) } catch (_: Stopped) { say(JSONObject().put("how", "end").put("msg", "Stopped").put("vars", JSONObject(run.all()))) } catch (e: Throwable) { say(JSONObject().put("how", "end").put("bad", true).put("msg", e.message ?: "It didn't work").put("vars", JSONObject(run.all()))) } }
    }
    fun testLog(): String = synchronized(steps) { JSONArray(steps).toString() }
    fun testStop() { trial?.cancel() }

    private fun tooOften(id: String): Boolean = synchronized(recent) { val q = recent.getOrPut(id) { ArrayDeque() }; val now = System.currentTimeMillis(); while (q.isNotEmpty() && now - q.first() > 60_000) q.removeFirst(); q.addLast(now); q.size > 40 }
    fun stop(id: String) { running[id]?.cancel() }
    fun stopAll() { running.values.forEach { it.cancel() } }
    fun anyRunning() = running.isNotEmpty()

    // ---------- the clock: one alarm for whatever is due next ----------
    fun here(): Pair<Double, Double>? = Phone.lastPlace()?.let { it.latitude to it.longitude }?.also { prefs().edit().putString("here", "${it.first},${it.second}").apply() }
        ?: prefs().getString("here", null)?.split(",")?.let { it[0].toDouble() to it[1].toDouble() } ?: Store.places().firstOrNull()?.let { it.getDouble("lat") to it.getDouble("lon") }

    @Synchronized fun tick() {
        val now = ZonedDateTime.now(); val was = prefs().getLong("checked", 0L).let { if (it == 0L || it > now.toInstant().toEpochMilli()) now else java.time.Instant.ofEpochMilli(it).atZone(now.zone) }
        val clock = (if (paused) emptyList() else triggers()).filter { it.second.optString("t") in Clock.KINDS }; DayOff.prepare(); val off = { d: java.time.LocalDate -> DayOff.on(d).isNotEmpty() }; val h = if (clock.any { it.second.optString("t") == "sun" }) here() else null
        prefs().edit().putLong("checked", now.toInstant().toEpochMilli()).commit()
        var next: ZonedDateTime? = null; val due = LinkedHashMap<String, JSONObject>()
        for ((f, t) in clock) {
            // due since the last look, and not more than 10 minutes ago (the phone was off or asleep): run it now, once
            var n = Clock.next(t, if (was.isBefore(now.minusMinutes(10))) now.minusMinutes(10) else was, h, off) ?: continue
            if (!n.isAfter(now)) { due[f.optString("id")] = f; n = Clock.next(t, now, h, off) ?: continue }
            if (next == null || n.isBefore(next)) next = n
        }
        if (paused) next = java.time.Instant.ofEpochMilli(pausedUntil).atZone(now.zone).plusSeconds(1)
        val cal = if (paused) null else calendar(was, now, due); if (cal != null && (next == null || cal.isBefore(next))) next = cal
        val later = if (paused) emptyList() else Later.due(now.toInstant().toEpochMilli()); if (!paused) Later.next()?.let { java.time.Instant.ofEpochMilli(it).atZone(now.zone) }?.let { val n = next; if (n == null || it.isBefore(n)) next = it }
        val am = app.getSystemService(AlarmManager::class.java)
        if (!paused) am.nextAlarmClock?.triggerTime?.let { ring -> for ((f, t) in triggers()) if (t.optString("t") == "alarm" && t.optString("on") == "soon") {
            val at = java.time.Instant.ofEpochMilli(ring).atZone(now.zone).minusMinutes(t.optLong("mins", 30).coerceIn(1, 1440))
            if (at.isAfter(now)) { if (next == null || at.isBefore(next)) next = at } else if (at.isAfter(was) && f.optString("id") !in due) start(f, "alarm in ${t.optLong("mins", 30)} min", mapOf("trigger" to "alarm", "trigger_at" to Phone.live("alarm_next").orEmpty()), true) } }
        val pi = PendingIntent.getBroadcast(app, 1, Intent(app, ClockReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val then = next; if (then == null) am.cancel(pi) else { val at = then.toInstant().toEpochMilli(); if (Allow.exact(app)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi) else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi) }
        for (f in due.values) start(f, now.toLocalTime().toString().take(5), mapOf("trigger" to "time"), true)
        for ((id, vars) in later) start(id, "planned", vars)
    }
    /** calendar events: looks two days ahead; the next look is the next event, or in 6 hours */
    private fun calendar(was: ZonedDateTime, now: ZonedDateTime, due: MutableMap<String, JSONObject>): ZonedDateTime? {
        val l = triggers().filter { it.second.optString("t") == "calendar" }; if (l.isEmpty() || !Allow.has(app, "calendar")) return null
        val ev = Phone.events(now.minusMinutes(1), now.plusDays(2)); var next = now.plusHours(6)
        for ((f, t) in l) for (e in ev) {
            if (!Fits.ok(t, "calendar", e)) continue
            val at = java.time.Instant.ofEpochMilli(e["begin"]!!.toLong()).atZone(now.zone).minusMinutes(t.optLong("before", 0).coerceIn(0, 1440))
            if (at.isAfter(now)) { if (at.isBefore(next)) next = at } else if (at.isAfter(was) && f.optString("id") !in due) start(f, "event ${e["title"]}", e.mapKeys { "trigger_" + it.key } + ("trigger" to "calendar"), true)
        }
        return next
    }
}

class ClockReceiver : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { val done = goAsync(); Engine.soon { try { Engine.tick() } finally { done.finish() } } } }
/** after a restart, an update, or when the clock or time zone was changed */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (i.action == Intent.ACTION_TIME_CHANGED || i.action == Intent.ACTION_TIMEZONE_CHANGED) Engine.prefs().edit().putLong("checked", System.currentTimeMillis()).apply()
        if (i.action !in setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED)) return
        Engine.refresh(); if (i.action == Intent.ACTION_BOOT_COMPLETED) Engine.event("boot", emptyMap()); if (i.action == Intent.ACTION_TIMEZONE_CHANGED) Engine.event("zone", mapOf("zone" to java.time.ZoneId.systemDefault().id))
    }
}
