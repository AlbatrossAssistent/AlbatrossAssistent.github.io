package io.github.albatrossassistent.ski

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import java.io.File
import java.io.FileOutputStream
import java.time.LocalDate
import java.util.Locale

/**
 * Writes down where the phone is, once a second, until the day is finished: also with the screen off (a foreground service with a
 * notification and a wake lock). It understands nothing of lifts and runs; the page works those out from the file (analyze.js).
 * One line per position: seconds, latitude, longitude, altitude, speed, accuracy, altitude by the barometer.
 * How the phone is shaken and turned comes as lines of its own, #m, every two seconds (Motion.kt).
 * A break (Breaks) switches GPS down to a look every half minute (look()) and writes #p,<seconds> and #r,<seconds> around it; it ends by the
 * button, after the chosen time, or when somebody has gone 250 m. The day can finish by itself (done()), as chosen in the app.
 * A second start on the same date goes on in the same file, and so does the app after it was killed (Days.active).
 */
class Recorder : Service(), LocationListener, SensorEventListener {
    private lateinit var thread: HandlerThread
    private lateinit var work: Handler
    private var out: FileOutputStream? = null
    private var wake: PowerManager.WakeLock? = null
    private var shake: Shake? = null
    private var baro = Float.NaN
    private var baroAt = 0L
    private var shown = ""

    override fun onBind(i: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        thread = HandlerThread("recorder").also { it.start() }
        work = Handler(thread.looper)
    }

    override fun onStartCommand(i: Intent?, flags: Int, startId: Int): Int {
        if (i?.action == STOP) { Auto.finished(this, Auto.HAND); Days.setActive(this, ""); finish(); return START_NOT_STICKY }
        if (i?.action == Front.TEST) { frontTest(); return START_NOT_STICKY }
        val id = Days.active(this)
        if (id.isEmpty()) { finish(); return START_NOT_STICKY }
        try {
            val n = note("Waiting for GPS")
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION) else startForeground(NOTE, n)
        } catch (_: Exception) {
            // started again by Android in the background, where location isn't allowed: it goes on when the app is opened. A day that began
            // by itself asks with a notification instead, and isn't left half begun
            if (i?.getBooleanExtra(AUTO, false) == true) { Days.setActive(this, ""); Auto.refused(this) }
            stopSelf(); return START_NOT_STICKY
        }
        if (running) { if (i?.action == PAUSE) work.post { pause() } else if (i?.action == GO_ON) work.post { goOn() }; return START_STICKY }
        if (!allowed(this)) { Live.note = "Moonbase Ski needs the precise location to record."; Days.setActive(this, ""); finish(); return START_NOT_STICKY }
        testing = false; running = true; Live.note = ""; auto = i?.getBooleanExtra(AUTO, false) == true; began = System.currentTimeMillis()
        work.post { open(id) }
        return START_STICKY
    }

    @SuppressLint("MissingPermission", "WakelockTimeout")
    private fun open(id: String) {
        try {
            out = FileOutputStream(Days.track(this, id), true)
            // after a flat battery the last line may be cut off: begin on a new one
            if (Days.track(this, id).length() > 0) out?.write('\n'.code)
            wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MoonbaseSki:recorder").apply { setReferenceCounted(false); acquire() }
            listen(); work.postDelayed(tick, 20_000)
            val sm = getSystemService(SensorManager::class.java)
            sm.getDefaultSensor(Sensor.TYPE_PRESSURE)?.let { sm.registerListener(this, it, 500_000, work) }
            shake = Shake(this, work) { w -> if (!ended && !testing) runCatching { out?.write(w.line().toByteArray()) } }; if (!Breaks.on(this)) shake?.start(day = id)
            listenScreen(true); Link.tell(this)
            val p = Days.prefs(this); cheered = (p.getString("cheer", "") ?: "").split(",").let { if (it.size == 2 && it[0] == id) it[1].toFloatOrNull() ?: 0f else 0f }
            if (System.currentTimeMillis() - p.getLong("began", 0L) < 90_000) Sound.play(this, Sound.START)      // the day has just begun
        } catch (e: Exception) {
            Live.note = "Recording couldn't start: " + (e.message ?: "no GPS on this device")
            Days.setActive(this, ""); finish()
        }
    }

    /** Settings > When I take out the phone > Try it: for a minute and a half the same as while recording, without recording */
    private fun frontTest() {
        if (running) return; testing = true
        try { val n = note("Lock the phone, then switch the screen on"); if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION) else startForeground(NOTE, n) } catch (e: Exception) { testing = false; Front.log(this, "Android didn't let the test begin: " + (e.message ?: ""), false); stopSelf(); return }
        listenScreen(true); work.removeCallbacks(testEnd); work.postDelayed(testEnd, 90_000)
    }
    private val testEnd = Runnable { if (testing) { if (Front.waiting(this)) Front.log(this, "The screen was not switched off and on during the test", false); testing = false; finish() } }

    /** the phone was taken out: the day comes up over the lock screen (Front.kt) */
    private var eye: android.content.BroadcastReceiver? = null
    private fun listenScreen(on: Boolean) {
        eye?.let { runCatching { unregisterReceiver(it) } }; eye = null
        if (on) eye = object : android.content.BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { Front.woke(c.applicationContext) } }.also { registerReceiver(it, android.content.IntentFilter(Intent.ACTION_SCREEN_ON)) }
    }

    @SuppressLint("MissingPermission")
    private fun listen() {
        val lm = getSystemService(LocationManager::class.java); lm.removeUpdates(this)
        lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, if (Breaks.on(this) && moving.isEmpty()) 30_000L else 1000L, 0f, this, thread.looper)
    }

    // ---------- breaks ----------
    private var rest: Location? = null; private var calm: Location? = null; private var wentAt = 0L
    /** the positions since somebody started to move during a break: when it turns out they are off, the run counts from here */
    private val moving = ArrayList<Location>()
    private fun mark(k: String, at: Long = System.currentTimeMillis()) { try { out?.write(String.format(Locale.US, "#%s,%.1f\n", k, at / 1000.0).toByteArray()) } catch (_: Exception) {} }
    private fun pause() { rest = null; moving.clear(); if (!Breaks.on(this)) Breaks.begin(this, 0); mark("p"); shake?.stop(); listen(); shown = ""; saidAt = 0; say(); Link.tell(this) }
    /** during a break: a look every half minute, every second once somebody moves, and 250 m away the break is over */
    private fun look(l: Location) {
        if (l.accuracy >= 40) return
        val r = rest; val c = calm
        if (r == null || c == null) { rest = l; calm = l; return }
        val goes = l.speed > 2.5f || (moving.isEmpty() && l.distanceTo(c) > 60 + c.accuracy)
        if (goes) wentAt = l.time
        if (goes || moving.isNotEmpty()) { moving.add(l); if (moving.size == 1) listen() else if (moving.size > 900) moving.removeAt(0) }
        if (l.distanceTo(r) > 250 + r.accuracy) {
            val all = ArrayList(moving).ifEmpty { arrayListOf(l) }
            goOn(maxOf(all[0].time, Breaks.since(this))); all.forEach { write(it, "") }
        } else if (moving.isNotEmpty() && l.time - wentAt > 120_000) { moving.clear(); calm = l; listen() }
    }
    private fun goOn(at: Long = System.currentTimeMillis()) { Breaks.end(this); mark("r", at); shake?.start(day = Days.active(this)); moving.clear(); rest = null; calm = null; here = null; listen(); shown = ""; saidAt = 0; say(); Link.tell(this) }
    private val tick = object : Runnable {
        override fun run() {
            val c = this@Recorder
            if (Days.active(c).isEmpty()) return
            if (Breaks.over(c)) goOn()
            val p = Days.prefs(c); val at = p.getString("at", "") ?: ""
            if (Finish.due(at, p.getLong("began", 0L), System.currentTimeMillis())) return done("Finished by itself at $at.", Auto.OVER)
            if (p.getString("battery", "") == "1") {
                val b = getSystemService(BatteryManager::class.java)
                if (!b.isCharging && b.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) in 1..10) return done("Finished by itself: the battery was down to 10 %.", Auto.OVER)
            }
            Backup.whileRecording(c); Link.tell(c); say(); work.postDelayed(this, 20_000)
        }
    }

    // ---------- the day finishes by itself ----------
    private var inside = false; private var outSince = 0L
    /** began by itself just now? Then a day without any run or lift (driven past, or only stood there) leaves nothing behind */
    private var auto = false; private var began = 0L
    /** the end is written; positions that still come are not the day's */
    @Volatile private var ended = false
    private fun done(why: String, how: String, at: Long = System.currentTimeMillis()) {
        if (Breaks.on(this)) { Breaks.end(this); mark("r") }
        val nothing = auto && how == Auto.LEFT && Link.quiet(this); mark("e", if (nothing) began - 60_000 else at); Auto.finished(this, how)
        if (nothing) { empty = Days.active(this); Days.setActive(this, ""); getSystemService(NotificationManager::class.java).cancel(NOTE + 1); ended = true; finish(); return }
        Days.prefs(this).edit().putString("ended", why).commit(); Days.setActive(this, "")
        getSystemService(NotificationManager::class.java).notify(NOTE + 1, note(why, false)); ended = true; finish()
    }
    /** nobody moved for the chosen time, or the ski area was left ten minutes ago */
    private fun over(l: Location): Boolean {
        val p = Days.prefs(this); val h = here; val wait = ((p.getString("still", "") ?: "").toIntOrNull() ?: 240).let { if (Breaks.on(this)) maxOf(it, 240) else it }
        if (h == null || l.distanceTo(h) > 150 + l.accuracy) here = l
        else if (l.time - h.time > wait * 60_000L) { done("Finished by itself after " + (if (wait < 60) "$wait minutes" else if (wait == 60) "an hour" else "${wait / 60} hours") + " without moving.", Auto.LEFT, h.time); return true }
        // left the ski area: away from its lifts and pistes for 8 minutes, by bus or car too; what came after it doesn't count
        if (p.getString("leave", "") != "0" && l.accuracy < 60) {
            val m = Link.slopeDistance(); val car = Link.driving(); val v = if (l.hasSpeed()) l.speed else 0f
            val back = car == null && if (m != null) m < 60 || (m < 200 && v < 7f) else (World.slopes(this, l.latitude, l.longitude) ?: Days.inArea(this, l.latitude, l.longitude))
            val away = if (m != null) m > 1000 || (m > 200 && v > 2f) || (m > 60 && v > 7f) else !back
            if (back) { inside = true; outSince = 0 } else if (inside && away && outSince == 0L) outSince = l.time
            if (outSince > 0 && l.time - outSince > 480_000) { done("Finished by itself: you left the ski area." + (if (Auto.on(this)) " On the next lift or slope today it goes on by itself." else ""), Auto.LEFT, minOf(outSince, car?.let { (it * 1000).toLong() } ?: outSince)); return true }
        }
        return false
    }

    override fun onLocationChanged(l: Location) {
        if (testing || ended) return
        Live.take(l); Nav.take(this, l)
        if (over(l)) return
        if (Breaks.on(this)) return look(l)
        write(l, if (!baro.isNaN() && System.currentTimeMillis() - baroAt < 10_000) String.format(Locale.US, "%.1f", baro) else "")
        cheerCheck(l); say()
    }
    private fun write(l: Location, b: String) {
        val line = String.format(Locale.US, "%.1f,%.6f,%.6f,%s,%s,%s,%s\n", l.time / 1000.0, l.latitude, l.longitude,
            if (l.hasAltitude()) String.format(Locale.US, "%.1f", l.altitude) else "", if (l.hasSpeed()) String.format(Locale.US, "%.2f", l.speed) else "",
            if (l.hasAccuracy()) String.format(Locale.US, "%.1f", l.accuracy) else "", b)
        try { out?.write(line.toByteArray()) } catch (e: Exception) { Live.note = "Recording failed: " + (e.message ?: "no space left") }
    }
    private var here: Location? = null; private var empty = ""
    // ---------- a new top speed: the fanfare waits for the lift or a stop, so that nobody listens to it while skiing fast ----------
    private val fast = ArrayDeque<Float>(); private var cheered = 0f; private var cheer = false; private var slowSince = 0L
    private fun cheerCheck(l: Location) {
        if (l.hasSpeed() && l.hasAccuracy() && l.accuracy < 20) {
            fast.addLast(l.speed); if (fast.size > 3) fast.removeFirst()
            val sure = if (fast.size == 3) fast.min() else 0f                              // three in a row: not one wrong reading
            if (sure < 60f && sure > maxOf(8.3f, cheered + .55f)) { cheered = sure; cheer = true; Days.prefs(this).edit().putString("cheer", Days.active(this) + "," + sure).apply() }
        }
        val slow = !l.hasSpeed() || l.speed < 1.2f; if (!slow) slowSince = 0 else if (slowSince == 0L) slowSince = l.time
        if (cheer && ((slowSince > 0 && l.time - slowSince > 12_000) || Link.riding())) {
            // only what was skied: a fast stretch in the bus or on the lift is no record
            cheer = false; val t = Link.top(this).toFloat(); if (Link.driving() == null && t >= cheered - 1f) Sound.play(this, Sound.top(this)) else { cheered = t; Days.prefs(this).edit().putString("cheer", Days.active(this) + "," + t).apply() }
        }
    }
    private var saidAt = 0L
    private fun say() {
        if (System.currentTimeMillis() - saidAt < 15_000) return
        saidAt = System.currentTimeMillis()
        val u = Breaks.until(this)
        val t = if (Breaks.on(this)) (if (u > 1) "Break until " + java.text.SimpleDateFormat("HH:mm", Locale.US).format(java.util.Date(u)) else "Break, until you go on") else Front.short(this)
        val k = t + Front.channel(this) + Front.last(this); if (k != shown) { shown = k; getSystemService(NotificationManager::class.java).notify(NOTE, note(t)) }
    }
    override fun onProviderDisabled(p: String) { Live.on = false }
    override fun onProviderEnabled(p: String) { Live.on = true }
    @Deprecated("older Androids call it") override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {}

    override fun onSensorChanged(e: SensorEvent) {
        val a = SensorManager.getAltitude(SensorManager.PRESSURE_STANDARD_ATMOSPHERE, e.values[0])
        baro = if (baro.isNaN()) a else baro + (a - baro) * .4f; baroAt = System.currentTimeMillis()
    }
    override fun onAccuracyChanged(s: Sensor?, a: Int) {}

    private fun finish() { if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() }
    override fun onDestroy() {
        running = false; testing = false; listenScreen(false)
        runCatching { getSystemService(LocationManager::class.java).removeUpdates(this) }
        runCatching { getSystemService(SensorManager::class.java).unregisterListener(this) }
        work.post {
            shake?.stop(); shake = null
            // finished by hand: what is recorded later today is a new part, and the way there doesn't count
            if (!ended && !testing && Days.active(this).isEmpty()) mark("e"); runCatching { out?.close() }; out = null; if (empty.isNotEmpty()) { val f = Days.track(this, empty); if (runCatching { Book.parts(f.readText()).isEmpty() }.getOrDefault(false)) f.delete() }; thread.quitSafely()
        }
        wake?.let { if (it.isHeld) it.release() }
        Link.tell(this)
        super.onDestroy()
    }

    private fun note(text: String, going: Boolean = true): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CH) == null) nm.createNotificationChannel(NotificationChannel(CH, "Recording", NotificationManager.IMPORTANCE_LOW).apply { description = "Shown while a day is being recorded" })
        val open = PendingIntent.getActivity(this, 1, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val stop = PendingIntent.getService(this, 2, Intent(this, Recorder::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        val day = going && !testing && Front.on(this); val lines = if (day) Front.lines(this) else ""
        return Notification.Builder(this, if (going) Front.channel(this) else CH).setSmallIcon(R.drawable.ic_stat).setContentTitle(if (!going) "Your day on skis" else if (Breaks.on(this)) "Taking a break" else "Recording your day").setContentText(text).setContentIntent(open).setVisibility(if (day) Notification.VISIBILITY_PUBLIC else Notification.VISIBILITY_PRIVATE)
            .setOngoing(going).setAutoCancel(!going).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_WORKOUT).apply {
                if (lines.isNotEmpty()) setStyle(Notification.BigTextStyle().bigText(text + "\n" + lines))
                if (going && !testing) {
                    val brk = Breaks.on(this@Recorder)
                    addAction(Notification.Action.Builder(null, if (brk) "Go on" else "Break", PendingIntent.getService(this@Recorder, if (brk) 4 else 3, Intent(this@Recorder, Recorder::class.java).setAction(if (brk) GO_ON else PAUSE), PendingIntent.FLAG_IMMUTABLE)).build())
                    addAction(Notification.Action.Builder(null, "Finish the day", stop).build())
                }
            }.build()
    }

    companion object {
        private const val CH = "recording"; private const val NOTE = 1; private const val STOP = "stop"; private const val PAUSE = "pause"; private const val GO_ON = "go"
        @Volatile var running = false
        /** only the page over the lock screen is tried (Front.TEST), nothing is recorded */
        @Volatile var testing = false
        fun allowed(c: Context) = c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        /** begins (or goes on with) today's recording; only from the open app */
        private const val AUTO = "auto"
        fun start(c: Context, auto: Boolean = false) {
            if (Days.active(c).isEmpty()) { Days.prefs(c).edit().putLong("began", System.currentTimeMillis()).remove("ended").remove("fin").commit(); Breaks.end(c); Days.setActive(c, LocalDate.now().toString()) }
            c.startForegroundService(Intent(c, Recorder::class.java).putExtra(AUTO, auto))
        }
        /** minutes = 0: until the button, or until somebody moves away */
        fun pause(c: Context, minutes: Int) { if (!running || Breaks.on(c)) return; Breaks.begin(c, minutes); c.startService(Intent(c, Recorder::class.java).setAction(PAUSE)) }
        fun goOn(c: Context) { if (running) c.startService(Intent(c, Recorder::class.java).setAction(GO_ON)) else Breaks.end(c) }
        fun stop(c: Context) {
            Breaks.end(c)
            if (Days.active(c).isNotEmpty()) Auto.finished(c, Auto.HAND); Days.setActive(c, "")
            c.stopService(Intent(c, Recorder::class.java))
        }
    }
}

/** the break that is going on: since when, and until when (1 = until it is ended) */
object Breaks {
    fun until(c: Context) = Days.prefs(c).getLong("breakUntil", 0L)
    fun since(c: Context) = Days.prefs(c).getLong("breakSince", 0L)
    fun on(c: Context) = until(c) > 0
    fun over(c: Context) = until(c).let { it > 1 && System.currentTimeMillis() >= it }
    fun begin(c: Context, minutes: Int) { val n = System.currentTimeMillis(); Days.prefs(c).edit().putLong("breakSince", n).putLong("breakUntil", if (minutes > 0) n + minutes * 60_000L else 1L).commit() }
    fun end(c: Context) { Days.prefs(c).edit().remove("breakSince").remove("breakUntil").commit() }
}

/** the hour at which a day finishes by itself */
object Finish {
    private val time = Regex("""([01]\d|2[0-3]):([0-5]\d)""")
    /** at = "16:30"; a day begun after that hour isn't cut off at once */
    fun due(at: String, began: Long, now: Long, zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): Boolean {
        val m = time.matchEntire(at) ?: return false
        val t = java.time.Instant.ofEpochMilli(began).atZone(zone).toLocalDate().atTime(m.groupValues[1].toInt(), m.groupValues[2].toInt()).atZone(zone).toInstant().toEpochMilli()
        return now >= t && began < t
    }
}

/** the newest position, for the page */
object Live {
    @Volatile var lat = 0.0; @Volatile var lon = 0.0; @Volatile var speed = 0f; @Volatile var time = 0.0; @Volatile var on = true; @Volatile var note = ""
    fun take(l: Location) { lat = l.latitude; lon = l.longitude; speed = if (l.hasSpeed()) l.speed else 0f; time = l.time / 1000.0; on = true; if (note.startsWith("Location is off")) note = "" }
}

/** the files: days/<date>.trk and .sum (the logbook's numbers), areas/<id>.head, .json, .hgt */
object Days {
    private val day = Regex("""\d{4}-\d{2}-\d{2}"""); private val area = Regex("""a\d{1,15}""")
    fun prefs(c: Context) = c.getSharedPreferences("ski", Context.MODE_PRIVATE)!!
    fun active(c: Context): String = prefs(c).getString("active", "") ?: ""
    /** what the page may keep (pref, setPref) and the backup holds */
    val PREFS = setOf("mph", "area", "at", "still", "leave", "battery", "view", "level", "flat", "passes", "auto", "sounds", "tone", "front", "taps", "voice", "improve")
    fun setActive(c: Context, id: String) { val was = active(c); prefs(c).edit().putString("active", id).commit(); if (id.isEmpty() && was.isNotEmpty()) Backup.soon(c) }
    fun dir(c: Context) = File(c.filesDir, "days").also { it.mkdirs() }
    fun areas(c: Context) = File(c.filesDir, "areas").also { it.mkdirs() }
    fun okDay(id: String) = day.matches(id)
    fun okArea(id: String) = area.matches(id)
    private val boxes = HashMap<String, Pair<Long, DoubleArray>>()
    /** inside one of the downloaded ski areas? */
    fun inArea(c: Context, lat: Double, lon: Double): Boolean = areas(c).listFiles { f -> f.extension == "head" }?.any { f ->
        val k = boxes[f.name]?.takeIf { it.first == f.lastModified() }?.second ?: runCatching { val j = org.json.JSONObject(f.readText()); val b = j.getJSONArray("box"); doubleArrayOf(j.getDouble("lat0"), j.getDouble("lon0"), b.getDouble(0), b.getDouble(1), b.getDouble(2), b.getDouble(3)) }.getOrNull()?.also { boxes[f.name] = f.lastModified() to it } ?: return@any false
        val y = (lat - k[0]) * 111195.0; val x = (lon - k[1]) * 111195.0 * Math.cos(Math.toRadians(k[0])); x > k[2] && x < k[4] && y > k[3] && y < k[5]
    } ?: false
    fun track(c: Context, id: String) = File(dir(c), "$id.trk")
}
