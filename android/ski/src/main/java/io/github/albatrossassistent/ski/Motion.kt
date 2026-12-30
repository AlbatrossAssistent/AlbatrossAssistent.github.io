package io.github.albatrossassistent.ski

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.SystemClock
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.zip.Deflater
import java.util.zip.GZIPOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * How the phone is shaken and turned, as a few numbers every two seconds. They don't depend on how the phone lies in the pocket:
 *   rough  how much the strength of the acceleration goes up and down (m/s2): little in a cabin or on a good road, much on skis
 *   tilt   how fast the phone is turned, apart from turns around the vertical (degrees a second): the leg works, a seat doesn't
 *   yaw    how far it was turned around the vertical in each half second (degrees, left is positive): the turns on the slope
 * Tilt and yaw need a gyroscope. The up direction is carried along by the gyroscope and corrected slowly by the accelerometer.
 * What they say about skiing is worked out in travel.js and Travel.kt, the turns in analyze.js. Pure, for the tests.
 */
class Motion(private val gyro: Boolean, private val out: (Window) -> Unit) {
    class Window(val t: Long, val rough: Double, val tilt: Double, val yaw: DoubleArray?) {
        /** a line of the day's file: #m,seconds,rough in cm/s2,tilt,yaw,yaw,yaw,yaw (the last five are empty without a gyroscope) */
        fun line() = String.format(Locale.US, "#m,%d,%d,%s,%s\n", t, Math.round(rough * 100), if (yaw == null) "" else Math.round(tilt).toString(), yaw?.joinToString(",") { Math.round(it).toString() } ?: ",,,")
    }
    private class E(val t: Double, val a: Boolean, val x: Double, val y: Double, val z: Double)
    /** the two sensors come in batches of their own: they wait here for each other */
    private val wait = ArrayList<E>(); private var ta = 0.0; private var tg = 0.0
    private var ux = 0.0; private var uy = 0.0; private var uz = 0.0; private var last = 0.0; private var turned = 0.0; private var settled = 0.0
    private var win = -1L; private var n = 0; private var sum = 0.0; private var sq = 0.0; private var spin = 0.0; private var spun = 0.0; private var yaw = DoubleArray(4)

    /** t: seconds since 1970. The accelerometer as Android gives it (with gravity: up is positive), m/s2 */
    fun accel(t: Double, x: Float, y: Float, z: Float) { if (t < ta - .001) return; wait += E(t, true, x.toDouble(), y.toDouble(), z.toDouble()); ta = max(ta, t); if (wait.size > 40) drain() }
    /** the gyroscope, radians a second */
    fun gyro(t: Double, x: Float, y: Float, z: Float) { if (t < tg - .001) return; wait += E(t, false, x.toDouble(), y.toDouble(), z.toDouble()); tg = max(tg, t) }
    private fun drain() {
        // a gyroscope that says nothing for half a minute isn't waited for
        val to = if (gyro && ta - tg < 30) min(ta, tg) else ta; val now = wait.filter { it.t <= to }.sortedWith(compareBy({ it.t }, { !it.a })); wait.removeAll { it.t <= to }; now.forEach(::take)
    }
    private fun take(e: E) {
        val k = floor(e.t / STEP).toLong() * STEP.toLong(); if (k != win) { close(); win = k }
        if (e.a) {
            val g = sqrt(e.x * e.x + e.y * e.y + e.z * e.z); n++; sum += g; sq += g * g
            if (settled == 0.0 || e.t - settled > 10) { ux = e.x; uy = e.y; uz = e.z } else { val f = min(1.0, (e.t - settled) / 4); ux += (e.x - ux) * f; uy += (e.y - uy) * f; uz += (e.z - uz) * f }
            settled = e.t
        } else {
            val dt = e.t - last; last = e.t; if (dt <= 0 || dt > .5 || settled == 0.0) return
            val l = sqrt(ux * ux + uy * uy + uz * uz); if (l < 2) return; val r = (e.x * ux + e.y * uy + e.z * uz) / l
            yaw[min(3, ((e.t - win) * 2).toInt())] += r * dt * DEG; spin += max(0.0, e.x * e.x + e.y * e.y + e.z * e.z - r * r) * dt; spun += dt
            // what is fixed to the world turns the other way for the phone
            val x = ux - (e.y * uz - e.z * uy) * dt; val y = uy - (e.z * ux - e.x * uz) * dt; val z = uz - (e.x * uy - e.y * ux) * dt; ux = x; uy = y; uz = z
        }
    }
    private fun close() {
        if (win >= 0 && n >= 10) { val m = sum / n; val g = gyro && spun > STEP * .6; out(Window(win, sqrt(max(0.0, sq / n - m * m)), if (g) sqrt(spin / spun) * DEG else 0.0, if (g) yaw else null)) }
        n = 0; sum = 0.0; sq = 0.0; spin = 0.0; spun = 0.0; yaw = DoubleArray(4)
    }
    companion object {
        const val STEP = 2.0; private const val DEG = 180 / Math.PI
        private val M = Regex("""#m,(\d+),(\d+),(\d*),.*""")
        /** [second, rough, tilt] of a line, tilt -1 without a gyroscope; null when it is another line */
        fun read(l: String): DoubleArray? = M.matchEntire(l.trim())?.groupValues?.let { doubleArrayOf(it[1].toDouble(), it[2].toDouble() / 100, it[3].toDoubleOrNull() ?: -1.0) }
        /** legs and snow, as only skis (or walking) make them: nothing in a cabin, a car or a bus shakes and turns the phone like this. Travel.js says the same */
        fun lively(rough: Double, tilt: Double) = if (tilt < 0) rough > 3.5 else rough > 1.6 && tilt > 30
        fun calm(rough: Double, tilt: Double) = tilt in 0.0..8.0 && rough < .6
    }
}

/**
 * The phone's motion sensors while a day is recorded and during a short look near the slopes: 25 times a second, handed over in batches
 * so that the processor can rest. Without the sensors nothing happens and everything works from the positions alone.
 */
class Shake(private val c: Context, private val h: Handler, out: (Motion.Window) -> Unit) : SensorEventListener {
    private val sm = c.getSystemService(SensorManager::class.java)
    private val acc: Sensor? = sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER); private val gyr: Sensor? = sm.getDefaultSensor(Sensor.TYPE_GYROSCOPE)
    private val motion = Motion(gyr != null, out); private var raw: Raw? = null; private var on = false
    /** quick: for a look, without waiting for whole batches. day: the day whose raw signal is kept too, when somebody helps with it (Raw) */
    fun start(quick: Boolean = false, day: String = "") {
        if (on || acc == null) return; on = true; if (day.isNotEmpty() && Raw.on(c)) raw = Raw.open(c, day, acc, gyr)
        val us = if (raw != null) 20_000 else 40_000; val late = if (quick) 500_000 else 5_000_000
        for (s in listOf(acc, gyr)) if (s != null) runCatching { sm.registerListener(this, s, us, late, h) }
    }
    fun stop() { if (on) runCatching { sm.unregisterListener(this) }; on = false; raw?.close(); raw = null }
    override fun onSensorChanged(e: SensorEvent) {
        // most phones count from their start, asleep or not; one that counts differently gets the time of arrival
        val age = (SystemClock.elapsedRealtimeNanos() - e.timestamp) / 1e9; val t = System.currentTimeMillis() / 1000.0 - if (age in -1.0..60.0) age else 0.0
        val a = e.sensor.type == Sensor.TYPE_ACCELEROMETER; val v = e.values; if (a) motion.accel(t, v[0], v[1], v[2]) else motion.gyro(t, v[0], v[1], v[2]); raw?.put(a, t, v)
    }
    override fun onAccuracyChanged(s: Sensor?, a: Int) {}
}

/**
 * "Help improve detection": only when somebody switches it on, the sensors' own readings are kept next to the day (50 a second,
 * about 4 MB an hour). They stay on the phone and out of the backup; export() puts them with the days' tracks into one file the user keeps or sends.
 */
class Raw private constructor(private val c: Context, private val f: File, private val z: GZIPOutputStream) {
    private val b = StringBuilder(); private var at = 0L; private var dead = false
    fun put(a: Boolean, t: Double, v: FloatArray) {
        if (dead) return; if (at == 0L) at = SystemClock.elapsedRealtime()
        b.append(if (a) 'a' else 'g').append(',').append(Math.round(t * 1000)).append(',').append(Math.round(v[0] * 1000)).append(',').append(Math.round(v[1] * 1000)).append(',').append(Math.round(v[2] * 1000)).append('\n')
        if (b.length > 30_000) write()
        // once a minute it is really on the phone, and there is still room
        if (SystemClock.elapsedRealtime() - at > 60_000) { at = SystemClock.elapsedRealtime(); write(); runCatching { z.flush() }; if (full(c)) close() }
    }
    private fun write() { if (b.isEmpty()) return; runCatching { z.write(b.toString().toByteArray()) }.onFailure { dead = true }; b.setLength(0) }
    fun close() { if (dead) return; write(); dead = true; runCatching { z.close() } }
    companion object {
        private const val MOST = 300_000_000L; private val NAME = Regex("""(\d{4}-\d{2}-\d{2})_\d+\.csv\.gz""")
        fun on(c: Context) = Days.prefs(c).getString("improve", "") == "1"
        private fun dir(c: Context) = File(c.noBackupFilesDir, "motion").also { it.mkdirs() }
        private fun files(c: Context) = dir(c).listFiles { f -> NAME.matches(f.name) }.orEmpty().sortedBy { it.name }
        private fun full(c: Context) = files(c).sumOf { it.length() } > MOST || dir(c).usableSpace < 500_000_000L
        fun open(c: Context, day: String, a: Sensor, g: Sensor?): Raw? = if (full(c)) null else runCatching {
            val f = File(dir(c), day + "_" + System.currentTimeMillis() / 1000 + ".csv.gz"); val z = GZIPOutputStream(f.outputStream().buffered(1 shl 15), 1 shl 13, true)
            z.write("# Moonbase Ski ${Update.version(c)}, ${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE}\n# accelerometer ${a.name}, gyroscope ${g?.name ?: "none"}\n# a or g, milliseconds since 1970, x, y, z in mm/s2 or 1/1000 radian a second\n".toByteArray()); Raw(c, f, z) }.getOrNull()
        @Volatile private var note = ""
        fun json(c: Context): JSONObject { val l = files(c); val s = c.getSystemService(SensorManager::class.java)
            return JSONObject().put("on", on(c)).put("bytes", l.sumOf { it.length() }).put("days", l.map { NAME.matchEntire(it.name)!!.groupValues[1] }.distinct().size).put("full", full(c)).put("note", note).put("accel", s.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) != null).put("gyro", s.getDefaultSensor(Sensor.TYPE_GYROSCOPE) != null) }
        fun clear(c: Context) { val live = if (Recorder.running) Days.active(c) else ""; files(c).forEach { if (live.isEmpty() || !it.name.startsWith(live)) it.delete() }; note = "" }
        /** one zip: the readings and the tracks of those days, with what was corrected by hand. day: only this one, also without readings */
        fun export(c: Context, u: Uri, day: String = "") {
            note = "Saving"; val a = c.applicationContext
            Thread { note = runCatching {
                val l = files(a).filter { day.isEmpty() || it.name.startsWith(day + "_") }; if (l.isEmpty() && day.isEmpty()) return@runCatching "Nothing is recorded yet"
                ZipOutputStream((a.contentResolver.openOutputStream(u, "w") ?: throw java.io.IOException("the file can't be written")).buffered(1 shl 16)).use { z -> z.setLevel(Deflater.BEST_SPEED)
                    for (f in l) { z.putNextEntry(ZipEntry("motion/" + f.name)); f.inputStream().use { it.copyTo(z) }; z.closeEntry() }
                    for (d in if (day.isEmpty()) l.map { NAME.matchEntire(it.name)!!.groupValues[1] }.distinct() else listOf(day)) { val t = Days.track(a, d); if (t.exists()) { z.putNextEntry(ZipEntry("days/$d.trk")); t.inputStream().use { it.copyTo(z) }; z.closeEntry() } } }
                "Saved" }.getOrElse { "It couldn't be saved: " + (it.message ?: "try again") }
                if (day.isNotEmpty()) { val said = note; note = ""; Handler(android.os.Looper.getMainLooper()).post { android.widget.Toast.makeText(a, if (said == "Saved") "Day saved" else said, android.widget.Toast.LENGTH_LONG).show() } } }.start()
        }
    }
}
