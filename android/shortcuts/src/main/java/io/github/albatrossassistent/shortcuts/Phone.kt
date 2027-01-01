package io.github.albatrossassistent.shortcuts

import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.location.Geocoder
import android.location.Location
import android.location.LocationManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.StatFs
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.KeyEvent
import android.widget.Toast
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.Tasks
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt

/** The phone: its values ({battery}, {wifi} ...) and what a step does. A step that isn't allowed says what to allow. */
object Phone : Host {
    private val c: Context get() = Engine.app
    private val ui = Handler(Looper.getMainLooper())
    private inline fun <reified T> sys(): T = c.getSystemService(T::class.java)
    @Volatile var top = ""; @Volatile var lux = -1.0
    val RINGERS = mapOf(AudioManager.RINGER_MODE_SILENT to "silent", AudioManager.RINGER_MODE_VIBRATE to "vibrate", AudioManager.RINGER_MODE_NORMAL to "normal")

    override fun global(name: String) = Store.get(name)
    override fun setGlobal(name: String, value: String?) { val was = Store.get(name); if (was == value) return; Store.set(name, value); Engine.event("var", mapOf("name" to name, "value" to (value ?: ""), "before" to (was ?: ""))); Home.refresh(c) }
    override fun own(owner: String, name: String) = Store.own(owner, name)
    override fun setOwn(owner: String, name: String, value: String?) { if (Store.own(owner, name) != value) { Store.setOwn(owner, name, value); Home.refresh(c) } }
    override fun mins(state: String): Double? = if (state in Sugar.STATES) { Gluco.now(c)?.let { s -> s.start(state)?.let { (System.currentTimeMillis() - it) / 60_000.0 } } ?: States.mins(state) } else if (state in SkiDay.STATES) Ski.start(c, state)?.let { (System.currentTimeMillis() - it) / 60_000.0 } ?: States.mins(state) else States.mins(state)
    override fun app(id: String, what: String) = if (what == "open") top == id else runCatching { c.packageManager.getPackageInfo(id, 0) }.isSuccess
    override fun flowIs(id: String, what: String) = if (what == "on") Store.flow(id)?.optBoolean("on", true) == true else Engine.isRunning(id)
    /** what a button hands on: a sub-shortcut knows the variables of the shortcut that showed the button */
    fun hand(flow: String, run: Run) = if (Store.flow(flow)?.optBoolean("sub") == true) run.all() else emptyMap()
    override fun place(id: String) = Places.at(id)
    override fun flow(id: String) = Store.flow(id)
    override fun holiday(d: LocalDate) = DayOff.on(d)
    override fun plug(c: JSONObject) = Plug.ask(this.c, c)
    override fun now(): ZonedDateTime = ZonedDateTime.now()
    override fun sleep(ms: Long) = Thread.sleep(ms)

    // ---------- values ----------
    /** the names the page lists under Data, with what they are now */
    val LIVE = listOf("time", "date", "weekday", "hour", "minute", "battery", "charging", "battery_temp", "network", "wifi", "ip", "airplane", "bluetooth", "headphones", "screen", "locked", "app", "app_name", "volume", "volume_ring", "ringer", "dnd", "brightness", "dark",
        "place", "lat", "lon", "accuracy", "altitude", "speed", "steps", "light", "music", "artist", "playing", "notif_app", "notif_title", "notif_text", "event", "event_start", "event_place", "storage_free", "memory_free", "uptime", "phone", "android", "holiday", "moving", "alarm_next", "alarm_in") + Used.NAMES + States.PHONE.filter { it !in setOf("bluetooth", "airplane", "dnd", "charging", "dark", "locked", "playing", "headphones") } + Sugar.NAMES + SkiDay.NAMES + SkiDay.STATES

    override fun none(name: String): String? = if (name in Sugar.NAMES && Gluco.now(c)?.na(name) == true) "N/A" else null
    override fun live(name: String): String? = try { value(name) } catch (_: Exception) { "" }
    private fun fmt(p: String) = DateTimeFormatter.ofPattern(p, Locale.getDefault()).format(ZonedDateTime.now())
    private fun yes(b: Boolean) = if (b) "true" else "false"
    private fun battery(): Intent? = c.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    private fun pct(s: Int): String { val a = sys<AudioManager>(); return "${(a.getStreamVolume(s) * 100.0 / a.getStreamMaxVolume(s)).roundToInt()}" }
    private fun caps() = sys<ConnectivityManager>().let { it.getNetworkCapabilities(it.activeNetwork) }
    private fun gb(b: Long) = "%.1f".format(Locale.US, b / 1e9)
    private fun value(n: String): String? = when (n) {
        "time" -> fmt("HH:mm"); "date" -> LocalDate.now().toString(); "weekday" -> fmt("EEEE"); "hour" -> "${LocalTime.now().hour}"; "minute" -> "${LocalTime.now().minute}"
        "battery" -> battery()?.let { "${it.getIntExtra(BatteryManager.EXTRA_LEVEL, 0) * 100 / it.getIntExtra(BatteryManager.EXTRA_SCALE, 100)}" }
        "charging" -> yes((battery()?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0)
        "battery_temp" -> battery()?.let { Text.show(it.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0) }
        "network" -> caps().let { when { it == null -> "none"; it.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"; it.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "mobile"; it.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "cable"; else -> "other" } }
        "wifi" -> if (caps()?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) != true) "" else @Suppress("DEPRECATION") c.applicationContext.getSystemService(WifiManager::class.java).connectionInfo?.ssid?.trim('"')?.takeIf { it != WifiManager.UNKNOWN_SSID } ?: ""
        "ip" -> sys<ConnectivityManager>().let { it.getLinkProperties(it.activeNetwork) }?.linkAddresses?.map { it.address }?.firstOrNull { it is java.net.Inet4Address }?.hostAddress ?: ""
        "airplane" -> yes(Settings.Global.getInt(c.contentResolver, Settings.Global.AIRPLANE_MODE_ON, 0) == 1)
        "bluetooth" -> yes(Settings.Global.getInt(c.contentResolver, "bluetooth_on", 0) == 1)
        "headphones" -> yes(sys<AudioManager>().getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type in setOf(3, 4, 7, 8, 11, 22, 26) })        // wired, Bluetooth, USB, LE audio
        "screen" -> if (sys<PowerManager>().isInteractive) "on" else "off"
        "locked" -> yes(sys<KeyguardManager>().isKeyguardLocked)
        "app" -> top; "app_name" -> if (top.isEmpty()) "" else appName(top)
        "volume" -> pct(AudioManager.STREAM_MUSIC); "volume_ring" -> pct(AudioManager.STREAM_RING)
        "ringer" -> RINGERS[sys<AudioManager>().ringerMode]
        "dnd" -> yes(sys<NotificationManager>().currentInterruptionFilter.let { it != NotificationManager.INTERRUPTION_FILTER_ALL && it != NotificationManager.INTERRUPTION_FILTER_UNKNOWN })
        "brightness" -> "${Settings.System.getInt(c.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 0) * 100 / 255}"
        "dark" -> yes(c.resources.configuration.uiMode and 0x30 == 0x20)
        "place" -> Places.here().joinToString(", ") { it.optString("name") }
        "lat" -> lastPlace()?.let { "%.6f".format(Locale.US, it.latitude) } ?: ""; "lon" -> lastPlace()?.let { "%.6f".format(Locale.US, it.longitude) } ?: ""
        "accuracy" -> lastPlace()?.let { "${it.accuracy.roundToInt()}" } ?: ""; "altitude" -> lastPlace()?.takeIf { it.hasAltitude() }?.let { "${it.altitude.roundToInt()}" } ?: ""
        "speed" -> lastPlace()?.takeIf { it.hasSpeed() && System.currentTimeMillis() - it.time < 60_000 }?.let { "${(it.speed * 3.6).roundToInt()}" } ?: ""
        "steps" -> if (steps >= 0) "$steps" else ""; "light" -> if (lux >= 0) Text.show(lux.roundToInt().toDouble()) else ""
        "music" -> Notes.song()?.first ?: ""; "artist" -> Notes.song()?.second ?: ""; "playing" -> yes(Notes.song()?.third ?: sys<AudioManager>().isMusicActive)
        "notif_app" -> Notes.last["app"]?.let(::appName) ?: ""; "notif_title" -> Notes.last["title"] ?: ""; "notif_text" -> Notes.last["text"] ?: ""
        "event" -> nextEvent()?.get("title") ?: ""; "event_start" -> nextEvent()?.get("start") ?: ""; "event_place" -> nextEvent()?.get("place") ?: ""
        "storage_free" -> gb(StatFs(Environment.getDataDirectory().path).availableBytes)
        "memory_free" -> gb(android.app.ActivityManager.MemoryInfo().also { sys<android.app.ActivityManager>().getMemoryInfo(it) }.availMem)
        "uptime" -> "${SystemClock.elapsedRealtime() / 3600_000} h"; "phone" -> Build.MODEL; "android" -> Build.VERSION.RELEASE
        "screen_time", "unlocks", "apps_today", "screen_week" -> Used.value(c, n)
        "holiday" -> DayOff.on(LocalDate.now()); "moving" -> Moving.now()
        else -> if (n in Sugar.NAMES) Gluco.value(c, n) else if (n in SkiDay.NAMES || n in SkiDay.STATES) Ski.value(c, n) else if (n.endsWith("_for") && n.dropLast(4) in States.ALL) mins(n.dropLast(4))?.let { "${it.toInt()}" } ?: "" else States.value(n)
    }
    fun appName(p: String): String = try { c.packageManager.getApplicationLabel(c.packageManager.getApplicationInfo(p, 0)).toString() } catch (_: Exception) { p }
    @SuppressLint("MissingPermission") fun lastPlace(): Location? { if (!Allow.has(c, "location")) return null; val m = sys<LocationManager>(); return m.getProviders(true).mapNotNull { runCatching { m.getLastKnownLocation(it) }.getOrNull() }.maxByOrNull { it.time } }

    /** the step counter counts since the phone started; today's steps are what came since midnight (or since it was first asked) */
    var steps = -1; private set
    fun countSteps(total: Int): Int {
        val p = Engine.prefs(); val day = LocalDate.now().toString(); var base = p.getInt("stepBase", -1); var had = p.getInt("stepHad", 0)
        if (p.getString("stepDay", "") != day) { base = total; had = 0 } else if (total < base) { base = 0; had = p.getInt("stepNow", 0) }             // restarted: the counter began again
        val n = had + total - base; p.edit().putString("stepDay", day).putInt("stepBase", base).putInt("stepHad", had).putInt("stepNow", n).apply(); steps = n; return n
    }
    private fun nextEvent() = if (Allow.has(c, "calendar")) events(ZonedDateTime.now(), ZonedDateTime.now().plusDays(7)).firstOrNull { it["begin"]!!.toLong() > System.currentTimeMillis() } else null
    fun events(from: ZonedDateTime, to: ZonedDateTime): List<Map<String, String>> {
        val u = CalendarContract.Instances.CONTENT_URI.buildUpon().also { ContentUris.appendId(it, from.toInstant().toEpochMilli()); ContentUris.appendId(it, to.toInstant().toEpochMilli()) }.build(); val out = ArrayList<Map<String, String>>()
        runCatching { c.contentResolver.query(u, arrayOf(CalendarContract.Instances.TITLE, CalendarContract.Instances.BEGIN, CalendarContract.Instances.EVENT_LOCATION, CalendarContract.Instances.ALL_DAY), null, null, "begin ASC")?.use { q -> while (q.moveToNext() && out.size < 100) if (q.getInt(3) == 0)
            out += mapOf("title" to (q.getString(0) ?: ""), "begin" to "${q.getLong(1)}", "place" to (q.getString(2) ?: ""), "start" to DateTimeFormatter.ofPattern("EEE HH:mm", Locale.getDefault()).format(java.time.Instant.ofEpochMilli(q.getLong(1)).atZone(from.zone))) } }
        return out
    }

    // ---------- steps ----------
    fun toast(s: String) = show(Lang.t(s))
    /** the user's own words, never translated */
    fun show(t: String) { ui.post { Toast.makeText(c, t.take(300), Toast.LENGTH_LONG).show() } }
    fun need(what: String, name: String) { if (!Allow.has(c, what)) throw Problem("Allow “$name” first (Settings, What it may do)") }
    private fun open(i: Intent) {
        if (Engine.visible == 0) need("overlay", "Show over other apps")                 // Android stops apps in the background from opening something otherwise
        try { c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: ActivityNotFoundException) { throw Problem("No app on this phone can open that") } catch (_: SecurityException) { throw Problem("Android doesn't let this app open that") }
    }
    private fun level(run: Run, s: JSONObject, k: String = "level") = run.num(s, k, 50.0).roundToInt().coerceIn(0, 100)

    private fun dress(d: JSONObject, s: JSONObject, run: Run) { val r = Rules.pick(s.optJSONArray("rules"), run::fill); d.put("move", s.optString("move")).put("snd", s.optString("snd")).put("fx", r?.second?.ifEmpty { null } ?: s.optString("fx")); d.put("style", s.optString("style", "plain")).put("bg", r?.first?.ifEmpty { null } ?: s.optString("bg")).put("ruled", !r?.first.isNullOrEmpty()).put("hold", s.optDouble("hold", 0.0).let { if (it.isNaN()) 0.0 else it }).put("buzz", s.optString("buzz", "auto")); for (k in Pop.LOOKS) if (s.has(k)) d.put(k, s.get(k)); if (!r?.first.isNullOrEmpty()) { d.put("bg2", ""); d.put("pic", "") } }
    override fun act(s: JSONObject, run: Run) {
        val save = s.optString("save").trim()
        fun keep(v: String) { if (save.isNotEmpty()) run.put(save, v) }
        when (val k = s.optString("k")) {
            // show
            "notify" -> { need("notifications", "Notifications"); Live.notify(c, run.name, s, run) }
            "notifyoff" -> Live.off(c, run.str(s, "id").ifBlank { run.name })
            "popup" -> { val r = Pop.ask(c, JSONObject().put("kind", "popup").put("title", run.shown(s, "title")).put("text", run.shown(s, "text")).put("icon", s.optString("icon")).put("color", s.optString("color")).put("pos", s.optString("pos", "center")).also { dress(it, s, run) }.put("buttons", filled(s, "buttons", run)), run.num(s, "secs", 0.0), run); keep(r?.optString("v") ?: ""); r?.optString("flow")?.takeIf { it.isNotEmpty() }?.let { Engine.start(it, "pop-up of ${run.name}", hand(it, run)) } }
            "ask" -> { val kind = s.optString("what", "text"); val r = Pop.ask(c, JSONObject().put("kind", "popup").put("title", run.shown(s, "title")).put("text", run.shown(s, "text")).put("icon", s.optString("icon")).put("color", s.optString("color")).put("pos", s.optString("pos", "center")).also { dress(it, s, run) }.put("ask", kind).put("preset", run.str(s, "preset"))
                    .put("options", org.json.JSONArray(run.str(s, "options").split("\n").map { it.trim() }.filter { it.isNotEmpty() })), run.num(s, "secs", 0.0), run)
                run.vars["ok"] = yes(r != null && !r.optBoolean("cancel")); if (r != null && !r.optBoolean("cancel")) run.put(save.ifEmpty { "answer" }, r.optString("v")) else if (s.optBoolean("must")) throw Stopped() else run.put(save.ifEmpty { "answer" }, "") }
            "toast" -> show(run.shown(s, "text"))
            "chip" -> { need("notifications", "Notifications"); Live.chip(c, run.name, s, run) }
            "chipoff" -> Live.chipOff(c, run.str(s, "id").ifBlank { run.name })
            "screen" -> Pop.screen(c, s.optString("screen"), s.optString("as", "full"), s.optBoolean("lock"), run.all(), s.optString("move").takeIf { it != "own" } ?: "", s.optBoolean("swap"), s.optString("snd"))
            "screenoff" -> Pop.closeAll()
            "say" -> if (s.has("out")) aloud(s, run) else say(run.str(s, "text"), s.optString("lang"))
            // phone
            "ring" -> { val m = s.optString("mode", "vibrate"); if (m != "normal" || !Allow.has(c, "policy")) need("policy", "Ring mode and Do not disturb"); sys<AudioManager>().ringerMode = RINGERS.entries.first { it.value == m }.key }
            // never "total silence": that would also silence alarms, a diabetes alarm too
            "dnd" -> { need("policy", "Ring mode and Do not disturb"); sys<NotificationManager>().setInterruptionFilter(when (s.optString("mode", "priority")) { "off" -> NotificationManager.INTERRUPTION_FILTER_ALL; "alarms" -> NotificationManager.INTERRUPTION_FILTER_ALARMS; else -> NotificationManager.INTERRUPTION_FILTER_PRIORITY }) }
            "vol" -> { val st = when (s.optString("stream")) { "ring" -> AudioManager.STREAM_RING; "notification" -> AudioManager.STREAM_NOTIFICATION; "call" -> AudioManager.STREAM_VOICE_CALL; else -> AudioManager.STREAM_MUSIC }; val a = sys<AudioManager>(); val l = level(run, s); if (st == AudioManager.STREAM_RING && l == 0) need("policy", "Ring mode and Do not disturb")
                a.setStreamVolume(st, (l * a.getStreamMaxVolume(st) / 100.0).roundToInt().coerceAtLeast(if (Build.VERSION.SDK_INT >= 28) a.getStreamMinVolume(st) else 0), 0) }
            "bright" -> { need("settings", "Change phone settings"); val r = c.contentResolver; val auto = s.optString("mode") == "auto"; Settings.System.putInt(r, Settings.System.SCREEN_BRIGHTNESS_MODE, if (auto) 1 else 0); if (!auto) Settings.System.putInt(r, Settings.System.SCREEN_BRIGHTNESS, (level(run, s) * 2.55).roundToInt().coerceAtLeast(1)) }
            "timeout" -> { need("settings", "Change phone settings"); Settings.System.putInt(c.contentResolver, Settings.System.SCREEN_OFF_TIMEOUT, (run.num(s, "secs", 60.0) * 1000).toInt().coerceIn(5000, 24 * 3600_000)) }
            "rotate" -> { need("settings", "Change phone settings"); Settings.System.putInt(c.contentResolver, Settings.System.ACCELEROMETER_ROTATION, if (s.optString("on", "on") == "on") 1 else 0) }
            "torch" -> torch(s.optString("on", "toggle"))
            "vibrate" -> { val p = run.str(s, "pattern", "300").split(",", " ").mapNotNull { it.trim().toLongOrNull()?.coerceIn(0, 10_000) }.take(40); if (p.isNotEmpty()) @Suppress("DEPRECATION") c.getSystemService(Vibrator::class.java).vibrate(VibrationEffect.createWaveform(longArrayOf(0) + p, -1), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()) }
            "sound" -> if (Tones.has(s.optString("sound"))) Tones.step(s.optString("sound")) else sound(s.optString("sound", "notification"), s.optBoolean("loud"), run.num(s, "secs", 5.0), s.optBoolean("soft"), s.optString("tone"))
            "soundoff" -> hush()
            "media" -> media(s.optString("key", "playpause"))
            "app" -> { val p = s.optString("app"); open(c.packageManager.getLaunchIntentForPackage(p) ?: throw Problem("That app isn't on this phone")) }
            "url" -> { val u = run.str(s, "url").trim(); open(Intent(Intent.ACTION_VIEW, Uri.parse(if (Regex("^[a-zA-Z][a-zA-Z0-9+.-]*:").containsMatchIn(u)) u else "https://$u"))) }
            "settings" -> open(Intent(PANELS[s.optString("panel", "wifi")] ?: Settings.ACTION_SETTINGS).also { if (s.optString("panel") == "me") it.data = Uri.parse("package:${c.packageName}") })
            "alarm" -> { val m = Check.mins(run.str(s, "at")) ?: throw Problem("The alarm needs a time like 07:30"); open(Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, m / 60).putExtra(AlarmClock.EXTRA_MINUTES, m % 60).putExtra(AlarmClock.EXTRA_MESSAGE, run.str(s, "label")).putExtra(AlarmClock.EXTRA_SKIP_UI, true)) }
            "timer" -> open(Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, run.num(s, "secs", 60.0).toInt().coerceIn(1, 86400)).putExtra(AlarmClock.EXTRA_MESSAGE, run.str(s, "label")).putExtra(AlarmClock.EXTRA_SKIP_UI, true))
            "dial" -> open(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", run.str(s, "number"), null)))
            "sms" -> open(Intent(Intent.ACTION_SENDTO, Uri.fromParts("smsto", run.str(s, "number"), null)).putExtra("sms_body", run.str(s, "text")))
            "share" -> open(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, run.str(s, "text")), null))
            "copy" -> { val t = run.str(s, "text"); onMain { sys<ClipboardManager>().setPrimaryClip(ClipData.newPlainText("Shortcuts", t)) } }
            "sysset" -> sysset(s.optString("ns", "system"), run.str(s, "key").trim(), run.str(s, "value"))
            "nav" -> (Access.me ?: throw Problem("Switch on “Moonbase Shortcuts” under Accessibility first")).go(s.optString("what", "home"))
            "tap" -> { val t = run.str(s, "text"); val end = System.currentTimeMillis() + 5000               // a page that was just opened needs a moment
                while (!(Access.me ?: throw Problem("Switch on “Moonbase Shortcuts” under Accessibility first")).tap(t)) { if (t.isBlank() || System.currentTimeMillis() > end) throw Problem("“$t” isn't on the screen"); if (run.stopped) throw Stopped(); Thread.sleep(300) } }
            "swipe" -> gesture(s, run)
            "ski" -> Ski.act(c, s, run, ::open)
            "wallpaper" -> More.wallpaper(c, s, run)
            "photo" -> keep(Capture.ask(c, JSONObject().put("mode", "photo").put("lens", s.optString("lens", "back")).put("secs", run.num(s, "secs", 2.0)).put("name", run.str(s, "name")).put("gallery", s.optBoolean("gallery")), run, ::open).ifEmpty { throw Problem("No photo was taken") })
            "record" -> keep(Capture.ask(c, JSONObject().put("mode", "record").put("secs", run.num(s, "secs", 60.0)).put("name", run.str(s, "name")).put("gallery", s.optBoolean("gallery")), run, ::open).ifEmpty { throw Problem("Nothing was recorded") })
            "listen" -> { val t = Capture.ask(c, JSONObject().put("mode", "speech").put("title", run.str(s, "title")).put("lang", s.optString("lang")), run, ::open); run.vars["ok"] = yes(t.isNotEmpty()); run.put(save.ifEmpty { "answer" }, t) }
            "smssend" -> More.sms(c, run.str(s, "number"), run.str(s, "text"), run)
            "contact" -> More.contact(c, run.str(s, "name"), run, save)
            "plugin" -> Plug.fire(c, s, run)
            "js" -> Script.run(c, s.optString("code"), run, save)
            "clearnotif" -> { need("notifaccess", "Read notifications"); Notes.clear(s.optString("app"), run.str(s, "text")) }
            "intent" -> intent(s, run)
            "tile" -> {}
            // data
            "locate" -> locate(s.optString("how", "good"), run)
            "address" -> address(run, save)
            "pcwin" -> { val l = pc().call("POST", "/pc/desk", JSONObject().put("t", "windows"), 30_000).optJSONArray("windows"); val w = run.str(s, "name").trim(); if (w.isEmpty()) throw Problem("Which program?")
                run.put(save.ifEmpty { "open" }, if (Run.list(l).any { it.optString("title").contains(w, true) }) "true" else "false") }
            "weather" -> { locate("good", run); Extra.weather(run, save) }
            "travel" -> { locate("best", run); Extra.travel(run, s, save) }
            "event" -> open(Extra.event(run, s))
            "watch" -> Extra.watch(run, s, save)
            "scan" -> { val t = if (s.optString("what", "qr") == "qr") Extra.code(c) else Capture.ask(c, JSONObject().put("mode", "photo").put("lens", "back").put("secs", 0.0).put("name", ""), run, ::open).let { f -> if (f.isEmpty()) "" else try { Extra.words(c, f) } finally { File(f).delete() } }; run.put(save.ifEmpty { "scan" }, t) }
            "ai" -> run.put(save.ifEmpty { "answer" }, Extra.aiStep(run, s))
            "home" -> { val t = Extra.home(run, s); if (s.optString("do") == "state") run.put(save.ifEmpty { "state" }, t) }
            "http" -> http(s, run, save)
            "feed" -> Extra.feed(run, s, save)
            "later" -> { Later.add(s.optString("flow"), Later.moment(run.str(s, "at").ifBlank { "10" }, ZonedDateTime.now()), Run.pairs(run.str(s, "with"))); Engine.soon { Engine.tick() } }
            "file" -> file(s, run, ::keep)
            "enable" -> { Store.switchFlow(s.optString("flow"), s.optString("on", "on") == "on"); Engine.refresh() }
            // the PC
            "pc" -> pcDo(s, run)
            "pcrun" -> pc().call("POST", "/pc/shortcuts", JSONObject().put("action", "run").put("id", s.optString("id")), 120_000)
            "pcwake" -> wake()
            else -> throw Problem("This version doesn't know the step “$k”. Update the app.")
        }
    }
    /** taps, holds and swipes; positions in percent of the screen */
    private fun gesture(s: JSONObject, run: Run) {
        val a = Access.me ?: throw Problem("Switch on “Moonbase Shortcuts” under Accessibility first"); fun p(k: String, d: Double) = run.num(s, k, d).coerceIn(0.0, 100.0)
        val ok = when (s.optString("what", "up")) { "up" -> a.draw(50.0, 75.0, 50.0, 25.0, 250); "down" -> a.draw(50.0, 25.0, 50.0, 75.0, 250); "left" -> a.draw(85.0, 50.0, 15.0, 50.0, 250); "right" -> a.draw(15.0, 50.0, 85.0, 50.0, 250)
            "tap" -> a.draw(p("x", 50.0), p("y", 50.0), null, null, 60); "hold" -> a.draw(p("x", 50.0), p("y", 50.0), null, null, 900); else -> a.draw(p("x", 50.0), p("y", 75.0), p("x2", 50.0), p("y2", 25.0), run.num(s, "ms", 300.0).toLong().coerceIn(30, 10_000)) }
        if (!ok) throw Problem("Android didn't do that")
    }
    private fun filled(s: JSONObject, k: String, run: Run) = org.json.JSONArray(Run.list(s.optJSONArray(k)).map { JSONObject().put("text", run.str(it, "text")).put("flow", it.optString("flow")) })
    private fun <T> onMain(f: () -> T): T { if (Looper.myLooper() == Looper.getMainLooper()) return f(); var r: Result<T>? = null; val l = CountDownLatch(1); ui.post { r = runCatching(f); l.countDown() }; l.await(10, TimeUnit.SECONDS); return (r ?: throw Problem("The phone was too busy")).getOrThrow() }

    private val PANELS = mapOf("wifi" to (if (Build.VERSION.SDK_INT >= 29) Settings.Panel.ACTION_WIFI else Settings.ACTION_WIFI_SETTINGS), "internet" to (if (Build.VERSION.SDK_INT >= 29) Settings.Panel.ACTION_INTERNET_CONNECTIVITY else Settings.ACTION_WIRELESS_SETTINGS), "bluetooth" to Settings.ACTION_BLUETOOTH_SETTINGS, "nfc" to Settings.ACTION_NFC_SETTINGS,
        "airplane" to Settings.ACTION_AIRPLANE_MODE_SETTINGS, "location" to Settings.ACTION_LOCATION_SOURCE_SETTINGS, "sound" to Settings.ACTION_SOUND_SETTINGS, "display" to Settings.ACTION_DISPLAY_SETTINGS, "battery" to Intent.ACTION_POWER_USAGE_SUMMARY, "hotspot" to "android.settings.TETHER_SETTINGS", "all" to Settings.ACTION_SETTINGS)

    private var torchOn = false
    private val torchSeen by lazy { sys<CameraManager>().registerTorchCallback(object : CameraManager.TorchCallback() { override fun onTorchModeChanged(id: String, on: Boolean) { torchOn = on } }, ui) }
    private fun torch(how: String) { val m = sys<CameraManager>(); torchSeen; if (how == "toggle") Thread.sleep(80); val id = m.cameraIdList.firstOrNull { m.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true } ?: throw Problem("This phone has no torch"); try { m.setTorchMode(id, if (how == "toggle") !torchOn else how == "on") } catch (_: Exception) { throw Problem("The camera is in use, so the torch can't be switched") } }

    private class Playing(val stop: () -> Unit, val volume: (Float) -> Unit)
    @Volatile private var playing: Playing? = null
    /** a shortcut itself plays something as an alarm: that is no alarm clock */
    @Volatile var loud = false; private set
    private fun hush() = onMain { playing?.let { runCatching(it.stop) }; playing = null; loud = false }
    /** what: one of the phone's usual three, one of the app's own (Rings.kt), or "own" with the address of a tone on this phone. soft: it grows louder over half a minute */
    private fun sound(what: String, loud: Boolean, secs: Double, soft: Boolean = false, tone: String = "") {
        fun sugar() = live("glucose_alarm") == "true"
        if (sugar()) return                     // never into Gluco's alarm, and quiet as soon as it begins
        val usage = if (loud) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_MEDIA; val own = if (Rings.has(what)) Rings.track(what, usage) else null
        val p = onMain {
            playing?.let { runCatching(it.stop) }; playing = null
            val n = if (own != null) Playing({ try { own.stop() } finally { own.release() } }, { own.setVolume(it) }) else {
                val type = when (what) { "alarm", "own" -> RingtoneManager.TYPE_ALARM; "ringtone" -> RingtoneManager.TYPE_RINGTONE; else -> RingtoneManager.TYPE_NOTIFICATION }
                val mine = if (what == "own" && Regex("content://(media|settings)/.*").matches(tone)) runCatching { RingtoneManager.getRingtone(c, Uri.parse(tone))?.takeIf { it.getTitle(c) != null && there(tone) } }.getOrNull() else null      // a tone that is gone: the usual alarm
                val r = mine ?: RingtoneManager.getRingtone(c, RingtoneManager.getActualDefaultRingtoneUri(c, type) ?: RingtoneManager.getDefaultUri(type)) ?: throw Problem("The phone has no such sound")
                r.audioAttributes = AudioAttributes.Builder().setUsage(usage).build(); if (Build.VERSION.SDK_INT >= 28 && what != "notification") r.isLooping = true
                Playing({ r.stop() }, { if (Build.VERSION.SDK_INT >= 28) r.volume = it }).also { if (soft) it.volume(.06f); r.play() }
            }
            if (own != null) { if (soft) n.volume(.06f); own.play() }
            this.loud = loud; playing = n; n
        }
        val end = SystemClock.elapsedRealtime() + (secs.coerceIn(1.0, 600.0) * 1000).toLong(); val from = SystemClock.elapsedRealtime()
        fun over() = onMain { if (playing === p) { runCatching(p.stop); playing = null; this.loud = false } }
        Thread({ var look = 0; while (playing === p) { val now = SystemClock.elapsedRealtime(); if (now >= end || (++look % 8 == 0 && sugar())) { over(); break }
            if (soft && now - from < 31_000) onMain { if (playing === p) p.volume((.06f + .94f * (now - from) / 30_000f).coerceAtMost(1f)) }; Thread.sleep(minOf(250L, maxOf(1L, end - now))) } }, "sound").start()
    }
    private fun there(u: String) = runCatching { c.contentResolver.openAssetFileDescriptor(Uri.parse(u), "r")?.use { true } }.getOrNull() == true
    /** in the editor: a few seconds of it, to choose by ear */
    fun hear(what: String, tone: String) { if (Tones.has(what)) Tones.step(what) else sound(what, false, 6.0, false, tone) }
    private fun media(k: String) { val code = when (k) { "next" -> KeyEvent.KEYCODE_MEDIA_NEXT; "prev" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS; "play" -> KeyEvent.KEYCODE_MEDIA_PLAY; "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE; "stop" -> KeyEvent.KEYCODE_MEDIA_STOP; else -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE }; val a = sys<AudioManager>(); a.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code)); a.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code)) }

    private var tts: TextToSpeech? = null
    /** reading aloud with the rules of the step. Never into an alarm: when one begins it is quiet at once */
    private fun aloud(s: JSONObject, run: Run) {
        var t = run.str(s, "text"); if (s.optBoolean("plain")) t = Talk.aloud(t, Lang.t("a link")); var told = 0L; var sugar = false
        fun alarm(): Boolean { val n = System.currentTimeMillis(); if (n - told > 2000) { told = n; sugar = live("glucose_alarm") == "true" }; return sugar || Notes.rings() || States.sounds() }
        fun no() = alarm() || !s.optBoolean("calls") && live("in_call") == "true" || s.optString("out") == "head" && live("headphones") != "true"
        if (t.isBlank() || !s.optBoolean("silent") && sys<AudioManager>().ringerMode != AudioManager.RINGER_MODE_NORMAL) return
        val a = sys<AudioManager>(); val f = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()).build()
        var asked = false
        try { say(t, s.optString("lang"), s.optString("voice"), when (s.optString("speed")) { "slow" -> .75f; "fast" -> 1.3f; "faster" -> 1.7f; else -> 1f }, when (s.optString("pitch")) { "low" -> .75f; "high" -> 1.35f; else -> 1f }) { no().also { if (!it && !asked) { asked = true; a.requestAudioFocus(f) } } } } finally { if (asked) a.abandonAudioFocusRequest(f) }
    }
    private fun voice(): TextToSpeech = tts ?: run { val l = CountDownLatch(1); var ok = false; val x = onMain { TextToSpeech(c) { ok = it == TextToSpeech.SUCCESS; l.countDown() } }; l.await(10, TimeUnit.SECONDS); if (!ok) throw Problem("This phone has no voice set up"); tts = x; x }
    /** the voices of the phone: [{ id, lang, net }] */
    fun voices(): JSONArray = JSONArray((voice().let { t -> var l = t.voices.orEmpty(); var n = 0; while (l.isEmpty() && n++ < 12) { Thread.sleep(400); l = runCatching { t.voices }.getOrNull().orEmpty() }; l }).filter { "notInstalled" !in it.features.orEmpty() }.sortedWith(compareBy({ it.isNetworkConnectionRequired }, { it.name })).map { JSONObject().put("id", it.name).put("lang", it.locale.toLanguageTag()).put("net", it.isNetworkConnectionRequired) })
    @Synchronized private fun say(text: String, lang: String, who: String = "", speed: Float = 1f, pitch: Float = 1f, no: (() -> Boolean)? = null) {
        if (text.isBlank() || no?.invoke() == true) return
        val t = voice(); fun usual(k: String) = Settings.Secure.getInt(c.contentResolver, k, 100).coerceIn(20, 400) / 100f
        t.setSpeechRate(usual("tts_default_rate") * speed); t.setPitch(usual("tts_default_pitch") * pitch)
        t.language = if (lang.isBlank()) Locale.getDefault() else Locale.forLanguageTag(lang); if (who.isNotEmpty()) t.voices.orEmpty().firstOrNull { it.name == who }?.let { t.voice = it }
        val done = CountDownLatch(1); val id = "s" + System.nanoTime()
        t.setOnUtteranceProgressListener(object : UtteranceProgressListener() { override fun onStart(i: String?) {}; override fun onDone(i: String?) { if (i == id) done.countDown() }; @Deprecated("needed") override fun onError(i: String?) { if (i == id) done.countDown() } })
        if (t.speak(text.take(3900), TextToSpeech.QUEUE_ADD, null, id) != TextToSpeech.SUCCESS) { tts = null; throw Problem("The voice didn't start") }
        try { val end = System.currentTimeMillis() + 300_000; while (!done.await(250, TimeUnit.MILLISECONDS)) if (no?.invoke() == true || System.currentTimeMillis() > end) { t.stop(); break } } catch (e: InterruptedException) { t.stop(); throw e }
    }
    private fun sysset(ns: String, key: String, v: String) {
        if (key.isEmpty()) throw Problem("Which setting? It needs a name")
        val ok = try { when (ns) { "secure" -> { need("secure", "System settings (from a PC)"); Settings.Secure.putString(c.contentResolver, key, v) }; "global" -> { need("secure", "System settings (from a PC)"); Settings.Global.putString(c.contentResolver, key, v) }; else -> { need("settings", "Change phone settings"); Settings.System.putString(c.contentResolver, key, v) } } } catch (e: Problem) { throw e } catch (_: Exception) { false }
        if (!ok) throw Problem("Android didn't accept the setting “$key”")
    }
    private fun intent(s: JSONObject, run: Run) {
        val i = Intent(); run.str(s, "action").trim().let { if (it.isNotEmpty()) i.action = it }; val data = run.str(s, "data").trim(); val type = run.str(s, "type").trim()
        if (data.isNotEmpty() && type.isNotEmpty()) i.setDataAndType(Uri.parse(data), type) else if (data.isNotEmpty()) i.data = Uri.parse(data) else if (type.isNotEmpty()) i.type = type
        val pkg = run.str(s, "pkg").trim(); val cls = run.str(s, "cls").trim(); if (pkg.isNotEmpty() && cls.isNotEmpty()) i.setClassName(pkg, if (cls.startsWith(".")) pkg + cls else cls) else if (pkg.isNotEmpty()) i.setPackage(pkg)
        for (l in run.str(s, "extras").lines()) { val n = l.substringBefore("=", "").trim(); if (n.isEmpty()) continue; val v = l.substringAfter("=").trim(); if (v == "true" || v == "false") i.putExtra(n, v == "true") else if (v.toIntOrNull() != null) i.putExtra(n, v.toInt()) else i.putExtra(n, v) }
        if (s.optString("to", "activity") == "broadcast") c.sendBroadcast(i) else open(i)
    }

    // ---------- data ----------
    @SuppressLint("MissingPermission")
    private fun locate(how: String, run: Run) {
        need("location", "Position"); if (Engine.visible == 0) need("bglocation", "Position all the time")
        val l = if (how == "last") lastPlace() else try { Tasks.await(LocationServices.getFusedLocationProviderClient(c).getCurrentLocation(CurrentLocationRequest.Builder().setPriority(if (how == "best") Priority.PRIORITY_HIGH_ACCURACY else Priority.PRIORITY_BALANCED_POWER_ACCURACY).setMaxUpdateAgeMillis(if (how == "best") 5_000 else 60_000).setDurationMillis(25_000).build(), null), 30, TimeUnit.SECONDS) } catch (e: InterruptedException) { throw e } catch (_: Exception) { null } ?: lastPlace()
        if (l == null) throw Problem("No position: is location switched on?")
        run.vars["lat"] = "%.6f".format(Locale.US, l.latitude); run.vars["lon"] = "%.6f".format(Locale.US, l.longitude); run.vars["accuracy"] = "${l.accuracy.roundToInt()}"; run.vars["map"] = "https://www.openstreetmap.org/?mlat=${run.vars["lat"]}&mlon=${run.vars["lon"]}#map=17/${run.vars["lat"]}/${run.vars["lon"]}"
    }
    private fun address(run: Run, save: String) {
        if (run.vars["lat"] == null) locate("good", run)
        val a = try { @Suppress("DEPRECATION") Geocoder(c).getFromLocation(run.vars["lat"]!!.toDouble(), run.vars["lon"]!!.toDouble(), 1)?.firstOrNull() } catch (_: Exception) { null } ?: throw Problem("No address found (it needs the internet)")
        run.vars["city"] = a.locality ?: a.subAdminArea ?: ""; run.vars["street"] = a.thoroughfare ?: ""; run.put(save.ifEmpty { "address" }, a.getAddressLine(0) ?: "")
    }
    private fun http(s: JSONObject, run: Run, save: String) {
        val u = run.str(s, "url").trim().let { if (it.startsWith("http://", true) || it.startsWith("https://", true)) it else "https://$it" }
        val m = s.optString("method", "GET"); val h = try { URL(u).openConnection() as HttpURLConnection } catch (_: Exception) { throw Problem("That isn't a web address") }
        try {
            h.requestMethod = m; h.connectTimeout = 15_000; h.readTimeout = (run.num(s, "secs", 30.0) * 1000).toInt().coerceIn(1000, 300_000); h.setRequestProperty("User-Agent", "MoonbaseShortcuts")
            for (l in run.str(s, "headers").lines()) { val n = l.substringBefore(":", "").trim(); if (n.isNotEmpty()) h.setRequestProperty(n, l.substringAfter(":").trim()) }
            val body = run.str(s, "body"); if (m != "GET" && body.isNotEmpty()) { h.doOutput = true; if (h.getRequestProperty("Content-Type") == null) h.setRequestProperty("Content-Type", if (Regex("^\\s*[{\\[]").containsMatchIn(body)) "application/json" else "text/plain; charset=utf-8"); h.outputStream.use { it.write(body.toByteArray()) } }
            val st = try { h.responseCode } catch (e: java.io.IOException) { throw Problem("“${URL(u).host}” didn't answer") }
            val b = (if (st < 400) h.inputStream else h.errorStream)?.use { i -> val o = java.io.ByteArrayOutputStream(); val buf = ByteArray(16384); while (o.size() < 2_000_000) { val n = i.read(buf); if (n < 0) break; o.write(buf, 0, n) }; o.toString("UTF-8") } ?: ""
            run.vars["status"] = "$st"; val p = s.optString("path").trim(); if (st >= 400) { throw Problem("“${URL(u).host}” answered $st") }; run.put(save.ifEmpty { "answer" }, if (p.isEmpty()) b else Json.path(b, run.fill(p)))
        } finally { h.disconnect() }
    }
    fun files(): File = File(c.filesDir, "files").apply { mkdirs() }
    private fun file(s: JSONObject, run: Run, keep: (String) -> Unit) {
        val n = run.str(s, "name").trim(); if (n.isEmpty() || n.length > 80 || n.any { it in "/\\:*?\"<>|" } || n.startsWith(".")) throw Problem("“$n” can't be a file's name")
        val f = File(files(), n)
        when (s.optString("op", "append")) { "read" -> keep(if (f.exists()) f.readText().take(1_000_000) else ""); "write" -> f.writeText(run.str(s, "text")); "delete" -> f.delete(); else -> { if (f.length() > 20_000_000) throw Problem("The file is full (20 MB)"); f.appendText(run.str(s, "text") + "\n") } }
    }

    // ---------- the PC ----------
    fun pc(): Pc { val code = Engine.prefs().getString("pc", "") ?: ""; if (code.isEmpty()) throw Problem("Connect your PC first (Settings, Your PC)")
        val id = Engine.prefs().getString("dev", null) ?: java.util.UUID.randomUUID().toString().also { Engine.prefs().edit().putString("dev", it).apply() }
        synchronized(this) { made?.let { if (it.first == code) return it.second }; return Pc(Pc.SERVER, code, JSONObject().put("id", id).put("name", Build.MODEL + " (Shortcuts)").put("app", "android")).also { made = code to it } } }
    private var made: Pair<String, Pc>? = null
    private fun pcDo(s: JSONObject, run: Run) { val what = s.optString("do"); val arg = run.str(s, "arg")
        try { pc().call("POST", "/pc/shortcuts", JSONObject().put("action", "do").put("steps", org.json.JSONArray().put(JSONObject().put("kind", what).put("arg", arg))), 120_000) }
        catch (e: Problem) { if (e.message == "Unknown shortcuts request") throw Problem("Moonbase on the PC is too old for this: update it") else throw e } }
    fun learnPc(): JSONObject { val j = pc().call("GET", "/pc/info"); val w = j.optJSONObject("wake"); Engine.prefs().edit().putString("pcname", j.optString("name")).putString("mac", w?.optString("mac")?.ifBlank { null } ?: j.optString("mac")).putString("wakeat", listOf(w?.optString("host") ?: "", w?.optString("host2") ?: "").joinToString(" ").trim()).apply(); return j }
    private fun wake() { val p = Engine.prefs(); val ip = live("ip") ?: ""; Pc.wake(p.getString("mac", "") ?: "", listOf("255.255.255.255", if (ip.count { it == '.' } == 3) ip.substringBeforeLast('.') + ".255" else "") + (p.getString("wakeat", "") ?: "").split(" ")) }
}
