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
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Base64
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
 * recorded days (day/), the downloaded ski areas (area/) and, through net/, the three map services, and nothing else.
 */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private val ui = Handler(Looper.getMainLooper())
    private var want = ""                                                        // what the location permission was asked for

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        val light = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK != Configuration.UI_MODE_NIGHT_YES
        val bg = if (light) Color.WHITE else Color.BLACK
        window.decorView.setBackgroundColor(bg)
        @Suppress("DEPRECATION") run { window.statusBarColor = bg; window.navigationBarColor = bg }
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
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(0) { back() }
    }
    override fun onResume() {
        super.onResume(); web.onResume()
        // forgotten yesterday and no longer running: that day is over
        if (!Recorder.running && Days.active(this).let { it.isNotEmpty() && it != LocalDate.now().toString() }) Days.setActive(this, "")
        // the recording was cut off (the phone restarted, Android ended the app): go on with it
        if (Days.active(this).isNotEmpty() && !Recorder.running) { if (Recorder.allowed(this)) runCatching { Recorder.start(this) } else Days.setActive(this, "") }
        Update.check(applicationContext); Backup.catchUp(this); World.check(applicationContext)
    }
    override fun onPause() { web.onPause(); super.onPause() }
    override fun onDestroy() { (web.parent as? ViewGroup)?.removeView(web); web.destroy(); super.onDestroy() }
    private fun back() { web.evaluateJavascript("window.back ? window.back() : false") { if (it != "true") moveTaskToBack(true) } }
    @Deprecated("Android 12 and older") override fun onBackPressed() = back()

    /** the user chooses the backup file; the app only gets to read that one */
    private fun pick() {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/zip", "application/x-zip-compressed", "application/octet-stream"))
            .putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Documents/Moonbase Ski"))
        @Suppress("DEPRECATION") runCatching { startActivityForResult(i, 7) }
    }
    @Deprecated("the plain Activity has nothing newer") override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        if (code == 7 && result == RESULT_OK) data?.data?.let { Backup.restore(this, it) } else @Suppress("DEPRECATION") super.onActivityResult(code, result, data)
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
        if (Recorder.allowed(this)) { Live.note = ""; if (w == "start") begin() else if (w == "locate") locate() }
        else if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) Live.note = "Choose \"Precise\" location for Moonbase Ski in Android's settings: with the approximate one, speed and lifts can't be measured."
        else Live.note = "Allow the location for Moonbase Ski in Android's settings. It is only used while you record or ask for the map where you are."
    }
    private fun begin() {
        Live.note = ""
        if (!gpsOn()) Live.note = "Location is off. Turn it on in Android's quick settings."
        try { Recorder.start(this) } catch (e: Exception) { Days.setActive(this, ""); Live.note = "Recording couldn't start: " + (e.message ?: "try again") }
    }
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
        @JavascriptInterface fun pref(k: String): String = if (k in Days.PREFS) Days.prefs(c).getString(k, "") ?: "" else ""
        @JavascriptInterface fun setPref(k: String, v: String) { if (k in Days.PREFS) { Days.prefs(c).edit().putString(k, v.take(200)).apply(); if (k != "view" && k != "area") Backup.soon(c) } }

        @JavascriptInterface fun days(): String {
            val a = JSONArray()
            Days.dir(c).listFiles { f -> f.extension == "trk" }?.sorted()?.forEach { f ->
                val id = f.nameWithoutExtension
                a.put(JSONObject().put("id", id).put("size", f.length()).put("sum", runCatching { JSONObject(File(Days.dir(c), "$id.sum").readText()) }.getOrNull() ?: JSONObject.NULL))
            }
            return a.toString()
        }
        @JavascriptInterface fun saveDay(id: String, json: String) { if (name(id)) { File(Days.dir(c), "$id.sum").writeText(json); Backup.soon(c) } }
        @JavascriptInterface fun deleteDay(id: String) { if (name(id) && id != Days.active(c)) { Days.track(c, id).delete(); File(Days.dir(c), "$id.sum").delete(); Backup.soon(c) } }

        @JavascriptInterface fun areas(): String {
            val a = JSONArray()
            Days.areas(c).listFiles { f -> f.extension == "head" }?.forEach { f ->
                runCatching { a.put(JSONObject(f.readText()).put("bytes", File(f.path.removeSuffix("head") + "json").length() + File(f.path.removeSuffix("head") + "hgt").length())) }
            }
            return a.toString()
        }
        /** the head is written last: an area counts only when all of it is there. hgt = "": the ground stays as it is */
        @JavascriptInterface fun saveArea(id: String, head: String, json: String, hgt: String): String {
            if (!Days.okArea(id)) return "bad id"
            return try {
                val d = Days.areas(c)
                if (hgt.isEmpty()) { if (!File(d, "$id.hgt").exists()) return "gone" } else { File(d, "$id.head").delete(); File(d, "$id.hgt").writeBytes(Base64.decode(hgt, Base64.DEFAULT)) }
                File(d, "$id.json.new").let { it.writeText(json); it.renameTo(File(d, "$id.json")) }; File(d, "$id.head").writeText(head); Backup.soon(c); "ok"
            } catch (e: Exception) { e.message ?: "failed" }
        }
        @JavascriptInterface fun deleteArea(id: String) { if (Days.okArea(id)) { for (x in listOf("head", "json", "hgt")) File(Days.areas(c), "$id.$x").delete(); Backup.soon(c) } }

        @JavascriptInterface fun backup() = Backup.soon(c, 0)
        @JavascriptInterface fun restore() { ui.post { pick() } }

        @JavascriptInterface fun getWorld() = World.check(c, true)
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
            if (p.size == 2 && p[0] == "area") {
                val (id, ext) = p[1].split(".").let { if (it.size == 2) it[0] to it[1] else "" to "" }
                if (!Days.okArea(id) || ext !in listOf("json", "hgt")) return fail(404)
                return ok(if (ext == "json") "application/json" else "application/octet-stream", FileInputStream(File(Days.areas(c), "$id.$ext")))
            }
            if (p.isNotEmpty() && p[0] == "net") return net(u, p)
            val f = p.singleOrNull()?.takeIf { it in FILES } ?: return fail(404)
            return ok(when (f.substringAfterLast(".")) { "html" -> "text/html"; "js" -> "text/javascript"; else -> "text/css" }, c.assets.open(f))
        }
        private fun net(u: Uri, p: List<String>): WebResourceResponse {
            // lifts and pistes: from the phone's own copy of the world; "fresh" asks for the newest ones first
            if (p.size == 3 && p[1] == "piece" && World.here(c)) {
                val own = { World.get(c, p[2])?.let { ok("application/json", ByteArrayInputStream(it)) } ?: fail(404) }
                return if (u.getQueryParameter("fresh") != "1") own() else runCatching { web(u, p) }.getOrNull()?.takeIf { it.statusCode == 200 } ?: own()
            }
            return web(u, p)
        }
        private fun web(u: Uri, p: List<String>): WebResourceResponse {
            fun q(k: String) = URLEncoder.encode(u.getQueryParameter(k) ?: "", "UTF-8")
            val (url, type, wait) = when {
                p.size == 3 && p[1] == "piece" && (p[2] == "index" || p[2] == "areas" || PIECE.matches(p[2])) -> Triple(PIECES + p[2] + (if (p[2] == "index") ".json" else ".json.gz"), "application/json", 20_000)
                p.size == 2 && p[1] == "osm" -> Triple("https://overpass-api.de/api/interpreter?data=" + q("data"), "application/json", 90_000)
                p.size == 2 && p[1] == "search" -> Triple("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=en&q=" + q("q"), "application/json", 20_000)
                p.size == 5 && p[1] == "terrain" && TILE.matches(p.drop(2).joinToString("/")) -> Triple("https://s3.amazonaws.com/elevation-tiles-prod/terrarium/" + p.drop(2).joinToString("/"), "image/png", 25_000)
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
        private val FILES = setOf("index.html", "ski.css", "three.min.js", "area.js", "analyze.js", "map3d.js", "app.js")
        /** lifts and pistes of the world in pieces, made every week by tools/ski-data.js */
        const val PIECES = "https://raw.githubusercontent.com/AlbatrossAssistent/AlbatrossAssistent.github.io/ski-data/"
        private val PIECE = Regex("""-?\d{1,3}_-?\d{1,3}""")
        private val TILE = Regex("""\d{1,2}/\d{1,6}/\d{1,6}\.png""")
    }
}
