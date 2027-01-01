package io.github.albatrossassistent.gluco

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import io.github.albatrossassistent.app.Glucose
import io.github.albatrossassistent.app.GlucoseListener
import org.json.JSONArray
import org.json.JSONObject
import java.net.InetSocketAddress
import java.net.Socket
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Spare phone care. The spare phone repairs small things by itself (repair) and sends its battery and what it couldn't repair
 * inside an answer the main phone fetches anyway (report); the main phone tells the patient (heard) and notices when the spare
 * phone has gone silent (missed). The rules are in CareRules.
 *
 * These are normal, quiet messages and never a glucose alarm: they have their own channel, wait while an alarm rings, and use no
 * wake-up alarms, because Android allows each app only a few of those and they belong to the glucose alarm.
 * It never presses or changes anything in CamAPS, never closes it, and never switches on a permission or a setting.
 */
internal object Caretaker {
    private const val PREFS = "caretaker"
    private const val CHANNEL = "spare_care"
    private const val JOB = 4711
    private const val MIN = CareRules.MIN
    private const val SERVER = "io.github.albatrossassistent.server"
    private const val TAILSCALE = "com.tailscale.ipn"
    private fun p(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private fun screen(c: Context) = c.getSharedPreferences("camaps_visible", Context.MODE_PRIVATE)
    private fun spare(c: Context) = screen(c).getBoolean("companion", false)
    fun on(c: Context) = p(c).getBoolean("on", true)
    fun set(c: Context, on: Boolean) {
        p(c).edit().putBoolean("on", on).apply()
        if (!on) { Guard.end(c, false); p(c).edit().remove("queue").apply(); val nm = c.getSystemService(NotificationManager::class.java); for (id in IDS.values) nm.cancel("care", id); stopFallback() }
        start(c)
    }

    /** Every 15 minutes, also with Gluco closed and after a restart: a job, which Android may move a little to save battery. */
    fun start(c: Context, restarted: Boolean = false) { runCatching {
        // a restart or an update is a new chance for everything that was given up
        if (restarted) p(c).edit().apply { p(c).all.keys.filter { it.startsWith("fix_") || it.startsWith("since_") }.forEach { remove(it) } }.apply()
        val jobs = c.getSystemService(JobScheduler::class.java)
        if (!on(c) || !(spare(c) || CamapsPeer.paired(c))) { jobs.cancel(JOB); return }
        if (jobs.getPendingJob(JOB) == null) jobs.schedule(JobInfo.Builder(JOB, ComponentName(c, CareJob::class.java)).setPeriodic(15 * MIN).setPersisted(true).build())
    } }

    @Volatile private var ranAt = -3_600_000L
    /** from the screen reader's own loop, so it needs no extra waking up: the spare phone every minute, the main phone every 15 */
    fun nudge(c: Context) {
        val now = SystemClock.elapsedRealtime()
        if (waiting && !Glucose.alarming(c)) { waiting = false; Thread { runCatching { deliver(c) } }.start() }
        if (!on(c) || now - ranAt < (if (spare(c)) 1 else 15) * MIN) return
        ranAt = now
        Thread { runCatching { tick(c) } }.start()
    }
    @Synchronized fun tick(c: Context) {
        if (!on(c)) return
        ranAt = SystemClock.elapsedRealtime()
        if (spare(c)) repair(c) else if (CamapsPeer.paired(c)) look(c)
        deliver(c)
    }

    // ---- what it did: the newest 30, on each phone ----
    private fun list(c: Context) = runCatching { JSONArray(p(c).getString("log", "[]")) }.getOrDefault(JSONArray())
    private fun items(a: JSONArray) = (0 until a.length()).mapNotNull { a.optJSONObject(it) }
    private fun save(c: Context, l: List<JSONObject>) = p(c).edit().putString("log", JSONArray(l.take(30)).toString()).apply()
    /** [wrong], [did]: short names, the page has the words for them. [ok]: 0 not known yet, 1 it worked, -1 it didn't */
    private fun note(c: Context, wrong: String, did: String, ok: Int) = synchronized(this) {
        val l = items(list(c)).onEach { if (it.optString("p") == wrong && it.optInt("ok") == 0) it.put("ok", -1) }
        save(c, listOf(JSONObject().put("at", System.currentTimeMillis()).put("p", wrong).put("d", did).put("ok", ok)) + l)
    }
    private fun outcome(c: Context, wrong: String, ok: Int) = synchronized(this) {
        val l = items(list(c)); val last = l.firstOrNull { it.optString("p") == wrong }
        if (last != null && last.optInt("ok") == 0) { last.put("ok", ok); save(c, l) } else if (ok == 1 && last?.optInt("ok") == -1) note(c, wrong, "itself", 1)       // given up, and now it works all the same
    }

    // ---- the spare phone ----
    /** true once [now] has lasted that long; kept over restarts of the app */
    private fun lasting(c: Context, key: String, now: Boolean, ms: Long): Boolean {
        val t = System.currentTimeMillis(); val since = p(c).getLong("since_$key", 0)
        if (!now) { if (since != 0L) p(c).edit().remove("since_$key").apply(); return false }
        if (since == 0L || since > t) { p(c).edit().putLong("since_$key", t).apply(); return false }
        return t - since >= ms
    }
    /** one thing to look after; returns true when it was given up */
    private fun fix(c: Context, key: String, did: String, problem: Boolean, act: () -> Unit): Boolean {
        val s = p(c).getString("fix_$key", null)?.split(",")?.takeIf { it.size == 5 }?.let { CareRules.Repair(it[0].toInt(), it[1].toLong(), it[2].toLong(), it[3].toLong(), it[4] == "true") } ?: CareRules.Repair()
        val (n, what) = CareRules.repair(s, problem, System.currentTimeMillis())
        if (n != s) p(c).edit().putString("fix_$key", listOf(n.tries, n.nextAt, n.since, n.goneAt, n.gaveUp).joinToString(",")).apply()
        when (what) {
            "try" -> { note(c, key, did, 0); runCatching(act) }
            "fixed" -> outcome(c, key, 1)
            "gaveup" -> outcome(c, key, -1)
        }
        return problem && n.gaveUp
    }
    /** something only a person can do: written down when it starts and when it is over */
    private fun person(c: Context, key: String, problem: Boolean, ms: Long): Boolean {
        val now = lasting(c, key, problem, ms); val was = p(c).getBoolean("person_$key", false)
        if (now != was) { p(c).edit().putBoolean("person_$key", now).apply(); if (now) note(c, key, "person", 0) else outcome(c, key, 1) }
        return now
    }

    /** battery protection began (0) or ended (1) */
    fun rested(c: Context, ok: Int) { if (ok == 0) note(c, "battery", "rest", 0) else outcome(c, "battery", 1) }
    /** Moonbase Server pauses while the battery is protected, and goes on afterwards */
    fun server(c: Context, rest: Boolean) { if (installed(c, SERVER)) runCatching { ask(c, !rest, rest) } }
    private fun repair(c: Context) {
        val needs = mutableListOf<String>()
        report(c).let { Guard.tick(c, it.optInt("level", -1), it.optBoolean("charging")) }
        val rests = Guard.on(c)
        // the screen reader: Android switched it off or it crashed. Only a person may switch it on; meanwhile the spare phone still answers
        if (!CamapsScreen.running && CamapsScreen.enabled(c)) SystemClock.sleep(5_000L)       // the app has only just started
        val reader = CamapsScreen.running
        if (person(c, "reader", !reader, 5 * MIN)) needs.add("reader")
        if (reader) stopFallback() else if (fallback?.alive != true) fallback = CamapsPeer.Server(c.applicationContext) { if (it == "status") "The screen reader is off" else null }.also { it.start() }
        // (not in the first seconds after a start)
        if (reader) fix(c, "listener", "restart", lasting(c, "listener", !CamapsScreen.listening(), 20_000L)) { CamapsScreen.listenAgain() }
        fix(c, "notes", "rebind", GlucoseListener.allowed(c) && lasting(c, "notes", GlucoseListener.instance == null, 2 * MIN)) { GlucoseListener.rebind(c) }

        // no app can switch Wi-Fi on (Android 10 and newer): say it here on the spare phone, with the way there
        val wifi = CamapsPeer.onWifi(c)
        val lost = person(c, "wifi", !wifi, 10 * MIN)
        if (lost) needs.add("wifi")
        if (lost != p(c).getBoolean("wifiSaid", false)) { p(c).edit().putBoolean("wifiSaid", lost).apply()
            if (lost) say(c, "wifi", tr("No Wi-Fi on this spare phone", "Kein WLAN auf diesem Zweittelefon"), tr("The main phone can't reach it now. Tap to choose the Wi-Fi.", "Das Haupttelefon erreicht es gerade nicht. Tippen, um das WLAN zu wählen.")) else unsay(c, "wifi") }

        // Tailscale: only where it was in use before, the main phone hasn't been heard for a while, and no other VPN is on
        val tail = CamapsPeer.tailscale() != null
        if (tail && !p(c).getBoolean("tailscale", false)) p(c).edit().putBoolean("tailscale", true).apply()
        val heard = CamapsPeer.heardAt(c)
        val quiet = heard > 0 && System.currentTimeMillis() - heard > 20 * MIN
        fix(c, "tailscale", "tailscale", !tail && quiet && p(c).getBoolean("tailscale", false) && installed(c, TAILSCALE) && !CamapsPeer.vpn(c)) {
            c.sendBroadcast(Intent("$TAILSCALE.CONNECT_VPN").setClassName(TAILSCALE, "$TAILSCALE.IPNReceiver"))
        }

        // Moonbase Server, if it is on this phone and wasn't switched off there
        if (!rests && installed(c, SERVER)) {
            val now = SystemClock.elapsedRealtime()
            if (now - serverAskedAt > 5 * MIN || serverDown) { serverAskedAt = now; serverDown = ask(c, false) == 5 }
            if (fix(c, "server", "start", serverDown) { ask(c, true) }) needs.add("server")
        }

        // it rests: nothing is read, and that is meant
        if (rests) { lasting(c, "camaps", false, 0); person(c, "locked", false, 0); p(c).edit().putString("needs", needs.joinToString(",")).apply(); return }
        // CamAPS wasn't read for 45 minutes. It is only brought to the front, as Gluco does anyway, and only where that is switched on
        val s = screen(c); val read = maxOf(s.getLong("inspected", 0), CamapsWide.readAt(c))
        val old = reader && System.currentTimeMillis() - read > 45 * MIN && (s.getBoolean("trips", true) || s.getBoolean("keepCamaps", false))
        val locked = CamapsScreen.locked(c)
        if (person(c, "locked", old && locked, 10 * MIN)) needs.add("locked")
        val due = lasting(c, "camaps", old, 10 * MIN)
        // locked, in use, or an alarm rings: nothing is tried, and that isn't counted as repaired either
        if (reader && !(old && (locked || !due || CamapsScreen.inUse() || Glucose.alarming(c))) && fix(c, "camaps", "open", old) { CamapsScreen.openAgain() }) needs.add("camaps")
        p(c).edit().putString("needs", needs.joinToString(",")).apply()
    }
    @Volatile private var fallback: CamapsPeer.Server? = null
    fun stopFallback() { fallback?.stop(); fallback = null }
    @Volatile private var serverAskedAt = -3_600_000L
    @Volatile private var serverDown = false
    private fun installed(c: Context, pkg: String) = runCatching { c.packageManager.getApplicationInfo(pkg, 0).enabled }.getOrDefault(false)
    /** Moonbase Server: 1 runs, 2 switched off there or not set up, 3 starting, 4 Android didn't allow it, 5 doesn't run; 0: an older one, no answer */
    private fun ask(c: Context, start: Boolean, rest: Boolean = false): Int {
        val done = CountDownLatch(1); var r = 0
        c.sendOrderedBroadcast(Intent("$SERVER.CARE").setClassName(SERVER, "$SERVER.CareReceiver").putExtra("start", start).putExtra("rest", rest), null, object : BroadcastReceiver() {
            override fun onReceive(x: Context, i: Intent) { r = resultCode; done.countDown() }
        }, Handler(Looper.getMainLooper()), 0, null, null)
        done.await(8, TimeUnit.SECONDS); return r
    }

    /** The spare phone's part of an answer: its battery, what a person has to do there, and what the care did. No health data. */
    fun report(c: Context): JSONObject {
        val b = c.registerReceiver(null, android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = b?.let { val l = it.getIntExtra(BatteryManager.EXTRA_LEVEL, -1); val m = it.getIntExtra(BatteryManager.EXTRA_SCALE, 100); if (l < 0 || m <= 0) -1 else l * 100 / m } ?: -1
        val status = b?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val plugged = (b?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0
        return JSONObject().put("at", System.currentTimeMillis()).put("level", level)
            .put("charging", plugged && (status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL))
            .put("care", on(c)).put("guard", Guard.on(c)).put("needs", if (on(c)) p(c).getString("needs", "") else "").put("log", JSONArray(items(list(c)).take(12)))
    }

    // ---- the main phone ----
    /** the spare phone answered; [r] is its report (null: a Gluco from before the care) */
    @Synchronized fun heard(c: Context, r: JSONObject?) {
        if (r == null) { p(c).edit().remove("report").apply(); if (on(c)) answered(c, -1, false); return }
        val level = r.optInt("level", -1).takeIf { it in 0..100 } ?: -1; val charging = r.optBoolean("charging")
        // kept short and plain: it came over the network
        val log = JSONArray(items(r.optJSONArray("log") ?: JSONArray()).take(12).map { JSONObject().put("at", it.optLong("at")).put("p", it.optString("p").take(20)).put("d", it.optString("d").take(20)).put("ok", it.optInt("ok")) })
        val needs = r.optString("needs").split(",").filter { it in NEEDS }
        p(c).edit().putString("report", JSONObject().put("at", System.currentTimeMillis()).put("level", level).put("charging", charging).put("care", r.optBoolean("care")).put("guard", r.optBoolean("guard")).put("needs", needs.joinToString(",")).put("log", log).toString()).apply()
        if (!on(c)) return
        lasting(c, "code", false, 0)
        answered(c, level, charging)
        val b = p(c).getString("battery", null)?.split(",")?.takeIf { it.size == 4 }?.map { it == "true" }?.let { CareRules.Battery(it[0], it[1], it[2], it[3]) } ?: CareRules.Battery()
        val (n, what) = CareRules.battery(b, level, charging)
        if (n != b) p(c).edit().putString("battery", listOf(n.low, n.veryLow, n.plugged, n.cycle).joinToString(",")).apply()
        when (what) {
            "low", "verylow" -> say(c, "battery", tr("Spare phone: battery $level %", "Zweittelefon: Akku $level %"), tr("It isn't charging. Put it on the charger, or its values will stop. Go by CamAPS or the pump.", "Es lädt nicht. Bitte ans Ladegerät, sonst kommen keine Werte mehr. Richte dich nach CamAPS oder der Pumpe."))
            "charging" -> say(c, "battery", tr("The spare phone is charging again", "Das Zweittelefon lädt wieder"), tr("Battery $level %.", "Akku $level %."))
            "charged" -> say(c, "battery", tr("The spare phone is charged", "Das Zweittelefon ist geladen"), tr("Battery $level %.", "Akku $level %."))
        }
        // battery protection: said when it begins (in place of "battery low") and when it ends
        val rests = r.optBoolean("guard")
        if (rests != p(c).getBoolean("guardHeard", false)) { p(c).edit().putBoolean("guardHeard", rests).apply()
            val how = tr("Battery $level %" + (if (charging) ", charging. " else ", not charging: put it on the charger. "), "Akku $level %" + (if (charging) ", lädt. " else ", lädt nicht: Bitte ans Ladegerät. "))
            if (rests) say(c, "battery", tr("The spare phone protects its battery", "Das Zweittelefon schont seinen Akku"), how + tr("It rests until 80 %, so that it doesn't switch off. No pump values come until then. Go by CamAPS or the pump.", "Es ruht bis 80 %, damit es nicht ausgeht. Bis dahin kommen keine Pumpenwerte. Richte dich nach CamAPS oder der Pumpe."))
            else say(c, "battery", tr("The spare phone works normally again", "Das Zweittelefon arbeitet wieder normal"), tr("Battery $level %.", "Akku $level %.")) }
        tell(c, needs)
        deliver(c)
    }
    private val NEEDS = listOf("reader", "locked", "camaps", "server", "wifi", "code")
    private fun tell(c: Context, needs: List<String>) {
        val told = runCatching { JSONObject(p(c).getString("told", "{}")!!).let { j -> j.keys().asSequence().associateWith { j.getLong(it) } } }.getOrDefault(emptyMap())
        val (n, fresh) = CareRules.needs(told, needs, System.currentTimeMillis())
        if (n != told) p(c).edit().putString("told", JSONObject(n).toString()).apply()
        if (needs.isEmpty()) unsay(c, "needs")
        fresh.minByOrNull { NEEDS.indexOf(it) }?.let { say(c, "needs", tr("The spare phone needs your help", "Das Zweittelefon braucht deine Hilfe"), need(it)) }
    }
    private fun need(k: String) = when (k) {
        "reader" -> tr("Its screen reader is off, so it can't read CamAPS. On the spare phone open Gluco and switch it on under Phones. Go by CamAPS or the pump.", "Der Bildschirmleser ist aus, es kann CamAPS nicht lesen. Öffne auf dem Zweittelefon Gluco und schalte ihn unter Telefone ein. Richte dich nach CamAPS oder der Pumpe.")
        "locked" -> tr("It is locked and can't read CamAPS. Unlock the spare phone once. Go by CamAPS or the pump.", "Es ist gesperrt und kann CamAPS nicht lesen. Entsperre das Zweittelefon einmal. Richte dich nach CamAPS oder der Pumpe.")
        "camaps" -> tr("It couldn't read CamAPS again by itself. Open CamAPS on the spare phone and look at what it shows. Go by CamAPS or the pump.", "Es konnte CamAPS nicht von selbst wieder lesen. Öffne CamAPS auf dem Zweittelefon und sieh nach, was dort steht. Richte dich nach CamAPS oder der Pumpe.")
        "server" -> tr("Moonbase Server doesn't run there and couldn't be started. Open Moonbase Server on the spare phone and press \"Keep running in the background\".", "Moonbase Server läuft dort nicht und ließ sich nicht starten. Öffne Moonbase Server auf dem Zweittelefon und drücke „Keep running in the background“.")
        "wifi" -> tr("It has no Wi-Fi. Switch Wi-Fi on there: no app may do that.", "Es hat kein WLAN. Schalte dort das WLAN ein: Das darf keine App.")
        else -> tr("Its code has changed or its clock is wrong. Check the clock there, or connect the two phones again.", "Der Code hat sich geändert oder die Uhr geht falsch. Prüfe dort die Uhrzeit oder verbinde die beiden Telefone neu.")
    }

    private fun silence(c: Context) = p(c).getString("silence", null)?.split(",")?.takeIf { it.size == 3 }?.let { CareRules.Silence(it[0].toLong(), it[1].toInt(), it[2] == "true") } ?: CareRules.Silence()
    private fun keep(c: Context, s: CareRules.Silence) = p(c).edit().putString("silence", "${s.since},${s.misses},${s.told}").apply()
    private fun answered(c: Context, level: Int, charging: Boolean) {
        val s = silence(c); val (n, what) = CareRules.silence(s, System.currentTimeMillis(), true, true)
        if (n != s) keep(c, n)
        fix(c, "address", "search", false) {}
        p(c).edit().putString("way", "").apply()
        if (what == "back") {
            // it was gone, perhaps empty: then "charged" is worth a message too
            if (level in 0..79) p(c).edit().putString("battery", "${level <= 20},${level <= 10},$charging,true").apply()
            say(c, "silent", tr("The spare phone answers again", "Das Zweittelefon antwortet wieder"), if (level < 0) "" else tr("Battery $level %" + (if (charging) ", charging." else ", not charging."), "Akku $level %" + (if (charging) ", lädt." else ", lädt nicht.")))
        }
    }
    /** every 15 minutes: has the spare phone been heard? If not, ask it, and look whether its address changed. */
    private fun look(c: Context) {
        val r = report(p(c).getString("report", null))
        if (System.currentTimeMillis() - (r?.optLong("at") ?: 0) in 0 until 5 * MIN) return
        try { CamapsPeer.fetchChart(c); return } catch (e: Exception) {
            CamapsPeer.failed(c, e)
            // it did answer, only not with this code. One dropped answer is nothing: said when it stays so
            if (e.message == "wrong code") { if (lasting(c, "code", true, 30 * MIN)) tell(c, listOf("code")); return }
        }
        val way = CamapsPeer.way(c); val s = silence(c); val before = CamapsPeer.sentAt(c)
        p(c).edit().putString("way", way).apply()
        if (way == "home" && s.misses >= 1) fix(c, "address", "search", true) { CamapsPeer.find(c) }
        if (CamapsPeer.sentAt(c) != before) { runCatching { CamapsPeer.fetchChart(c) }; return }     // found at a new address
        val (n, what) = CareRules.silence(s, System.currentTimeMillis(), false, way in setOf("home", "tailscale", "outside"))
        if (n != s) keep(c, n)
        if (what != "silent") return
        val at = CamapsPeer.sentAt(c); val level = r?.optInt("level", -1) ?: -1; val charging = r?.optBoolean("charging") ?: false
        val heard = if (at <= 0) "" else android.text.format.DateUtils.formatDateTime(c, at, android.text.format.DateUtils.FORMAT_SHOW_TIME or android.text.format.DateUtils.FORMAT_SHOW_DATE or android.text.format.DateUtils.FORMAT_ABBREV_ALL).let { tr("Last heard: $it. ", "Zuletzt gehört: $it. ") }
        val why = if (r?.optBoolean("guard") == true && !charging) tr("It was protecting its battery at $level % and not charging: it sleeps deeply or is empty. Put it on the charger.", "Es schonte seinen Akku bei $level % und lud nicht: Es schläft tief oder ist leer. Bitte ans Ladegerät.") else when (CareRules.guess(level, charging)) {
            "empty" -> tr("Its battery was at $level % and not charging: it is probably empty. Put it on the charger.", "Der Akku war bei $level % und lud nicht: Es ist wahrscheinlich leer. Bitte ans Ladegerät.")
            "wifi" -> tr("Its battery was at $level %" + (if (charging) " and charging" else "") + ": it probably lost the Wi-Fi or is switched off.", "Der Akku war bei $level %" + (if (charging) " und lud" else "") + ": Es hat wahrscheinlich das WLAN verloren oder ist aus.")
            else -> tr("Its battery isn't known. Check that it is on and on the Wi-Fi.", "Der Akkustand ist nicht bekannt. Sieh nach, ob es an und im WLAN ist.")
        }
        say(c, "silent", tr("The spare phone doesn't answer", "Das Zweittelefon antwortet nicht"), heard + why + tr(" Go by CamAPS or the pump.", " Richte dich nach CamAPS oder der Pumpe."))
    }
    private fun report(s: String?) = s?.let { runCatching { JSONObject(it) }.getOrNull() }

    // ---- the messages ----
    private val IDS = mapOf("battery" to 1, "silent" to 2, "needs" to 3, "wifi" to 4)
    private fun tr(en: String, de: String) = if (Locale.getDefault().language == "de") de else en
    @Volatile private var waiting = false
    /** Put down first and shown by deliver(): while a glucose alarm rings nothing is shown, so the alarm stays the only thing there. */
    @Synchronized private fun say(c: Context, id: String, title: String, text: String) {
        val q = report(p(c).getString("queue", null)) ?: JSONObject()
        p(c).edit().putString("queue", q.put(id, JSONObject().put("title", title).put("text", text)).toString()).apply()
        deliver(c)
    }
    @Synchronized private fun unsay(c: Context, id: String) {
        report(p(c).getString("queue", null))?.takeIf { it.has(id) }?.let { it.remove(id); p(c).edit().putString("queue", it.toString()).apply() }
        c.getSystemService(NotificationManager::class.java).cancel("care", IDS.getValue(id))
    }
    @Synchronized fun deliver(c: Context) {
        val q = report(p(c).getString("queue", null))?.takeIf { it.length() > 0 } ?: return
        if (Glucose.alarming(c)) { waiting = true; return }
        val nm = c.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, tr("Spare phone care", "Zweittelefon betreuen"), NotificationManager.IMPORTANCE_DEFAULT))
        for (id in q.keys().asSequence().toList()) {
            val j = q.getJSONObject(id); val n = IDS[id] ?: continue
            val open = if (id == "wifi") Intent(if (Build.VERSION.SDK_INT >= 29) Settings.Panel.ACTION_WIFI else Settings.ACTION_WIFI_SETTINGS) else Intent(c, MainActivity::class.java)
            val b = Notification.Builder(c, CHANNEL).setSmallIcon(io.github.albatrossassistent.app.R.drawable.ic_stat).setContentTitle(j.optString("title")).setContentText(j.optString("text"))
                .setStyle(Notification.BigTextStyle().bigText(j.optString("text"))).setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(c, 700 + n, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            runCatching { nm.notify("care", n, b.build()) }
        }
        p(c).edit().remove("queue").apply()
    }

    /** for the page */
    fun state(c: Context): JSONObject = JSONObject().put("on", on(c)).put("log", list(c)).put("needs", p(c).getString("needs", "")).put("way", p(c).getString("way", ""))
        .put("guard", Guard.wanted(c)).put("silent", silence(c).told).put("report", report(p(c).getString("report", null)) ?: JSONObject.NULL).also { if (spare(c)) it.put("own", report(c)) }
}

class CareJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Thread { runCatching { Caretaker.tick(applicationContext) }; jobFinished(params, false) }.start()
        return true
    }
    override fun onStopJob(params: JobParameters) = false
}
