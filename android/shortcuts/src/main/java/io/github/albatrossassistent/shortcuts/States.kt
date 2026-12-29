package io.github.albatrossassistent.shortcuts

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.camera2.CameraManager
import android.location.LocationManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.nfc.NfcAdapter
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.telephony.TelephonyManager
import org.json.JSONArray
import org.json.JSONObject

/** Is it on? Everything on the phone, on the PC and at the pump that can be on or off, and since when. */
object States {
    val PHONE = listOf("wifi_on", "bluetooth", "mobile_data", "online", "airplane", "location_on", "nfc_on", "vpn", "dnd", "battery_saver", "charging", "usb", "dark", "torch", "screen_on", "locked", "rotation", "landscape", "playing", "headphones", "car", "camera_used", "mic_used", "in_call", "alarm_set", "alarm_ringing")
    val PC = listOf("pc_on", "pc_locked"); val PCVALUES = listOf("pc_cpu", "pc_memory", "pc_temp", "pc_free")
    val ALL = PHONE + PC + Sugar.STATES + SkiDay.STATES
    private val c: Context get() = Engine.app
    private inline fun <reified T> sys(): T = c.getSystemService(T::class.java)
    private fun yes(b: Boolean) = if (b) "true" else "false"
    private fun global(k: String) = Settings.Global.getInt(c.contentResolver, k, 0)

    @SuppressLint("MissingPermission")
    fun value(n: String): String? = when (n) {
        "wifi_on" -> yes(global("wifi_on") in 1..2)
        "mobile_data" -> yes(sys<TelephonyManager>().isDataEnabled)
        "online" -> yes(sys<ConnectivityManager>().let { it.getNetworkCapabilities(it.activeNetwork) }?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true)
        "location_on" -> yes(sys<LocationManager>().let { if (android.os.Build.VERSION.SDK_INT >= 28) it.isLocationEnabled else it.isProviderEnabled(LocationManager.GPS_PROVIDER) })
        "nfc_on" -> yes(NfcAdapter.getDefaultAdapter(c)?.isEnabled == true)
        "vpn" -> yes(sys<ConnectivityManager>().let { it.getNetworkCapabilities(it.activeNetwork) }?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true)
        "battery_saver" -> yes(sys<PowerManager>().isPowerSaveMode)
        "usb" -> yes(c.registerReceiver(null, IntentFilter("android.hardware.usb.action.USB_STATE"))?.getBooleanExtra("connected", false) == true)
        "torch" -> { eyes; yes(torch) }; "camera_used" -> { eyes; yes(cams.isNotEmpty()) }
        "mic_used" -> yes(sys<AudioManager>().activeRecordingConfigurations.isNotEmpty())
        "in_call" -> yes(sys<AudioManager>().mode in 2..3)
        "screen_on" -> yes(sys<PowerManager>().isInteractive)
        "rotation" -> yes(Settings.System.getInt(c.contentResolver, Settings.System.ACCELEROMETER_ROTATION, 0) == 1)
        "landscape" -> yes(c.resources.displayMetrics.let { it.widthPixels > it.heightPixels })
        "car" -> yes(c.resources.configuration.uiMode and 0x0f == 3 || androidAuto())
        "alarm_set" -> yes(sys<AlarmManager>().nextAlarmClock != null)
        "alarm_ringing" -> yes(Notes.rings() || sounds())
        "alarm_in" -> sys<AlarmManager>().nextAlarmClock?.let { "${(it.triggerTime - System.currentTimeMillis()).coerceAtLeast(0) / 60_000}" } ?: ""
        "alarm_next" -> sys<AlarmManager>().nextAlarmClock?.let { java.time.format.DateTimeFormatter.ofPattern("EEE HH:mm", java.util.Locale.getDefault()).format(java.time.Instant.ofEpochMilli(it.triggerTime).atZone(java.time.ZoneId.systemDefault())) } ?: ""
        "pc_on" -> pc(); "pc_locked" -> if (pc() == "true") stats.opt("locked").let { if (it is Boolean) yes(it) else "" } else ""
        "pc_cpu" -> num("cpu"); "pc_memory" -> if (pc() == "true" && stats.optDouble("memTotalGB") > 0) "${Math.round(stats.optDouble("memUsedGB") * 100 / stats.optDouble("memTotalGB"))}" else ""
        "pc_temp" -> if (pc() == "true") stats.optJSONObject("gpu")?.let { g -> listOf("temp", "tempC", "temperature").firstNotNullOfOrNull { k -> g.optDouble(k).takeIf { !it.isNaN() } } }?.let { Text.show(Math.round(it).toDouble()) } ?: "" else ""
        "pc_free" -> if (pc() == "true") stats.optJSONObject("disk")?.let { Text.show(Math.round(it.optDouble("freeGB")).toDouble()) } ?: "" else ""
        else -> if (n.endsWith("_for") && n.dropLast(4) in ALL) mins(n.dropLast(4))?.let { "${it.toInt()}" } ?: "" else null
    }
    /** an alarm sound plays, and it isn't the one a shortcut plays itself */
    fun sounds() = !Phone.loud && sys<AudioManager>().activePlaybackConfigurations.any { it.audioAttributes.usage == android.media.AudioAttributes.USAGE_ALARM }
    private fun num(k: String) = if (pc() == "true") stats.optDouble(k).takeIf { !it.isNaN() }?.let { "${Math.round(it)}" } ?: "" else ""
    /** Android Auto says through its own provider whether a car is connected */
    private fun androidAuto() = runCatching { c.contentResolver.query(android.net.Uri.parse("content://androidx.car.app.connection"), arrayOf("CarConnectionState"), null, null, null)?.use { it.moveToFirst() && it.getInt(0) != 0 } ?: false }.getOrDefault(false)

    @Volatile private var torch = false; private val cams = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    private val eyes by lazy { val m = sys<CameraManager>(); val h = Handler(Looper.getMainLooper())
        m.registerTorchCallback(object : CameraManager.TorchCallback() { private val on = HashSet<String>(); override fun onTorchModeChanged(id: String, x: Boolean) { if (x) on += id else on -= id; torch = on.isNotEmpty() } }, h)
        m.registerAvailabilityCallback(object : CameraManager.AvailabilityCallback() { override fun onCameraUnavailable(id: String) { cams += id }; override fun onCameraAvailable(id: String) { cams -= id } }, h); Thread.sleep(120) }

    // ---------- the PC: asked at most every two minutes ----------
    @Volatile private var stats = JSONObject(); @Volatile private var asked = 0L; @Volatile private var on = ""
    /** the last answer, without asking (for a page that only shows it) */
    fun pcSeen() = on
    private fun pc(): String {
        if (Engine.prefs().getString("pc", "").isNullOrEmpty()) return ""; val now = System.currentTimeMillis(); if (now - asked in 0..120_000) return on
        // a page asks: it gets the last answer at once and the new one the next time
        if (Thread.currentThread().name.startsWith("JavaBridge")) { if (!asking) { asking = true; Engine.soon { try { ask() } finally { asking = false } } }; return on }
        return ask()
    }
    @Volatile private var asking = false
    private fun ask(): String {
        on = try { stats = Phone.pc().call("GET", "/pc/stats", null, 12_000); "true" } catch (e: Problem) { if (e.message == "The PC isn't online") "false" else "" } catch (_: Exception) { "" }
        asked = System.currentTimeMillis(); return on
    }

    // ---------- since when ----------
    private val mem: JSONObject by lazy { runCatching { JSONObject(Engine.prefs().getString("states", "{}")!!) }.getOrDefault(JSONObject()) }
    private fun keep() = Engine.prefs().edit().putString("states", mem.toString()).apply()
    @Synchronized fun mins(n: String): Double? = Since(mem).mins(n, System.currentTimeMillis())
    fun learn(s: Sugar) { synchronized(this) { s.learn(mem); keep() } }
    @Synchronized fun boosts(): JSONArray = mem.optJSONArray("boosts") ?: JSONArray()

    @Volatile private var use: Set<String> = emptySet()
    fun used() = use
    /** which of them something waits for, or wants to know since when */
    fun sync() { val t = Store.db.toString() + Home.words(); use = ALL.filter { t.contains("\"s\":\"$it\"") || t.contains("${it}_for") }.toSet() }
    private fun triggers() = Engine.triggers().map { it.second }.filter { it.optString("t") == "state" }
    private fun go(names: Collection<String>, get: (String) -> String?, start: (String) -> Long?) {
        val now = System.currentTimeMillis(); val l = names.map { Triple(it, get(it), start(it)) }
        val hits = synchronized(this) { val s = Since(mem); val was = mem.optJSONObject("boost")?.optBoolean("v")
            for ((n, v, at) in l) s.see(n, if (v.isNullOrBlank()) null else Text.truth(v), now, at)
            if (was == false && mem.optJSONObject("boost")?.optBoolean("v") == true) { val b = boosts(); mem.put("boosts", JSONArray((0 until b.length()).map { b.getLong(it) }.takeLast(9) + mem.getJSONObject("boost").getLong("at"))) }
            s.hits(triggers().filter { it.optString("s") in names }, now, names).also { keep() } }
        for (h in hits) { val p = h.split(":"); Engine.event("state", mapOf("hit" to h, "on" to p[2], "what" to p[1])) }
    }
    fun ski(s: SkiDay, start: (String) -> Long?) = go(SkiDay.STATES, s::value, start)
    fun sugar(s: Sugar) = go(Sugar.STATES, s::value, s::start)
    /** the phone and the PC; false: nothing to look at */
    fun look() { values(); val l = (PHONE + PC).filter { it in use }; if (l.isNotEmpty()) go(l, { runCatching { Phone.live(it) }.getOrNull() }) { null } }
    fun said(n: String) = n.replace("_on", "").replace('_', ' ')
    fun watching() = use.any { it in PHONE || it in PC } || Engine.uses("value")
    // ---------- "a value goes over or under": starts something each time it becomes true ----------
    private val been = HashMap<String, Boolean>()
    @Synchronized private fun values() {
        val l = Engine.triggers().map { it.second }.filter { it.optString("t") == "value" }.distinctBy(Fits::valueKey); been.keys.retainAll(l.map(Fits::valueKey).toSet())
        for (t in l) { val a = Pop.fillOne(t.optString("a")); val b = Pop.fillOne(t.optString("b")); if (a.isBlank() || a.startsWith("⚠") || b.startsWith("⚠")) continue          // unknown just now: neither
            val k = Fits.valueKey(t); val yes = Check.compare(a, t.optString("op", "gt"), b); if (been.put(k, yes) == false && yes) Engine.event("value", mapOf("hit" to k, "value" to a)) }
    }
}
