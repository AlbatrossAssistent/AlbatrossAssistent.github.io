package io.github.albatrossassistent.shortcuts

import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.app.WallpaperManager
import android.bluetooth.BluetoothManager
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.ContactsContract
import android.telephony.SmsManager
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionRequest
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.DetectedActivity
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Public holidays: Germany is worked out on the phone. For another country only the country and the year are sent to date.nager.at, once a year. */
object DayOff {
    private fun cfg() = Store.db.optJSONObject("holidays") ?: JSONObject()
    private val lists = ConcurrentHashMap<String, List<Holidays.Day>>()
    private fun file(k: String) = File(Engine.app.filesDir, "holidays-$k.json")
    private fun list(c: String, y: Int): List<Holidays.Day>? = "$c-$y".let { k -> lists[k] ?: runCatching { Holidays.read(file(k).readText()) }.getOrNull()?.also { lists[k] = it } }
    fun on(d: LocalDate) = Holidays.on(d, cfg(), ::list)
    @Volatile private var tried = 0L
    fun prepare() {
        val c = Holidays.country(cfg()); if (c == "DE" || System.currentTimeMillis() - tried < 10 * 60_000) return
        val y = LocalDate.now().year; val l = listOf(y, y + 1).filter { list(c, it) == null }; if (l.isEmpty()) return
        tried = System.currentTimeMillis()
        Engine.soon { for (n in l) runCatching { val h = URL("https://date.nager.at/api/v3/PublicHolidays/$n/$c").openConnection() as HttpURLConnection; h.connectTimeout = 15_000; h.readTimeout = 15_000; val t = h.inputStream.use { String(it.readBytes()) }; Holidays.read(t); file("$c-$n").writeText(t) }; Engine.tick() }
    }
    fun again() { tried = 0; prepare() }
}

/** walking, driving ...: Google's service on the phone works it out from the movement sensors and tells about each change */
object Moving {
    private val KINDS = mapOf("still" to DetectedActivity.STILL, "walk" to DetectedActivity.WALKING, "run" to DetectedActivity.RUNNING, "bike" to DetectedActivity.ON_BICYCLE, "car" to DetectedActivity.IN_VEHICLE)
    private var on = false
    fun now(): String = Engine.prefs().let { if (System.currentTimeMillis() - it.getLong("movingAt", 0) < 12 * 3600_000L) it.getString("moving", "") ?: "" else "" }
    @SuppressLint("MissingPermission") @Synchronized fun sync(c: Context) {
        val want = Engine.uses("moving") && Allow.has(c, "activity"); if (want == on) return; on = want
        val pi = PendingIntent.getBroadcast(c, 31, Intent(c, MovingReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0); val a = ActivityRecognition.getClient(c)
        if (want) a.requestActivityTransitionUpdates(ActivityTransitionRequest(KINDS.values.map { ActivityTransition.Builder().setActivityType(it).setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER).build() }), pi).addOnFailureListener { on = false } else a.removeActivityTransitionUpdates(pi)
    }
    fun got(i: Intent) { val e = ActivityTransitionResult.extractResult(i)?.transitionEvents?.lastOrNull() ?: return; val k = KINDS.entries.firstOrNull { it.value == e.activityType }?.key ?: return
        val was = now(); Engine.prefs().edit().putString("moving", k).putLong("movingAt", System.currentTimeMillis()).apply(); if (k != was) Engine.event("moving", mapOf("on" to k)) }
}
class MovingReceiver : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) = Moving.got(i) }

/** A Wi-Fi or Bluetooth device with a certain name comes near or goes away. Part of the Watcher; only runs while a shortcut waits for one. */
class Around(private val c: Context, private val ui: Handler) {
    private val seen = HashMap<String, Long>(); private val here = HashSet<String>(); private var begun = 0L; private var wifi = false; private var bt = emptySet<String>()
    private fun names(t: String) = Engine.triggers().map { it.second }.filter { it.optString("t") == t }.map { it.optString("name").trim() }.filter { it.isNotEmpty() }.toSet()
    fun sync() {
        val w = names("wifinear").isNotEmpty() && Allow.has(c, "location"); val b = if (Allow.has(c, "btnear")) names("btnear") else emptySet()
        if (w != wifi) { wifi = w; if (w) { val f = IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION); if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(scan, f, Context.RECEIVER_EXPORTED) else @Suppress("UnspecifiedRegisterReceiverFlag") c.registerReceiver(scan, f); ask.run() } else { runCatching { c.unregisterReceiver(scan) }; ui.removeCallbacks(ask) } }
        if (b != bt) { ble(false); bt = b; ble(true) }
        ui.removeCallbacks(tick); if (wifi || bt.isNotEmpty()) { if (begun == 0L) begun = System.currentTimeMillis(); ui.postDelayed(tick, 30_000) } else { begun = 0; here.clear(); seen.clear() }
    }
    fun stop() { if (wifi) runCatching { c.unregisterReceiver(scan) }; wifi = false; ble(false); bt = emptySet(); ui.removeCallbacks(tick); ui.removeCallbacks(ask) }
    @Suppress("DEPRECATION") private val ask = object : Runnable { override fun run() { runCatching { c.applicationContext.getSystemService(WifiManager::class.java).startScan() }; ui.postDelayed(this, 4 * 60_000) } }
    private val scan = object : BroadcastReceiver() { @SuppressLint("MissingPermission") override fun onReceive(x: Context, i: Intent) {
        val l = runCatching { @Suppress("DEPRECATION") c.applicationContext.getSystemService(WifiManager::class.java).scanResults.map { it.SSID.trim('"') } }.getOrDefault(emptyList()); for (n in names("wifinear")) if (l.any { it.equals(n, true) }) spot("wifinear", n) } }
    @SuppressLint("MissingPermission") private fun ble(on: Boolean) { val s = runCatching { c.getSystemService(BluetoothManager::class.java)?.adapter?.bluetoothLeScanner }.getOrNull() ?: return
        runCatching { if (!on) s.stopScan(found) else if (bt.isNotEmpty()) s.startScan(bt.map { ScanFilter.Builder().setDeviceName(it).build() }, ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_POWER).build(), found) } }
    private val found = object : ScanCallback() { @SuppressLint("MissingPermission") override fun onScanResult(t: Int, r: ScanResult) { val n = r.scanRecord?.deviceName ?: runCatching { r.device.name }.getOrNull() ?: return; ui.post { bt.firstOrNull { it.equals(n, true) }?.let { spot("btnear", it) } } } }
    private fun spot(t: String, n: String) { val k = "$t:$n"; val now = System.currentTimeMillis(); seen[k] = now; if (here.add(k) && now - begun > 20_000) Engine.event(t, mapOf("on" to "near", "name" to n)) }       // what is here at the start doesn't count
    private val tick = object : Runnable { override fun run() { val now = System.currentTimeMillis(); for (k in here.toList()) if (now - (seen[k] ?: 0) > (if (k.startsWith("wifi")) 11 else 4) * 60_000L) { here -= k; Engine.event(k.substringBefore(':'), mapOf("on" to "gone", "name" to k.substringAfter(':'))) }; ui.postDelayed(this, 30_000) } }
}

object More {
    /** a file name in the app's own folder; "" makes one from the time */
    fun file(name: String, start: String, end: String): File {
        val n = name.trim().ifEmpty { start + "-" + java.time.LocalDateTime.now().format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd-HHmmss")) }.let { if (it.endsWith(end, true)) it else it + end }
        if (n.length > 80 || n.any { it in "/\\:*?\"<>|" } || n.startsWith(".")) throw Problem("“$n” can't be a file's name"); return File(Phone.files(), n)
    }
    /** also into the phone's own gallery or recordings */
    fun publish(c: Context, f: File, mime: String) {
        if (Build.VERSION.SDK_INT < 29) throw Problem("Saving into the gallery needs Android 10")
        val audio = mime.startsWith("audio"); val u = c.contentResolver.insert(if (audio) android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI else android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, android.content.ContentValues().apply { put("_display_name", f.name); put("mime_type", mime); put("relative_path", if (audio) "Music/Moonbase Shortcuts" else "Pictures/Moonbase Shortcuts") }) ?: throw Problem("It couldn't be saved there")
        c.contentResolver.openOutputStream(u)!!.use { o -> f.inputStream().use { it.copyTo(o) } }
    }
    /** never bigger than needed: a 50-megapixel photo would fill the memory */
    fun picture(f: File, max: Int): Bitmap? { val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }; BitmapFactory.decodeFile(f.path, o); var n = 1; while (maxOf(o.outWidth, o.outHeight) / (n * 2) >= max) n *= 2; return BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = n }) }

    fun wallpaper(c: Context, s: JSONObject, run: Run) {
        val b = if (s.optString("from", "file") == "color") Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply { eraseColor(runCatching { Color.parseColor(s.optString("color")) }.getOrDefault(Color.BLACK)) }
            else { val n = run.str(s, "file").trim(); if (n.isEmpty()) throw Problem("Choose a picture first"); picture(file(n, "", ""), 3000) ?: throw Problem("“$n” isn't a picture in the app's folder") }
        val w = when (s.optString("where", "home")) { "lock" -> WallpaperManager.FLAG_LOCK; "both" -> WallpaperManager.FLAG_LOCK or WallpaperManager.FLAG_SYSTEM; else -> WallpaperManager.FLAG_SYSTEM }
        try { c.getSystemService(WallpaperManager::class.java).setBitmap(b, null, true, w) } catch (_: Exception) { throw Problem("The phone didn't take the wallpaper") }
    }

    @SuppressLint("MissingPermission") fun contact(c: Context, name: String, run: Run, save: String) {
        Phone.need("contacts", "Contacts"); if (name.isBlank()) throw Problem("Whose number? It needs a name"); val P = ContactsContract.CommonDataKinds.Phone.CONTENT_FILTER_URI
        val l = ArrayList<Pair<String, String>>(); c.contentResolver.query(Uri.withAppendedPath(P, Uri.encode(name.trim())), arrayOf(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER, ContactsContract.CommonDataKinds.Phone.IS_SUPER_PRIMARY), null, null, ContactsContract.CommonDataKinds.Phone.IS_SUPER_PRIMARY + " DESC")?.use { q -> while (q.moveToNext() && l.size < 50) l += (q.getString(0) ?: "") to (q.getString(1) ?: "") }
        val best = l.firstOrNull { it.first.equals(name.trim(), true) } ?: l.firstOrNull() ?: throw Problem("No “$name” with a number in the contacts")
        run.vars["name"] = best.first; run.put(save.ifEmpty { "number" }, best.second)
    }

    private val sent = ArrayDeque<Long>()
    /** costs money and can't be taken back, so a shortcut that goes round in circles is stopped after ten */
    fun sms(c: Context, number: String, text: String, run: Run) {
        Phone.need("sms", "Send text messages"); val to = number.filter { it.isDigit() || it == '+' || it == '*' || it == '#' }; if (to.length < 3) throw Problem("“$number” isn't a phone number"); if (text.isBlank()) throw Problem("The message is empty")
        synchronized(sent) { val now = System.currentTimeMillis(); while (sent.isNotEmpty() && now - sent.first() > 10 * 60_000) sent.removeFirst(); if (sent.size >= 10) throw Problem("Ten messages in ten minutes are the limit"); sent.addLast(now) }
        val m = (if (Build.VERSION.SDK_INT >= 31) c.getSystemService(SmsManager::class.java) else @Suppress("DEPRECATION") SmsManager.getDefault()) ?: throw Problem("This phone can't send text messages")
        val parts = m.divideMessage(text); val l = CountDownLatch(parts.size); var bad = false; val a = "sms." + System.nanoTime()
        val r = object : BroadcastReceiver() { override fun onReceive(x: Context, i: Intent) { if (resultCode != Activity.RESULT_OK) bad = true; l.countDown() } }
        if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(r, IntentFilter(a), Context.RECEIVER_NOT_EXPORTED) else @Suppress("UnspecifiedRegisterReceiverFlag") c.registerReceiver(r, IntentFilter(a))
        try { m.sendMultipartTextMessage(to, null, parts, ArrayList(parts.indices.map { PendingIntent.getBroadcast(c, it, Intent(a).setPackage(c.packageName), PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE) }), null)
            val end = System.currentTimeMillis() + 40_000; while (!l.await(300, TimeUnit.MILLISECONDS)) { if (run.stopped) throw Stopped(); if (System.currentTimeMillis() > end) throw Problem("The network didn't confirm the message") }; if (bad) throw Problem("The message wasn't sent") } finally { runCatching { c.unregisterReceiver(r) } }
    }
}

/**
 * Plug-ins of other apps, the way Locale and Tasker do it: the other app has a page for its settings, gives back a bundle, and later
 * gets that bundle with "do it" or is asked "is it so?". The bundle is kept as text, so only plain values can be kept.
 */
object Plug {
    private const val L = "com.twofortyfouram.locale.intent."; const val EDIT = L + "action.EDIT_SETTING"; const val EDIT_IF = L + "action.EDIT_CONDITION"; const val QUERY_NOW = L + "action.REQUEST_QUERY"
    const val BUNDLE = L + "extra.BUNDLE"; const val BLURB = L + "extra.BLURB"; const val CRUMB = L + "extra.BREADCRUMB"; const val WHO = L + "extra.ACTIVITY"
    fun list(c: Context, cond: Boolean): JSONArray { val pm = c.packageManager; return JSONArray(pm.queryIntentActivities(Intent(if (cond) EDIT_IF else EDIT), 0).filter { it.activityInfo.exported }.map { JSONObject().put("pkg", it.activityInfo.packageName).put("cls", it.activityInfo.name).put("label", it.loadLabel(pm).toString()).put("app", Phone.appName(it.activityInfo.packageName)) }.sortedBy { it.optString("app") + it.optString("label") }) }

    @Suppress("DEPRECATION") fun text(b: Bundle): String { val j = JSONObject(); for (k in b.keySet()) { val v = b.get(k) ?: continue
        val (t, x) = when (v) { is String -> "s" to v; is Boolean -> "z" to v; is Int -> "i" to v; is Long -> "l" to "$v"; is Float -> "f" to v.toDouble(); is Double -> "d" to v; is Bundle -> "b" to text(v); is Array<*> -> if (v.all { it is String }) "a" to JSONArray(v.toList()) else throw Problem("This plug-in's settings can't be kept"); is IntArray -> "n" to JSONArray(v.toList()); else -> throw Problem("This plug-in's settings can't be kept") }
        j.put(k, JSONObject().put("t", t).put("v", x)) }; return j.toString() }
    fun bundle(s: String): Bundle { val b = Bundle(); val j = runCatching { JSONObject(s) }.getOrDefault(JSONObject()); for (k in j.keys()) { val o = j.getJSONObject(k); when (o.getString("t")) { "s" -> b.putString(k, o.getString("v")); "z" -> b.putBoolean(k, o.getBoolean("v")); "i" -> b.putInt(k, o.getInt("v")); "l" -> b.putLong(k, o.getString("v").toLong()); "f" -> b.putFloat(k, o.getDouble("v").toFloat()); "d" -> b.putDouble(k, o.getDouble("v")); "b" -> b.putBundle(k, bundle(o.getString("v")))
        "a" -> o.getJSONArray("v").let { a -> b.putStringArray(k, Array(a.length()) { a.getString(it) }) }; "n" -> o.getJSONArray("v").let { a -> b.putIntArray(k, IntArray(a.length()) { a.getInt(it) }) } } }; return b }
    private fun target(c: Context, p: JSONObject?, action: String): Intent { val pkg = p?.optString("pkg") ?: ""; if (pkg.isEmpty()) throw Problem("Choose the plug-in first")
        val r = c.packageManager.queryBroadcastReceivers(Intent(L + action).setPackage(pkg), 0).firstOrNull()?.activityInfo ?: throw Problem("The app of this plug-in is gone"); return Intent(L + action).setComponent(ComponentName(r.packageName, r.name)) }
    fun fire(c: Context, s: JSONObject, run: Run) { val p = s.optJSONObject("plug"); c.sendBroadcast(target(c, p, "action.FIRE_SETTING").putExtra(BUNDLE, bundle(run.fill(p!!.optString("bundle")))).putExtra(BLURB, p.optString("blurb"))) }
    /** null: the plug-in doesn't know (yet) */
    fun query(c: Context, t: JSONObject): Boolean? { val p = t.optJSONObject("plug"); val l = CountDownLatch(1); var r = 18
        c.sendOrderedBroadcast(target(c, p, "action.QUERY_CONDITION").putExtra(BUNDLE, bundle(p!!.optString("bundle"))), null, object : BroadcastReceiver() { override fun onReceive(x: Context, i: Intent) { r = resultCode; l.countDown() } }, Handler(Looper.getMainLooper()), 18, null, null)
        l.await(10, TimeUnit.SECONDS); return if (r == 16) true else if (r == 17) false else null }
    fun ask(c: Context, t: JSONObject) = query(c, t) == (t.optString("on", "yes") == "yes")
    private val was = ConcurrentHashMap<String, Boolean>(); private val asked = ConcurrentHashMap<String, Long>()
    /** a plug-in says that something changed: ask the triggers that use it */
    fun changed(c: Context, who: String) { val now = System.currentTimeMillis(); if (now - (asked[who] ?: 0) < 700) return
        val l = Engine.triggers().map { it.second }.filter { it.optString("t") == "plug" && it.optJSONObject("plug")?.optString("cls") == who }.distinctBy(Fits::plugKey); if (l.isEmpty()) return; asked[who] = now
        for (t in l) { val k = Fits.plugKey(t); val v = runCatching { query(c, t) }.getOrNull() ?: continue; if (was.put(k, v) != v) Engine.event("plug", mapOf("on" to if (v) "yes" else "no", "id" to k)) } }
}
class PlugReceiver : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { val w = i.getStringExtra(Plug.WHO) ?: return; val done = goAsync(); Engine.soon { try { Plug.changed(c.applicationContext, w) } finally { done.finish() } } } }
