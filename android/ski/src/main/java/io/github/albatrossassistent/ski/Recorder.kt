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
 * A second start on the same date goes on in the same file, and so does the app after it was killed (Days.active).
 */
class Recorder : Service(), LocationListener, SensorEventListener {
    private lateinit var thread: HandlerThread
    private lateinit var work: Handler
    private var out: FileOutputStream? = null
    private var wake: PowerManager.WakeLock? = null
    private var baro = Float.NaN
    private var baroAt = 0L
    private var top = 0f
    private var shown = ""

    override fun onBind(i: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        thread = HandlerThread("recorder").also { it.start() }
        work = Handler(thread.looper)
    }

    override fun onStartCommand(i: Intent?, flags: Int, startId: Int): Int {
        if (i?.action == STOP) { Days.setActive(this, ""); finish(); return START_NOT_STICKY }
        val id = Days.active(this)
        if (id.isEmpty()) { finish(); return START_NOT_STICKY }
        try {
            val n = note("Waiting for GPS")
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION) else startForeground(NOTE, n)
        } catch (_: Exception) {
            // started again by Android in the background, where location isn't allowed: it goes on when the app is opened
            stopSelf(); return START_NOT_STICKY
        }
        if (running) return START_STICKY
        if (!allowed(this)) { Live.note = "Moonbase Ski needs the precise location to record."; Days.setActive(this, ""); finish(); return START_NOT_STICKY }
        running = true; Live.note = ""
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
            getSystemService(LocationManager::class.java).requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, this, thread.looper)
            val sm = getSystemService(SensorManager::class.java)
            sm.getDefaultSensor(Sensor.TYPE_PRESSURE)?.let { sm.registerListener(this, it, 500_000, work) }
        } catch (e: Exception) {
            Live.note = "Recording couldn't start: " + (e.message ?: "no GPS on this device")
            Days.setActive(this, ""); finish()
        }
    }

    override fun onLocationChanged(l: Location) {
        Live.take(l)
        val b = if (!baro.isNaN() && System.currentTimeMillis() - baroAt < 10_000) String.format(Locale.US, "%.1f", baro) else ""
        val line = String.format(Locale.US, "%.1f,%.6f,%.6f,%s,%s,%s,%s\n", l.time / 1000.0, l.latitude, l.longitude,
            if (l.hasAltitude()) String.format(Locale.US, "%.1f", l.altitude) else "", if (l.hasSpeed()) String.format(Locale.US, "%.2f", l.speed) else "",
            if (l.hasAccuracy()) String.format(Locale.US, "%.1f", l.accuracy) else "", b)
        try { out?.write(line.toByteArray()) } catch (e: Exception) { Live.note = "Recording failed: " + (e.message ?: "no space left") }
        if (l.hasSpeed() && l.hasAccuracy() && l.accuracy < 20 && l.speed > 1 && l.speed < 60) top = maxOf(top, l.speed)
        // forgotten: nobody moved for four hours, so the day is over
        val h = here
        if (h == null || l.distanceTo(h) > 150 + l.accuracy) here = l else if (l.time - h.time > 4 * 3600_000L) { Days.setActive(this, ""); finish(); return }
        say()
    }
    private var here: Location? = null
    private var saidAt = 0L
    private fun say() {
        if (System.currentTimeMillis() - saidAt < 15_000) return
        saidAt = System.currentTimeMillis()
        val mph = Days.prefs(this).getString("mph", "") == "1"
        val t = "Fastest so far " + Math.round(top * (if (mph) 2.23694 else 3.6)) + (if (mph) " mph" else " km/h")
        if (t != shown) { shown = t; getSystemService(NotificationManager::class.java).notify(NOTE, note(t)) }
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
        running = false
        runCatching { getSystemService(LocationManager::class.java).removeUpdates(this) }
        runCatching { getSystemService(SensorManager::class.java).unregisterListener(this) }
        work.post { runCatching { out?.close() }; out = null; thread.quitSafely() }
        wake?.let { if (it.isHeld) it.release() }
        super.onDestroy()
    }

    private fun note(text: String): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CH) == null) nm.createNotificationChannel(NotificationChannel(CH, "Recording", NotificationManager.IMPORTANCE_LOW).apply { description = "Shown while a day is being recorded" })
        val open = PendingIntent.getActivity(this, 1, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val stop = PendingIntent.getService(this, 2, Intent(this, Recorder::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, CH).setSmallIcon(R.drawable.ic_stat).setContentTitle("Recording your day").setContentText(text).setContentIntent(open)
            .setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_WORKOUT).addAction(Notification.Action.Builder(null, "Finish the day", stop).build()).build()
    }

    companion object {
        private const val CH = "recording"; private const val NOTE = 1; private const val STOP = "stop"
        @Volatile var running = false
        fun allowed(c: Context) = c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        /** begins (or goes on with) today's recording; only from the open app */
        fun start(c: Context) {
            if (Days.active(c).isEmpty()) Days.setActive(c, LocalDate.now().toString())
            c.startForegroundService(Intent(c, Recorder::class.java))
        }
        fun stop(c: Context) {
            Days.setActive(c, "")
            c.stopService(Intent(c, Recorder::class.java))
        }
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
    fun setActive(c: Context, id: String) { prefs(c).edit().putString("active", id).commit() }
    fun dir(c: Context) = File(c.filesDir, "days").also { it.mkdirs() }
    fun areas(c: Context) = File(c.filesDir, "areas").also { it.mkdirs() }
    fun okDay(id: String) = day.matches(id)
    fun okArea(id: String) = area.matches(id)
    fun track(c: Context, id: String) = File(dir(c), "$id.trk")
}
