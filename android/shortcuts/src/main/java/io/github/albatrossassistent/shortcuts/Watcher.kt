package io.github.albatrossassistent.shortcuts

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.telephony.TelephonyManager
import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.sqrt

/**
 * Stays on while a shortcut waits for something Android only tells a running app (battery, screen, Wi-Fi, sensors, apps ...), or
 * while one runs. Android wants a notification for that; it can be hidden without harm. Only what is needed is listened to.
 */
class Watcher : Service() {
    private val ui = Handler(Looper.getMainLooper())
    private var heat = -1.0; private var loudness = -1
    private var level = -1; private var ringer = -1; private var calls = ""
    private var light = -1.0; private var near: Boolean? = null; private var face = ""; private var faceAt = 0L; private var shakes = ArrayDeque<Long>()
    private var top = ""; private var seenTo = 0L
    private var sensors = emptySet<Int>(); private var wifi: ConnectivityManager.NetworkCallback? = null; private var net: ConnectivityManager.NetworkCallback? = null
    private val wifis = HashMap<Network, String>()

    override fun onBind(i: Intent?): IBinder? = null
    override fun onCreate() {
        super.onCreate(); me = this
        ringer = getSystemService(AudioManager::class.java).ringerMode; loudness = Phone.live("volume")?.toIntOrNull() ?: -1
        val f = IntentFilter().apply { for (a in listOf(Intent.ACTION_BATTERY_CHANGED, Intent.ACTION_POWER_CONNECTED, Intent.ACTION_POWER_DISCONNECTED, Intent.ACTION_SCREEN_ON, Intent.ACTION_SCREEN_OFF, Intent.ACTION_USER_PRESENT,
            Intent.ACTION_AIRPLANE_MODE_CHANGED, Intent.ACTION_HEADSET_PLUG, AudioManager.RINGER_MODE_CHANGED_ACTION, BluetoothDevice.ACTION_ACL_CONNECTED, BluetoothDevice.ACTION_ACL_DISCONNECTED, TelephonyManager.ACTION_PHONE_STATE_CHANGED, AlarmManager.ACTION_NEXT_ALARM_CLOCK_CHANGED, VOLUME)) addAction(a) }
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(got, f, RECEIVER_EXPORTED) else @Suppress("UnspecifiedRegisterReceiverFlag") registerReceiver(got, f)
    }
    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        last = id; front(); apply(); if (!needed()) rest(); return START_STICKY
    }
    private var last = 0
    private fun rest() { ui.postDelayed({ if (!needed()) stopSelf(last) }, 3000) }
    override fun onDestroy() {
        me = null; runCatching { unregisterReceiver(got) }; getSystemService(SensorManager::class.java).unregisterListener(feel)
        val cm = getSystemService(ConnectivityManager::class.java); for (x in listOfNotNull(wifi, net)) runCatching { cm.unregisterNetworkCallback(x) }
        val am = getSystemService(AudioManager::class.java); if (hears) am.unregisterAudioPlaybackCallback(tunes); if (listens) am.unregisterAudioPlaybackCallback(bells); around.stop()
        ui.removeCallbacksAndMessages(null); super.onDestroy()
    }
    private fun front() {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH, Lang.t("Waiting for triggers"), NotificationManager.IMPORTANCE_MIN).apply { description = Lang.t("Shows that shortcuts are being watched. You can switch this off."); setShowBadge(false) })
        val open = PendingIntent.getActivity(this, 1, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(this, CH).setSmallIcon(R.drawable.ic_stat).setContentTitle(Lang.t("Shortcuts are ready")).setContentIntent(open).setOngoing(true).setShowWhen(false).build()
        try { if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(1, n) } catch (_: Exception) { stopSelf() }
    }

    private fun apply() {
        Extra.photos(this)
        val cm = getSystemService(ConnectivityManager::class.java)
        if (Engine.uses("net") && net == null) { net = object : ConnectivityManager.NetworkCallback() {
                private var up: Boolean? = null
                private val lost = Runnable { if (up == true) { up = false; Engine.event("net", mapOf("on" to "lost")) } }
                override fun onAvailable(n: Network) { ui.removeCallbacks(lost); ui.post { if (up == false) Engine.event("net", mapOf("on" to "back")); up = true } }
                override fun onLost(n: Network) { ui.removeCallbacks(lost); ui.postDelayed(lost, 5000) }       // changing from Wi-Fi to mobile data isn't "lost"
            }.also { x -> runCatching { cm.registerDefaultNetworkCallback(x) } } }
        if (Engine.uses("wifi") && wifi == null) {
            val first = System.currentTimeMillis()
            wifi = (if (Build.VERSION.SDK_INT >= 31) object : ConnectivityManager.NetworkCallback(FLAG_INCLUDE_LOCATION_INFO) { override fun onCapabilitiesChanged(n: Network, c: NetworkCapabilities) = on(n, c, first); override fun onLost(n: Network) = off(n) }
                else object : ConnectivityManager.NetworkCallback() { override fun onCapabilitiesChanged(n: Network, c: NetworkCapabilities) = on(n, c, first); override fun onLost(n: Network) = off(n) })
                .also { x -> runCatching { cm.registerNetworkCallback(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), x) } }
        }
        val want = buildSet { if (Engine.uses("shake", "flip")) add(Sensor.TYPE_ACCELEROMETER); if (Engine.uses("light")) add(Sensor.TYPE_LIGHT); if (Engine.uses("near")) add(Sensor.TYPE_PROXIMITY); if (Engine.uses("steps") && Allow.has(this@Watcher, "activity")) add(Sensor.TYPE_STEP_COUNTER) }
        if (want != sensors) { val sm = getSystemService(SensorManager::class.java); sm.unregisterListener(feel); sensors = want; for (t in want) sm.getDefaultSensor(t)?.let { sm.registerListener(feel, it, if (t == Sensor.TYPE_ACCELEROMETER) 100_000 else SensorManager.SENSOR_DELAY_NORMAL) } }
        val am = getSystemService(AudioManager::class.java)
        if (Engine.uses("music") && !hears) { hears = true; music = am.isMusicActive; am.registerAudioPlaybackCallback(tunes, ui) } else if (!Engine.uses("music") && hears) { hears = false; am.unregisterAudioPlaybackCallback(tunes) }
        if (Engine.uses("alarm") && !listens) { listens = true; bell = Bell(alarmAt()); am.registerAudioPlaybackCallback(bells, ui); ui.post(ring) } else if (!Engine.uses("alarm") && listens) { listens = false; am.unregisterAudioPlaybackCallback(bells) }
        around.sync()
        ui.removeCallbacks(states); if (States.watching()) ui.post(states)
        ui.removeCallbacks(look); if (Engine.uses("app")) ui.post(look)
    }
    /** things that are on or off: looked at every few seconds while the screen is on, else once a minute */
    private val states = object : Runnable { override fun run() { Engine.soon { States.look() }; if (States.watching()) ui.postDelayed(this, if (getSystemService(PowerManager::class.java).isInteractive) 8_000 else 60_000) } }
    // ---------- music: Android tells about every start and stop of a sound; a pause between two songs isn't the end ----------
    private var hears = false; private var music = false
    private val tunes = object : AudioManager.AudioPlaybackCallback() { override fun onPlaybackConfigChanged(l: MutableList<android.media.AudioPlaybackConfiguration>?) { ui.removeCallbacks(tune); ui.postDelayed(tune, 2500) } }
    private val tune = Runnable { val on = getSystemService(AudioManager::class.java).isMusicActive; if (on != music) { music = on; val s = Notes.song(); Engine.event("music", mapOf("on" to if (on) "start" else "stop", "title" to (s?.first ?: ""), "artist" to (s?.second ?: ""))) } }
    // ---------- alarm clocks: the sound of an alarm, or a clock that shows it. A short gap in the tune isn't the end ----------
    private var listens = false; private var bell = Bell()
    private val bells = object : AudioManager.AudioPlaybackCallback() { override fun onPlaybackConfigChanged(l: MutableList<android.media.AudioPlaybackConfiguration>?) = hear() }
    private fun hear() { ui.removeCallbacks(ring); ui.postDelayed(ring, if (bell.rings) 3000 else 400) }
    private val ring = Runnable { bell.see(Notes.rings() || States.sounds(), System.currentTimeMillis())?.let { Engine.event("alarm", mapOf("on" to it, "kind" to bell.kind)) } }
    private fun alarmAt() = getSystemService(AlarmManager::class.java).nextAlarmClock?.triggerTime ?: 0L
    private val around by lazy { Around(this, ui) }

    private fun on(n: Network, c: NetworkCapabilities, first: Long) {
        val name = (if (Build.VERSION.SDK_INT >= 31) (c.transportInfo as? WifiInfo)?.ssid else @Suppress("DEPRECATION") applicationContext.getSystemService(WifiManager::class.java).connectionInfo?.ssid)?.trim('"')?.takeIf { it != WifiManager.UNKNOWN_SSID } ?: ""
        val new = synchronized(wifis) { val had = wifis[n]; if (had == null || (had.isEmpty() && name.isNotEmpty())) { wifis[n] = name; had == null } else false }
        if (new && System.currentTimeMillis() - first > 2000) Engine.event("wifi", mapOf("on" to "connect", "name" to name))      // the Wi-Fi it is in already doesn't count
    }
    private fun off(n: Network) { val name = synchronized(wifis) { wifis.remove(n) } ?: return; Engine.event("wifi", mapOf("on" to "disconnect", "name" to name)) }

    private val got = object : BroadcastReceiver() {
        @SuppressLint("MissingPermission")
        override fun onReceive(c: Context, i: Intent) {
            fun on(t: String, v: String) = Engine.event(t, mapOf("on" to v))
            when (i.action) {
                Intent.ACTION_BATTERY_CHANGED -> { val h = i.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, -1) / 10.0; if (h > 0) { if (heat > 0 && h != heat) Engine.event("heat", mapOf("from" to "$heat", "to" to "$h")); heat = h }
                    val n = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) * 100 / maxOf(1, i.getIntExtra(BatteryManager.EXTRA_SCALE, 100)); if (n >= 0 && n != level) { if (level >= 0) { Engine.event("battery", mapOf("from" to "$level", "to" to "$n")); Home.refresh(c) }; level = n } }
                Intent.ACTION_POWER_CONNECTED -> on("power", "plugged"); Intent.ACTION_POWER_DISCONNECTED -> on("power", "unplugged")
                Intent.ACTION_SCREEN_ON -> { on("screen", "on"); Home.refresh(c); Engine.soon { Gluco.look(c.applicationContext) }; if (Engine.uses("app")) { ui.removeCallbacks(look); ui.post(look) } }
                Intent.ACTION_SCREEN_OFF -> { on("screen", "off"); ui.removeCallbacks(look) }
                Intent.ACTION_USER_PRESENT -> { on("screen", "unlock"); if (Engine.uses("first")) { val p = Engine.prefs(); val now = java.time.LocalDateTime.now(); val m = now.hour * 60 + now.minute; val was = p.getString("unlocked", null)?.split(" ")
                    val before = if (was != null && was[0] == now.toLocalDate().toString()) was[1].toInt() else -1; p.edit().putString("unlocked", "${now.toLocalDate()} $m").apply(); Engine.event("first", mapOf("was" to "$before", "now" to "$m")) } }
                AlarmManager.ACTION_NEXT_ALARM_CLOCK_CHANGED -> { if (listens && bell.next(alarmAt(), System.currentTimeMillis())) Engine.event("alarm", mapOf("on" to "set", "kind" to "clock", "at" to Phone.live("alarm_next").orEmpty())); if (listens) Engine.soon { Engine.tick() } }
                VOLUME -> if (i.getIntExtra("android.media.EXTRA_VOLUME_STREAM_TYPE", -1) == AudioManager.STREAM_MUSIC) { val n = Phone.live("volume")?.toIntOrNull() ?: return; if (loudness in 0..100 && n != loudness) Engine.event("vol", mapOf("from" to "$loudness", "to" to "$n")); loudness = n }
                Intent.ACTION_AIRPLANE_MODE_CHANGED -> on("airplane", if (i.getBooleanExtra("state", false)) "on" else "off")
                Intent.ACTION_HEADSET_PLUG -> if (!isInitialStickyBroadcast) on("headset", if (i.getIntExtra("state", 0) == 1) "in" else "out")
                AudioManager.RINGER_MODE_CHANGED_ACTION -> { val m = getSystemService(AudioManager::class.java).ringerMode; if (m != ringer) { ringer = m; on("ring", Phone.RINGERS[m] ?: "normal") } }
                BluetoothDevice.ACTION_ACL_CONNECTED, BluetoothDevice.ACTION_ACL_DISCONNECTED -> {
                    @Suppress("DEPRECATION") val d = i.getParcelableExtra<BluetoothDevice>(BluetoothDevice.EXTRA_DEVICE)
                    val name = runCatching { (if (Build.VERSION.SDK_INT >= 30) d?.alias else null) ?: d?.name }.getOrNull() ?: ""
                    Engine.event("bt", mapOf("on" to if (i.action == BluetoothDevice.ACTION_ACL_CONNECTED) "connect" else "disconnect", "name" to name))
                }
                TelephonyManager.ACTION_PHONE_STATE_CHANGED -> { val s = i.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return; if (s != calls) { val was = calls; calls = s; Talk.phone(this@Watcher, was, s); when (s) { TelephonyManager.EXTRA_STATE_RINGING -> on("call", "ring"); TelephonyManager.EXTRA_STATE_OFFHOOK -> on("call", "answer"); else -> if (was.isNotEmpty()) on("call", "end") } } }
            }
        }
    }

    private val feel = object : SensorEventListener {
        override fun onAccuracyChanged(s: Sensor?, a: Int) {}
        override fun onSensorChanged(e: SensorEvent) {
            val now = System.currentTimeMillis(); val v = e.values
            when (e.sensor.type) {
                Sensor.TYPE_ACCELEROMETER -> {
                    val g = sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
                    // shaken: four strong jolts within a second and a half
                    if (g > 22) { if (shakes.isEmpty() || now - shakes.last() > 120) shakes.addLast(now); while (shakes.isNotEmpty() && now - shakes.first() > 1500) shakes.removeFirst(); if (shakes.size >= 4) { shakes.clear(); Engine.event("shake", emptyMap()) } }
                    val f = if (abs(v[0]) < 3 && abs(v[1]) < 3 && v[2] < -8) "down" else if (abs(v[0]) < 3 && abs(v[1]) < 3 && v[2] > 8) "up" else ""
                    if (f.isEmpty() || f == face) faceAt = 0 else if (faceAt == 0L) faceAt = now else if (now - faceAt > 700) { val was = face; face = f; faceAt = 0; if (was.isNotEmpty()) Engine.event("flip", mapOf("on" to f)) }
                }
                Sensor.TYPE_LIGHT -> { val l = v[0].toDouble(); Phone.lux = l; if (light < 0) light = l else if (abs(l - light) > 1 + light * .1) { val was = light; light = l; Engine.event("light", mapOf("from" to "$was", "to" to "$l")) } }
                Sensor.TYPE_PROXIMITY -> { val n = v[0] < minOf(e.sensor.maximumRange, 5f); if (near != null && near != n) Engine.event("near", mapOf("on" to if (n) "near" else "far")); near = n }
                Sensor.TYPE_STEP_COUNTER -> { val was = Phone.steps; val n = Phone.countSteps(v[0].toInt()); if (was in 0 until n) Engine.event("steps", mapOf("from" to "$was", "to" to "$n")) }
            }
        }
    }

    /** which app is in front: by accessibility at once (Access.kt) when that is allowed, else from the usage list every second and a half */
    private val look = object : Runnable {
        override fun run() {
            if (!getSystemService(PowerManager::class.java).isInteractive) return
            if (Access.me == null && Allow.has(this@Watcher, "usage")) {
                val now = System.currentTimeMillis(); if (seenTo == 0L) seenTo = now - 60_000
                runCatching { val l = getSystemService(UsageStatsManager::class.java).queryEvents(seenTo, now); val e = UsageEvents.Event(); var last = ""
                    while (l.hasNextEvent()) { l.getNextEvent(e); if (e.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND) { last = e.packageName; seenTo = e.timeStamp + 1 } }
                    if (last.isNotEmpty()) front(last) }
            }
            ui.postDelayed(this, 1500)
        }
    }
    private fun front(p: String) { if (p == top || p == "com.android.systemui" || p == "android") return; val was = top; top = p; Phone.top = p; if (was.isEmpty()) return
        Engine.event("app", mapOf("on" to "close", "app" to was)); Engine.event("app", mapOf("on" to "open", "app" to p)) }

    companion object {
        private const val CH = "watch"
        @SuppressLint("StaticFieldLeak") private var me: Watcher? = null
        private val NEEDS = arrayOf("app", "battery", "power", "wifi", "net", "bt", "airplane", "headset", "screen", "shake", "flip", "light", "near", "steps", "call", "ring", "music", "wifinear", "btnear", "photo", "alarm", "first", "vol", "heat")
        private const val VOLUME = "android.media.VOLUME_CHANGED_ACTION"
        /** a clock began or ended to show its alarm (Reads.kt) */
        fun bell() { me?.let { w -> w.ui.post { if (w.listens) w.hear() } } }
        fun front(p: String) { me?.let { w -> w.ui.post { w.front(p) } } }
        fun running() = me != null
        private fun needed() = Engine.uses(*NEEDS) || States.watching() || Engine.anyRunning()
        fun sync(c: Context) { if (needed()) runCatching { c.startForegroundService(Intent(c, Watcher::class.java)) } else me?.rest() }
    }
}
