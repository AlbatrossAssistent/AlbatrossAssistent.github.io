package io.github.albatrossassistent.ski

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.location.LocationListener
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.LocalDate

/**
 * The window: the page in assets/, served under an address of its own (HOST, which never leaves the phone), so it can read the
 * recorded days (day/) and, through net/, the map (World.kt) and the search for a village, and nothing else.
 */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private val ui = Handler(Looper.getMainLooper())
    private var want = ""                                                        // what the location permission was asked for

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        val light = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK != Configuration.UI_MODE_NIGHT_YES
        val bg = if (light) 0xFFF2F2F7.toInt() else Color.BLACK                 // the page and the tab bar of ski.css
        window.decorView.setBackgroundColor(bg)
        @Suppress("DEPRECATION") run { window.statusBarColor = bg; window.navigationBarColor = if (light) 0xFFF9F9FB.toInt() else 0xFF161618.toInt() }
        web = WebView(this).apply {
            setBackgroundColor(bg)
            settings.javaScriptEnabled = true
            settings.allowFileAccess = false; settings.allowContentAccess = false
            isVerticalScrollBarEnabled = false; overScrollMode = WebView.OVER_SCROLL_NEVER
            addJavascriptInterface(Bridge(), "Ski")
            webViewClient = Client(applicationContext)
        }
        setContentView(web, ViewGroup.LayoutParams(-1, -1))
        // Android 15 draws apps under the bars: keep the page between them, and above the keyboard
        if (Build.VERSION.SDK_INT >= 30) web.setOnApplyWindowInsetsListener { _, i ->
            val s = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
            (web.layoutParams as ViewGroup.MarginLayoutParams).let { if (it.topMargin != s.top || it.bottomMargin != s.bottom || it.leftMargin != s.left || it.rightMargin != s.right) { it.setMargins(s.left, s.top, s.right, s.bottom); web.layoutParams = it } }
            WindowInsets.CONSUMED
        }
        if (Build.VERSION.SDK_INT >= 30) (if (light) 24 else 0).let { window.insetsController?.setSystemBarsAppearance(it, 24) }       // dark icons on white (status 8 + navigation 16)
        else @Suppress("DEPRECATION") { window.decorView.systemUiVisibility = if (light) 0x2010 else 0 }
        web.loadUrl("https://$HOST/index.html?theme=" + if (light) "light" else "dark")
        if (b == null) asked(intent)
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(0) { back() }
    }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); asked(i) }
    /** Moonbase Shortcuts begins a day through a door of its own (StartDay, only for apps with the same signature) */
    private fun asked(i: Intent?) { if ((i?.component?.className?.endsWith(".StartDay") == true || i?.action == BEGIN) && i.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) ui.postDelayed({ if (Days.active(this).isEmpty() && ready("start")) begin() }, 400) }
    override fun onResume() {
        super.onResume(); web.onResume()
        // forgotten yesterday and no longer running: that day is over
        if (!Recorder.running && Days.active(this).let { it.isNotEmpty() && it != LocalDate.now().toString() }) Days.setActive(this, "")
        // the recording was cut off (the phone restarted, Android ended the app): go on with it
        if (Days.active(this).isNotEmpty() && !Recorder.running) { if (Recorder.allowed(this)) runCatching { Recorder.start(this) } else Days.setActive(this, "") }
        Update.check(applicationContext) { runOnUiThread { Update.offer(this) } }; Backup.catchUp(this); World.check(applicationContext); Auto.again(applicationContext)
        if (passes) nfcOn()
    }
    // ---------- ski passes (NFC) ----------
    /** the page wants passes read: from its "Ski passes" opening until it closes, and only while the app is in front */
    private var passes = false
    private fun nfc() = NfcAdapter.getDefaultAdapter(this)
    private fun nfcState() = nfc().let { if (it == null) "none" else if (it.isEnabled) "on" else "off" }
    private fun nfcOn() {
        val a = nfc() ?: return; if (!a.isEnabled) return
        val flags = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_NFC_V
        runCatching { a.enableReaderMode(this, { t -> passRead(t) }, flags, null) }
    }
    private fun nfcOff() { runCatching { nfc()?.disableReaderMode(this) } }
    /** on NFC's own thread: read the card, then hand it to the page */
    private fun passRead(t: Tag) {
        val o = runCatching { Pass.read(t) }.getOrElse { JSONObject().put("error", "The card went away too soon. Hold it still a moment longer.") }
        ui.post { web.evaluateJavascript("window.skiPass && window.skiPass(" + JSONObject.quote(o.toString()) + ")", null) }
    }
    override fun onPause() { nfcOff(); web.onPause(); super.onPause() }
    /** while guiding and nothing is recorded: positions once a second for the voice, as long as the app is open */
    private var guideEar: LocationListener? = null
    @SuppressLint("MissingPermission")
    private fun follow(on: Boolean) {
        val lm = getSystemService(LocationManager::class.java); guideEar?.let { lm.removeUpdates(it) }; guideEar = null
        if (!on || Recorder.running || !Recorder.allowed(this)) return
        val l = object : LocationListener {
            override fun onLocationChanged(x: android.location.Location) { Live.take(x); Nav.take(this@MainActivity, x); if (!Nav.on) follow(false) }
            override fun onProviderDisabled(p: String) {}
            override fun onProviderEnabled(p: String) {}
            @Deprecated("older Androids call it") override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {}
        }
        guideEar = l; runCatching { lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, l, mainLooper) }
    }
    override fun onDestroy() {
        guideEar?.let { getSystemService(LocationManager::class.java).removeUpdates(it) }; (web.parent as? ViewGroup)?.removeView(web); web.destroy(); super.onDestroy() }
    private fun back() { web.evaluateJavascript("window.back ? window.back() : false") { if (it != "true") moveTaskToBack(true) } }
    @Deprecated("Android 12 and older") override fun onBackPressed() = back()

    /** the user chooses the backup file; the app only gets to read that one */
    private fun pick() {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/zip", "application/x-zip-compressed", "application/octet-stream"))
            .putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Documents/Moonbase Ski"))
        @Suppress("DEPRECATION") runCatching { startActivityForResult(i, 7) }
    }
    @Deprecated("the plain Activity has nothing newer") override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        if (code == 7 && result == RESULT_OK) data?.data?.let { Backup.restore(this, it) } else if (code == 8) { if (result == RESULT_OK) data?.data?.let { Raw.export(this, it) } } else if (code == 9) { val d = Days.prefs(this).getString("dayOut", "") ?: ""; if (result == RESULT_OK && d.isNotEmpty()) data?.data?.let { Raw.export(this, it, d) } } else @Suppress("DEPRECATION") super.onActivityResult(code, result, data)
    }

    private fun ready(what: String): Boolean {
        if (Recorder.allowed(this)) return true
        want = what
        val p = mutableListOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT >= 33 && what == "start") p += Manifest.permission.POST_NOTIFICATIONS
        requestPermissions(p.toTypedArray(), 1); return false
    }
    override fun onRequestPermissionsResult(code: Int, p: Array<String>, r: IntArray) {
        val w = want; want = ""
        if (code == 2) { Auto.again(applicationContext); if (!Auto.background(this)) runCatching { startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) }; return }
        if (Recorder.allowed(this)) { Live.note = ""; if (w == "start") begin() else if (w == "locate") locate() else if (w == "auto") allowAuto() else if (w == "fronttry") frontTry1() }
        else if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) Live.note = "Choose \"Precise\" location for Moonbase Ski in Android's settings: with the approximate one, speed and lifts can't be measured."
        else Live.note = "Allow the location for Moonbase Ski in Android's settings. It is only used while you record or ask for the map where you are."
    }
    /** starting by itself needs the location all the time; Android asks for that apart, after the location itself */
    private fun allowAuto() { if (!ready("auto")) return; if (Build.VERSION.SDK_INT >= 29 && !Auto.background(this)) requestPermissions(arrayOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION), 2) }
    private fun begin() {
        Live.note = ""
        if (!gpsOn()) Live.note = "Location is off. Turn it on in Android's quick settings."
        try { Recorder.start(this) } catch (e: Exception) { Days.setActive(this, ""); Live.note = "Recording couldn't start: " + (e.message ?: "try again") }
    }
    private fun frontTry1() { if (!Recorder.running) runCatching { startForegroundService(Intent(this, Recorder::class.java).setAction(Front.TEST)) }.onFailure { Front.log(this, "The test couldn't begin: " + (it.message ?: ""), false) } }
    private fun gpsOn() = runCatching { getSystemService(LocationManager::class.java).isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false)

    /** one position, for "where I am" without a recording */
    @SuppressLint("MissingPermission")
    private fun locate() {
        if (Recorder.running) return
        val lm = getSystemService(LocationManager::class.java)
        val on = lm.getProviders(true).filter { it == LocationManager.GPS_PROVIDER || it == LocationManager.NETWORK_PROVIDER }
        if (on.isEmpty()) { Live.note = "Location is off. Turn it on in Android's quick settings."; return }
        on.mapNotNull { runCatching { lm.getLastKnownLocation(it) }.getOrNull() }.maxByOrNull { it.time }?.let { if (System.currentTimeMillis() - it.time < 120_000) Live.take(it) }
        val l = object : LocationListener {
            override fun onLocationChanged(x: android.location.Location) { Live.take(x); lm.removeUpdates(this) }
            override fun onProviderDisabled(p: String) {}
            override fun onProviderEnabled(p: String) {}
            @Deprecated("older Androids call it") override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {}
        }
        for (p in on) runCatching { lm.requestLocationUpdates(p, 500L, 0f, l, mainLooper) }
        ui.postDelayed({ lm.removeUpdates(l) }, 60_000)
    }

    /** window.Ski in the page. Every method is called on a background thread. */
    inner class Bridge {
        private val c: Context get() = applicationContext
        private fun name(id: String) = Days.okDay(id)

        @JavascriptInterface fun state(): String {
            val rec = Recorder.running || Days.active(c).isNotEmpty()
            val today = LocalDate.now().toString()
            return JSONObject().put("rec", rec).put("id", Days.active(c).ifEmpty { if (Days.track(c, today).exists()) today else "" })
                .put("lat", Live.lat).put("lon", Live.lon).put("v", Live.speed.toDouble()).put("t", Live.time).put("gps", gpsOn()).put("note", Live.note)
                .put("online", online()).put("ended", Days.prefs(c).getString("ended", "") ?: "").put("brk", if (rec && Breaks.on(c)) JSONObject().put("since", Breaks.since(c) / 1000.0).put("until", Breaks.until(c).let { if (it > 1) it / 1000.0 else 0.0 }) else JSONObject.NULL).put("version", Update.version(c)).put("update", Update.json()).put("backup", Backup.json(c)).put("world", World.json(c)).toString()
        }
        @JavascriptInterface fun start() { ui.post { if (ready("start")) begin() } }
        @JavascriptInterface fun stop() { ui.post { Recorder.stop(c) } }
        @JavascriptInterface fun pause(minutes: Int) { ui.post { Recorder.pause(c, minutes.coerceIn(0, 600)) } }
        @JavascriptInterface fun goOn() { ui.post { Recorder.goOn(c) } }
        @JavascriptInterface fun locate() { ui.post { if (ready("locate")) this@MainActivity.locate() } }
        @JavascriptInterface fun auto(): String = Auto.json(c).toString()
        @JavascriptInterface fun hear(what: String) { Sound.play(c, if (what == "start") Sound.START else if (what == "fanfare") Sound.TOP else if (what == "message") Sound.MESSAGE else Sound.top(c), true) }
        @JavascriptInterface fun navStart(plan: String) { ui.post { runCatching { Nav.start(c, plan); follow(true) } } }
        @JavascriptInterface fun navStop() { ui.post { Nav.stop(); follow(false) } }
        @JavascriptInterface fun nav(): String = Nav.json()
        // Settings > Test
        @JavascriptInterface fun testEvent(json: String): Boolean = Link.test(c, json)
        @JavascriptInterface fun testVoice() { Voice.say(c, "Okay, off to the Gratalm. Take the Gratbahn chairlift, it's about six minutes up. At the top, go left and take slope 12, the red one.") }
        @JavascriptInterface fun voices(): String = Voice.list(c).toString()
        @JavascriptInterface fun voiceSettings() { ui.post { runCatching { startActivity(Intent("com.android.settings.TTS_SETTINGS")) } } }
        @JavascriptInterface fun sugar(): String = Sugar.now(c)?.toString() ?: ""
        /** the screen for the phone that is taken out: what is missing for it and what came of the last try, the settings for that, trying it, how it looks */
        @JavascriptInterface fun front(): String = Front.health(c).toString()
        @JavascriptInterface fun frontTry() { ui.post { if (ready("fronttry")) frontTry1() } }
        /** a stretch of a day, corrected by hand: "c" = car, bus or train, "s" = on skis. It is kept as a line of the day's file */
        @JavascriptInterface fun correct(id: String, from: Double, to: Double, k: String) {
            if (!name(id) || !Days.track(c, id).exists() || !(from > 0 && to > from) || k !in setOf("c", "s")) return
            java.io.FileOutputStream(Days.track(c, id), true).use { it.write(String.format(java.util.Locale.US, "\n#k,%.1f,%.1f,%s\n", from, to, k).toByteArray()) }; Link.tell(c); Backup.soon(c)
        }
        /** "Help improve detection": what is kept, saving it where the user says, deleting it (Motion.kt) */
        @JavascriptInterface fun motion(): String = Raw.json(c).toString()
        @JavascriptInterface fun motionClear() = Raw.clear(c)
        @JavascriptInterface fun motionExport() { ui.post { @Suppress("DEPRECATION") runCatching { startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/zip").putExtra(Intent.EXTRA_TITLE, "Moonbase Ski motion " + LocalDate.now() + ".zip"), 8) } } }
        /** one day into a file the user keeps or sends: its track, and the readings of that day if there are any */
        @JavascriptInterface fun dayExport(id: String) { if (!name(id) || !Days.track(c, id).exists()) return; Days.prefs(c).edit().putString("dayOut", id).apply()
            ui.post { @Suppress("DEPRECATION") runCatching { startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/zip").putExtra(Intent.EXTRA_TITLE, "Moonbase Ski day $id.zip"), 9) } } }
        @JavascriptInterface fun frontAllow(what: String) { ui.post { Front.settings(this@MainActivity, what) } }
        @JavascriptInterface fun frontTest() { ui.post { startActivity(Intent(this@MainActivity, FrontActivity::class.java).putExtra("test", true)) } }
        @JavascriptInterface fun testCheck() { Auto.check(c) }
        @JavascriptInterface fun testChecked(): String = Auto.checked?.toString() ?: ""
        @JavascriptInterface fun shortcuts(): Boolean = runCatching { c.packageManager.getPackageInfo("io.github.albatrossassistent.shortcuts", 0); true }.getOrDefault(false)
        @JavascriptInterface fun allowAuto() { ui.post { this@MainActivity.allowAuto() } }
        @JavascriptInterface fun nfc(): String = nfcState()
        @JavascriptInterface fun nfcStart(): String { ui.post { passes = true; nfcOn() }; return nfcState() }
        @JavascriptInterface fun nfcStop() { ui.post { passes = false; nfcOff() } }
        @JavascriptInterface fun nfcSettings() { ui.post { runCatching { startActivity(Intent(android.provider.Settings.ACTION_NFC_SETTINGS)) }.onFailure { runCatching { startActivity(Intent(android.provider.Settings.ACTION_WIRELESS_SETTINGS)) } } } }
        @JavascriptInterface fun pref(k: String): String = if (k in Days.PREFS) Days.prefs(c).getString(k, "") ?: "" else ""
        @JavascriptInterface fun setPref(k: String, v: String) { if (k in Days.PREFS) { Days.prefs(c).edit().putString(k, v.take(if (k == "passes") 8000 else 200)).apply(); if (k != "view" && k != "area") Backup.soon(c); if (k == "auto") { Days.prefs(c).edit().remove("autoNote").apply(); Auto.again(c) } } }

        @JavascriptInterface fun days(): String {
            val a = JSONArray()
            Days.dir(c).listFiles { f -> f.extension == "trk" }?.sorted()?.forEach { f ->
                val id = f.nameWithoutExtension
                a.put(JSONObject().put("id", id).put("size", f.length()).put("sum", runCatching { JSONObject(File(Days.dir(c), "$id.sum").readText()) }.getOrNull() ?: JSONObject.NULL))
            }
            return a.toString()
        }
        @JavascriptInterface fun saveDay(id: String, json: String) { if (name(id)) { File(Days.dir(c), "$id.sum").writeText(json); Backup.soon(c) } }
        @JavascriptInterface fun deleteDay(id: String) { if (name(id) && id != Days.active(c)) { Days.track(c, id).delete(); File(Days.dir(c), "$id.sum").delete(); if (id == LocalDate.now().toString()) Auto.finished(c, Auto.HAND); Backup.soon(c) } }

        @JavascriptInterface fun areas(): String {
            val a = JSONArray()
            Days.areas(c).listFiles { f -> f.extension == "head" }?.forEach { f ->
                runCatching { a.put(JSONObject(f.readText()).put("bytes", File(f.path.removeSuffix("head") + "json").length() + File(f.path.removeSuffix("head") + "hgt").length())) }
            }
            return a.toString()
        }
        @JavascriptInterface fun deleteArea(id: String) { if (Days.okArea(id)) { for (x in listOf("head", "json", "hgt")) File(Days.areas(c), "$id.$x").delete(); Backup.soon(c) } }

        @JavascriptInterface fun backup() = Backup.soon(c, 0)
        @JavascriptInterface fun restore() { ui.post { pick() } }

        @JavascriptInterface fun getMap(what: String) = World.get(c, what)
        @JavascriptInterface fun dropMap(what: String) = World.drop(c, what)
        @JavascriptInterface fun checkMap() = World.check(c)
        @JavascriptInterface fun checkUpdate() = Update.check(c, true)
        @JavascriptInterface fun update() { ui.post { Update.install(this@MainActivity) } }
        private fun online() = runCatching { val m = getSystemService(ConnectivityManager::class.java); m.getNetworkCapabilities(m.activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true }.getOrDefault(false)
    }

    private class Client(private val c: Context) : WebViewClient() {
        override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
            if (r.url.host == HOST) return false
            if (r.url.scheme == "https") runCatching { v.context.startActivity(Intent(Intent.ACTION_VIEW, r.url)) }
            return true
        }
        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse = try { if (r.url.host == HOST && r.method == "GET") serve(r.url) else fail(403) } catch (_: java.io.FileNotFoundException) { fail(404) } catch (_: java.io.IOException) { fail(599) } catch (_: Exception) { fail(500) }

        private fun ok(type: String, s: InputStream) = WebResourceResponse(type, if (type.startsWith("text") || type.endsWith("json")) "utf-8" else null, 200, "OK", mapOf("Cache-Control" to "no-store"), s)
        private fun fail(code: Int) = WebResourceResponse("text/plain", "utf-8", code, "Error", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        private fun serve(u: Uri): WebResourceResponse {
            val p = u.pathSegments
            if (p.size == 2 && p[0] == "day" && Days.okDay(p[1])) {
                val from = u.getQueryParameter("from")?.toLongOrNull() ?: 0L
                return ok("application/octet-stream", FileInputStream(Days.track(c, p[1])).also { it.channel.position(maxOf(0L, from)) })
            }
            if (p.isNotEmpty() && p[0] == "net") return net(u, p)
            val f = p.singleOrNull()?.takeIf { it in FILES } ?: return fail(404)
            return ok(when (f.substringAfterLast(".")) { "html" -> "text/html"; "js" -> "text/javascript"; "json" -> "application/json"; "png" -> "image/png"; else -> "text/css" }, c.assets.open(f))
        }
        private fun net(u: Uri, p: List<String>): WebResourceResponse {
            // lifts and slopes: from the phone's own copy of Europe
            if (p.size == 3 && p[1] == "piece") World.piece(c, p[2])?.let { return ok("application/json", ByteArrayInputStream(it)) } ?: run { if (World.lifts.here(c)) return fail(404) }
            if (p.size == 3 && p[1] == "ground" && (p[2] == "index" || p[2] == "all" || GROUND.matches(p[2]))) return World.ground(c, p[2])?.let { ok(if (!GROUND.matches(p[2])) "application/json" else "application/octet-stream", ByteArrayInputStream(it)) } ?: fail(404)
            if (p.size == 3 && p[1] == "land" && GROUND.matches(p[2])) return World.land(c, p[2])?.let { ok("application/octet-stream", ByteArrayInputStream(it)) } ?: fail(404)
            if (p.size == 3 && p[1] == "fine" && FINE.matches(p[2])) return fine(p[2])?.let { ok("image/webp", ByteArrayInputStream(it)) } ?: fail(404)
            if (p.size == 3 && p[1] == "live" && LIVE.matches(p[2])) return live(p[2])?.let { ok("application/json", ByteArrayInputStream(it)) } ?: fail(404)
            return web(u, p)
        }
        /** the ski areas' own reports (LiftRadar): "index", or one area's lifts as "at_hintertux". Read at most once an hour; without reception the last one,
            which live.js only uses while it is from today or yesterday */
        private fun live(name: String): ByteArray? {
            val dir = java.io.File(c.cacheDir, "live").apply { mkdirs() }; val f = java.io.File(dir, "$name.json"); val age = System.currentTimeMillis() - f.lastModified(); if (f.length() > 0 && age in 0 until 3_600_000) return f.readBytes()
            return try {
                val h = URL("https://liftradar.eu/json/" + (if (name == "index") "index.json" else name.replaceFirst('_', '/') + ".details.json")).openConnection() as HttpURLConnection
                h.connectTimeout = 10_000; h.readTimeout = 20_000; h.setRequestProperty("User-Agent", "MoonbaseSki/${Update.version(c)} (Android; github.com/albatrossassistent)")
                if (h.responseCode != 200) { h.disconnect(); throw java.io.IOException("no report") }
                val b = h.inputStream.use { it.readBytes() }; if (b.size > 8_000_000) throw java.io.IOException("too long")
                val t = java.io.File(dir, "$name.${Thread.currentThread().id}"); t.writeBytes(b); t.renameTo(f)
                dir.listFiles()?.takeIf { it.size > 80 }?.sortedBy { it.lastModified() }?.take(20)?.forEach { it.delete() }
                b
            } catch (_: java.io.IOException) { f.takeIf { it.length() > 0 }?.readBytes() }
        }
        /** fine heights around an opened slope (Mapterhorn): kept on the phone, the oldest go when there are more than 400 */
        private fun fine(name: String): ByteArray? {
            val dir = java.io.File(c.cacheDir, "fine").apply { mkdirs() }; val f = java.io.File(dir, "$name.webp"); if (f.length() > 0) { f.setLastModified(System.currentTimeMillis()); return f.readBytes() }
            val h = URL("https://tiles.mapterhorn.com/" + name.replace('_', '/') + ".webp").openConnection() as HttpURLConnection
            h.connectTimeout = 10_000; h.readTimeout = 15_000; h.setRequestProperty("User-Agent", "MoonbaseSki/${Update.version(c)} (Android; github.com/albatrossassistent)")
            if (h.responseCode != 200) { h.disconnect(); return null }
            val b = h.inputStream.use { it.readBytes() }; if (b.size > 3_000_000) return null
            val t = java.io.File(dir, "$name.${Thread.currentThread().id}"); t.writeBytes(b); t.renameTo(f)
            dir.listFiles()?.takeIf { it.size > 400 }?.sortedBy { it.lastModified() }?.take(100)?.forEach { it.delete() }
            return b
        }
        private fun web(u: Uri, p: List<String>): WebResourceResponse {
            fun q(k: String) = URLEncoder.encode(u.getQueryParameter(k) ?: "", "UTF-8")
            val (url, type, wait) = when {
                p.size == 3 && p[1] == "piece" && (p[2] == "tours" || p[2] == "areas" || PIECE.matches(p[2])) -> Triple(PIECES + "eu/" + p[2] + ".json.gz", "application/json", 20_000)
                // a recorded day outside Europe
                p.size == 3 && p[1] == "world" && PIECE.matches(p[2]) -> Triple(PIECES + p[2] + ".json.gz", "application/json", 20_000)
                // the way by car (FOSSGIS' routing server, OpenStreetMap) and by bus and train (Transitous): only the two places are sent
                p.size == 2 && p[1] == "drive" && PLACE.matches(u.getQueryParameter("from") ?: "") && PLACE.matches(u.getQueryParameter("to") ?: "") -> {
                    val (a, b) = listOf("from", "to").map { k -> u.getQueryParameter(k)!!.split(",") }
                    Triple("https://routing.openstreetmap.de/routed-car/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=polyline6", "application/json", 25_000)
                }
                // the car's times between a few starts (the first n) and ends at once, to choose the valleys where the car starts and ends
                p.size == 2 && p[1] == "table" -> {
                    val l = (u.getQueryParameter("pts") ?: "").split(";"); val n = u.getQueryParameter("n")?.toIntOrNull() ?: 0
                    if (l.size !in 2..16 || !l.all { PLACE.matches(it) } || n !in 1 until l.size) return fail(400)
                    val xy = l.joinToString(";") { val a = it.split(","); "${a[1]},${a[0]}" }
                    Triple("https://routing.openstreetmap.de/routed-car/table/v1/driving/$xy?sources=" + (0 until n).joinToString(";") + "&destinations=" + (n until l.size).joinToString(";") + "&annotations=duration,distance", "application/json", 25_000)
                }
                p.size == 2 && p[1] == "transit" && PLACE.matches(u.getQueryParameter("from") ?: "") && PLACE.matches(u.getQueryParameter("to") ?: "") ->
                    Triple("https://api.transitous.org/api/v5/plan?fromPlace=" + q("from") + "&toPlace=" + q("to") + (u.getQueryParameter("time")?.takeIf { TIME.matches(it) }?.let { "&time=$it" } ?: ""), "application/json", 30_000)
                // the weather of the last week at a slope, for the estimate of its snow (Open-Meteo): only a rounded place and a height are sent
                p.size == 2 && p[1] == "snow" && ROUGH.matches(u.getQueryParameter("at") ?: "") && Regex("\\d{1,4}").matches(u.getQueryParameter("high") ?: "") -> {
                    val (a, b) = u.getQueryParameter("at")!!.split(",")
                    Triple("https://api.open-meteo.com/v1/forecast?latitude=$a&longitude=$b&elevation=${u.getQueryParameter("high")}&hourly=temperature_2m,snowfall,snow_depth,rain,wind_speed_10m,shortwave_radiation&past_days=7&forecast_days=1&timezone=auto", "application/json", 15_000)
                }
                p.size == 2 && p[1] == "search" -> Triple("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=en&q=" + q("q"), "application/json", 20_000)
                else -> return fail(404)
            }
            val h = URL(url).openConnection() as HttpURLConnection
            h.connectTimeout = 15_000; h.readTimeout = wait; h.setRequestProperty("User-Agent", "MoonbaseSki/${Update.version(c)} (Android; github.com/albatrossassistent)")
            // read to the end and not disconnected: the next tile goes over the same connection, which is much quicker
            val code = h.responseCode; if (code != 200) { h.disconnect(); return fail(if (code in 400..598) code else 502) }
            return ok(type, ByteArrayInputStream(h.inputStream.use { s -> if (url.endsWith(".gz")) java.util.zip.GZIPInputStream(s).readBytes() else s.readBytes() }))
        }
    }

    companion object {
        private const val HOST = "appassets.androidplatform.net"                // Google keeps this name free for apps' own pages
        private val FILES = setOf("index.html", "ski.css", "three.min.js", "area.js", "ground.js", "analyze.js", "travel.js", "ways.js", "morph.js", "map3d.js", "scenery.js", "places.js", "map.css", "app.js", "route.js", "slope.js", "conditions.js", "live.js", "lifts.json", "pass.js", "fx.js", "struck.js", "guide.js", "guide.css", "guides.js", "guides.css", "guides-de.js", "europe.png")
        /** lifts and slopes in pieces (eu/: Europe, with huts and sights), made every week by tools/ski-data.js */
        const val BEGIN = "io.github.albatrossassistent.ski.BEGIN"
        const val PIECES = "https://raw.githubusercontent.com/AlbatrossAssistent/AlbatrossAssistent.github.io/ski-data/"
        private val LIVE = Regex("index|[a-z]{2}_[a-z0-9-]{1,80}")
        private val TIME = Regex("""\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ""")
        private val PLACE = Regex("""-?\d{1,2}(\.\d{1,6})?,-?\d{1,3}(\.\d{1,6})?""")
        private val PIECE = Regex("""-?\d{1,3}_-?\d{1,3}""")
        private val FINE = Regex("""14_\d{1,5}_\d{1,5}""")
        private val ROUGH = Regex("""-?\d{1,2}\.\d{2},-?\d{1,3}\.\d{2}""")
        private val GROUND = Regex("""[012]_-?\d{1,5}_-?\d{1,5}""")
    }
}
