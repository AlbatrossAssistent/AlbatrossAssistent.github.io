package io.github.albatrossassistent.gluco

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import io.github.albatrossassistent.app.Glucose
import io.github.albatrossassistent.app.GlucoseHost
import org.json.JSONObject

// Albatross Gluco's screen: a page inside the app (assets/gluco.html, the Albatross glass look) with the current value, the
// alarm, the always-on display and its options, the lock-screen value, units, permissions and the connection to Albatross.
// It loads nothing from the internet except the map pictures for a place alarm (OpenStreetMap, fetched by the app itself:
// see MapTiles); the page talks to the app through window.Gluco.
class MainActivity : Activity() {
    override fun onKeyDown(code: Int, event: android.view.KeyEvent): Boolean {
        if ((code == android.view.KeyEvent.KEYCODE_VOLUME_UP || code == android.view.KeyEvent.KEYCODE_VOLUME_DOWN) &&
            event.repeatCount == 0 && Glucose.volumeShortcut(this, code == android.view.KeyEvent.KEYCODE_VOLUME_DOWN)) {
            return true
        }
        return super.onKeyDown(code, event)
    }

    private lateinit var web: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        io.github.albatrossassistent.app.UpdateNotice.start(this)    // "update ready" notifications
        // black or white only, as the phone is set (dark or light)
        val light = (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) != android.content.res.Configuration.UI_MODE_NIGHT_YES
        val bg = if (light) Color.rgb(242, 242, 247) else Color.BLACK     // as calm.css's --bg
        val bar = if (light) Color.rgb(249, 249, 251) else Color.rgb(22, 22, 24)     // the tabs at the bottom go on under Android's own bar
        window.statusBarColor = bg; window.navigationBarColor = bar
        if (light) window.decorView.systemUiVisibility = android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or (if (Build.VERSION.SDK_INT >= 26) android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR else 0)
        web = WebView(this).apply { setBackgroundColor(bg) }
        val frame = FrameLayout(this).apply { setBackgroundColor(bg) }
        frame.addView(web, FrameLayout.LayoutParams(-1, -1))
        val low = android.view.View(this).apply { setBackgroundColor(bar) }
        setContentView(FrameLayout(this).apply { addView(frame, FrameLayout.LayoutParams(-1, -1)); addView(low, FrameLayout.LayoutParams(-1, 0, android.view.Gravity.BOTTOM)) })
        if (Build.VERSION.SDK_INT >= 30) frame.setOnApplyWindowInsetsListener { v, ins ->
            val b = ins.getInsets(android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.displayCutout())
            v.setPadding(b.left, b.top, b.right, b.bottom); low.layoutParams = low.layoutParams.apply { height = b.bottom }; android.view.WindowInsets.CONSUMED
        }
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true          // the page remembers which sections are folded
        web.settings.allowFileAccess = false
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = true      // stays on its own page
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest) = MapTiles.intercept(this@MainActivity, r)
        }
        // the camera, for the page's scanner (rings and QR codes): Android asks first, then the page gets it
        web.webChromeClient = object : android.webkit.WebChromeClient() {
            override fun onPermissionRequest(r: android.webkit.PermissionRequest) {
                if (r.origin.scheme != "file" || !r.resources.contains(android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE)) return r.deny()
                if (cameraAllowed()) r.grant(arrayOf(android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                else { cameraAsk?.deny(); cameraAsk = r; requestPermissions(arrayOf(android.Manifest.permission.CAMERA), 7) }
            }
            override fun onPermissionRequestCanceled(r: android.webkit.PermissionRequest) { if (cameraAsk === r) cameraAsk = null }
        }
        web.settings.mediaPlaybackRequiresUserGesture = false
        web.addJavascriptInterface(Bridge(), "Gluco")
        web.loadUrl("file:///android_asset/gluco.html?theme=" + if (light) "light" else "dark")
        updateNow(intent)
    }
    private var cameraAsk: android.webkit.PermissionRequest? = null
    private fun cameraAllowed() = checkSelfPermission(android.Manifest.permission.CAMERA) == android.content.pm.PackageManager.PERMISSION_GRANTED
    override fun onRequestPermissionsResult(code: Int, perms: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, perms, results)
        if (code != 7) return
        val r = cameraAsk ?: return; cameraAsk = null
        if (cameraAllowed()) r.grant(arrayOf(android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else r.deny()
    }
    override fun onStop() { super.onStop(); if (::web.isInitialized) web.evaluateJavascript("window.stopScan&&stopScan()", null) }
    // back: first closes the sheet, the page or the tab (gluco.html goBack), then leaves Gluco
    @Suppress("DEPRECATION", "OVERRIDE_DEPRECATION") override fun onBackPressed() { web.evaluateJavascript("window.goBack?goBack():false") { if (it != "true" && !isDestroyed) super.onBackPressed() } }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); updateNow(i) }
    // "Update now" / a tap on the "update ready" notification: the download starts at once, then Android asks to confirm
    private fun updateNow(i: Intent?) {
        if (i?.getBooleanExtra(io.github.albatrossassistent.app.UpdateNotice.EXTRA, false) != true) return
        i.removeExtra(io.github.albatrossassistent.app.UpdateNotice.EXTRA); io.github.albatrossassistent.app.UpdateNotice.clear(this); GlucoUpdate.install(this)
    }
    // for the spare phone's trips to CamAPS (CamapsScreen): Gluco is on screen, and when it was last touched
    companion object { @Volatile var shown = false; @Volatile var touchedAt = 0L; @Volatile var finger = false }
    override fun dispatchTouchEvent(ev: android.view.MotionEvent): Boolean {
        touchedAt = System.currentTimeMillis()
        finger = ev.actionMasked != android.view.MotionEvent.ACTION_UP && ev.actionMasked != android.view.MotionEvent.ACTION_CANCEL
        return super.dispatchTouchEvent(ev)
    }
    override fun onPause() { shown = false; finger = false; super.onPause() }
    override fun onResume() { super.onResume(); shown = true; touchedAt = System.currentTimeMillis(); io.github.albatrossassistent.app.UpdateNotice.visible(this); Glucose.resume(this); Caretaker.start(this); GlucoUpdate.check(this) { refresh() }; if (::web.isInitialized) web.evaluateJavascript("window.paintSoft?paintSoft():window.paint&&paint()", null) }

    // the update check has finished: the page shows the "update available" screen right away
    private fun refresh() { runOnUiThread { if (!isDestroyed && ::web.isInitialized) web.evaluateJavascript("window.paintSoft&&paintSoft()", null) } }
    /** [kind]: ok, bad or busy: the colour, picture and sound of the message on the page. In the background: a toast. */
    private fun say(t: String, kind: String = "ok") { runOnUiThread {
        if (shown && !isDestroyed) web.evaluateJavascript("(window.note?note(" + JSONObject.quote(t) + "," + JSONObject.quote(kind) + "):0,window.paintSoft?paintSoft():window.paint&&paint())", null)
        else { android.widget.Toast.makeText(this, t, android.widget.Toast.LENGTH_SHORT).show(); if (!isDestroyed) web.evaluateJavascript("window.paintSoft?paintSoft():window.paint&&paint()", null) }
    } }

    // the answers that mean it did not work
    private val badNews = Regex("[Cc]ouldn't|can't|didn't|[Nn]othing|says:|needs Gluco|is locked|itself")

    inner class Bridge {
        private val c get() = this@MainActivity
        @JavascriptInterface fun state(): String = Gluco.state(c).put("update", GlucoUpdate.json(c)).put("move", Move.state(c))
            .put("albatross", try { c.packageManager.getPackageInfo("io.github.albatrossassistent.app", 0); true } catch (_: Exception) { false }).toString()
        /** a finger is on the screen: the page then only changes values, nothing else */
        @JavascriptInterface fun touching(): Boolean = finger
        /** changes when a value, an alarm or the connection does: the page asks every second and then draws at once */
        @JavascriptInterface fun tick(): String = Glucose.stamp(c) + "/" + CamapsPeer.stamp(c)
        // the move to the new Gluco (Move): install it, open it, switch the old one off, remove the old one
        @JavascriptInterface fun moveInstall() { runOnUiThread { GlucoUpdate.install(this@MainActivity, move = true) } }
        @JavascriptInterface fun moveOpen() { runOnUiThread { Move.openOther(c, if (Move.isNew(c)) Move.OLD else Move.NEW) } }
        @JavascriptInterface fun moveOldOff() { Thread { val ok = Move.retireOld(c, now = true); say(if (ok) "The old Gluco is switched off" else "The old Gluco didn't answer", if (ok) "ok" else "bad") }.start() }
        @JavascriptInterface fun moveRemove() { runOnUiThread { Move.removeOld(c) } }
        // App info: where "Allow restricted settings" is (⋮ menu), for notification access and accessibility
        @JavascriptInterface fun appInfo() { runOnUiThread { startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + packageName))) } }
        @JavascriptInterface fun set(json: String) { try { Glucose.set(c, JSONObject(json)); Glucose.resume(c) } catch (_: Exception) {} }
        @JavascriptInterface fun ask(what: String) { runOnUiThread { startActivity(Intent(c, AskActivity::class.java).putExtra("what", what)) } }
        @JavascriptInterface fun test(low: Boolean) { Glucose.test(c, low) }
        @JavascriptInterface fun stop() { Glucose.stop(c) }
        @JavascriptInterface fun preview() { GlucoseHost.changed(c, preview = true) }
        @JavascriptInterface fun captureChart() { runOnUiThread { CamapsScreen.arm(); web.evaluateJavascript("paint()", null) } }
        @JavascriptInterface fun chartImage() = CamapsScreen.preview()
        @JavascriptInterface fun camapsCompanion(on: Boolean) { CamapsScreen.companion(c, on) }
        // phone to phone (CamapsPeer): the spare phone shows a QR code and 16 digits; the patient's phone scans the QR code or types the digits
        // The page's own scanner reads both and calls peerScanned / pcScanned; without the camera permission it falls back to
        // Google's scanner (peerScan / scanPc), which reads only the normal QR code.
        @JavascriptInterface fun peerScanned(raw: String) { say("Connecting…", "busy"); Thread {
            val r = CamapsPeer.scanned(c, raw)
            runOnUiThread { say(if (r == null) "Connected to the spare phone" else if (r == "digits") "Scanned. Now type the 16 digits" else r, if (r == null || r == "digits") "ok" else "bad"); web.evaluateJavascript("paint()", null) }
        }.start() }
        @JavascriptInterface fun pcScanned(text: String) {
            val raw = text.trim(); val hook = raw.removePrefix("albatross-gluco:")
            if (raw.startsWith("albatross-gluco:") && Regex("^https://[^/]+/hook/[A-Za-z0-9-]+/[A-Za-z0-9_-]{20,}$").matches(hook)) {
                Glucose.set(c, JSONObject().put("hook", hook)); GlucoseHost.pushNow(c); say("Connected to your PC")
            } else say("That isn't the Gluco code from the PC", "bad")
        }
        @JavascriptInterface fun peerScan() { runOnUiThread {
            try {
                com.google.mlkit.vision.codescanner.GmsBarcodeScanning.getClient(c).startScan()
                    .addOnSuccessListener { b -> peerScanned(b.rawValue ?: "") }
                    .addOnFailureListener { say("Couldn't scan: " + (it.message ?: ""), "bad") }
            } catch (e: Exception) { say("Couldn't scan: " + (e.message ?: ""), "bad") }
        } }
        @JavascriptInterface fun peerCode(digits: String) { say("Looking for the spare phone…", "busy"); Thread {
            val err = CamapsPeer.finish(c, digits)
            runOnUiThread { say(err ?: "Connected to the spare phone", if (err == null) "ok" else "bad"); web.evaluateJavascript("paint()", null) }
        }.start() }
        // wake the spare phone: its screen turns on and CamAPS opens (if it isn't locked with a PIN)
        // Quick setup: go through CamAPS now (Information panel, side menu, graph) and come back
        @JavascriptInterface fun quickSetup(): String = CamapsScreen.setup()
        @JavascriptInterface fun peerWake() { Thread {
            val msg = try { when (CamapsPeer.sendNow(c, "wake")) { "resting" -> "The spare phone protects its battery and rests until 80 %"; "opened" -> "The spare phone opened CamAPS"; "locked" -> "The spare phone is locked: unlock it once, then it starts by itself"; else -> "The spare phone got it" } }
                catch (e: Exception) { CamapsPeer.failed(c, e); "Couldn't reach the spare phone: " + (e.message ?: "") }
            say(msg, if (badNews.containsMatchIn(msg)) "bad" else "ok")
        }.start() }
        // the spare phone's notifications and CamAPS message box (SpareNotes): the list, and closing one there
        @JavascriptInterface fun spareNotes(): String = SpareNotes.state(c).toString()
        @JavascriptInterface fun sparePicture(id: String): String = SpareNotes.picture(c, id)?.let { "data:image/jpeg;base64," + android.util.Base64.encodeToString(it, android.util.Base64.NO_WRAP) } ?: ""
        @JavascriptInterface fun spareCloseAll() { Thread { SpareNotes.closeAll(c).let { say(it, if (badNews.containsMatchIn(it)) "bad" else "ok") } }.start() }
        @JavascriptInterface fun spareClose(id: String) { Thread { SpareNotes.close(c, id).let { say(it, if (badNews.containsMatchIn(it)) "bad" else "ok") } }.start() }
        @JavascriptInterface fun spareNotesNow() { Thread { try { SpareNotes.fetch(c) } catch (e: Exception) { CamapsPeer.failed(c, e) }; runOnUiThread { web.evaluateJavascript("window.paintSoft&&paintSoft()", null) } }.start() }
        // the spare phone's wireless debugging, switched from this phone
        @JavascriptInterface fun peerAdb(on: Boolean) { Thread {
            val msg = try { val r = CamapsPeer.sendNow(c, if (on) "adbon" else "adboff")
                    if (r == "done") "Wireless debugging is ${if (on) "on" else "off"} on the spare phone" else if (r.startsWith("error ")) "The spare phone says: " + r.removePrefix("error ") else "The spare phone needs Gluco 1.2.52 or newer for this" }
                catch (e: Exception) { CamapsPeer.failed(c, e); "Couldn't reach the spare phone: " + (e.message ?: "") }
            say(msg, if (badNews.containsMatchIn(msg)) "bad" else "ok")
        }.start() }
        // Gluco on the spare phone, updated from this phone
        @JavascriptInterface fun peerUpdate() = FarUpdate.start(c, { runOnUiThread { web.evaluateJavascript("window.paintSoft&&paintSoft()", null) } }) { say(it, if (badNews.containsMatchIn(it)) "bad" else "ok") }
        // the full-screen graph: readings between two times (up to 14 days back)
        @JavascriptInterface fun history(from: Double, to: Double): String =
            org.json.JSONArray(GlucoHistory.read(c, from.toLong(), to.toLong()).map { org.json.JSONArray().put(it.first).put(it.second) }).toString()
        // "Use where I am now" for an alarm that depends on the place
        @JavascriptInterface fun here(): String = Places.json(c).toString()
        // shows an alarm screen as designed (not saved yet), without sound
        @JavascriptInterface fun previewLook(key: String, look: String) { runOnUiThread {
            startActivity(Intent(c, io.github.albatrossassistent.app.AlarmActivity::class.java).putExtra("preview", true).putExtra("key", key).putExtra("look", look)
                .putExtra("low", key == "low" || key == "urgent").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } }
        @JavascriptInterface fun previewPopup(key: String, look: String) { io.github.albatrossassistent.app.Glucose.testPopup(c, key, look) }
        @JavascriptInterface fun forecastSet(isf: Double, cr: Double) { Forecast.set(c, isf, cr) }
        @JavascriptInterface fun peerOutside(host: String) { val err = CamapsPeer.setOutside(c, host); say(err ?: if (host.isBlank()) "Removed" else "Saved: it is tried when the home address doesn't answer", if (err == null) "ok" else "bad") }
        @JavascriptInterface fun peerForget() { CamapsPeer.forget(c); runOnUiThread { web.evaluateJavascript("paint()", null) } }
        @JavascriptInterface fun peerRenew() { CamapsPeer.renew(c); runOnUiThread { web.evaluateJavascript("paint()", null) } }
        @JavascriptInterface fun adbWifi(on: Boolean) { val err = AdbWifi.set(c, on); runOnUiThread { if (err != null) say(err, "bad"); web.evaluateJavascript("paint()", null) } }
        @JavascriptInterface fun guardOn(on: Boolean) { Thread { Guard.want(c, on) }.start() }
        @JavascriptInterface fun peerGuardOff() { Thread { val msg = try { CamapsPeer.sendNow(c, "guardoff"); "The spare phone works normally again" } catch (e: Exception) { CamapsPeer.failed(c, e); "Couldn't reach the spare phone: " + (e.message ?: "") }
            runCatching { CamapsPeer.fetchChart(c) }; say(msg, if (badNews.containsMatchIn(msg)) "bad" else "ok") }.start() }
        @JavascriptInterface fun careOn(on: Boolean) { Caretaker.set(c, on) }
        @JavascriptInterface fun camapsSignal(on: Boolean) { CamapsScreen.signal(c, on) }
        // carbs from a photo (Carbs): on or off, and the Claude key for when the PC can't answer (empty removes it)
        @JavascriptInterface fun carbsOn(on: Boolean) { Carbs.setOn(c, on) }
        @JavascriptInterface fun carbsGemini(key: String) { val err = Carbs.setGemini(c, key); say(err ?: if (key.isBlank()) "Gemini key removed" else "Gemini key saved on this phone", if (err == null) "ok" else "bad") }
        @JavascriptInterface fun carbsKey(key: String) { val err = Carbs.setKey(c, key); say(err ?: if (key.isBlank()) "Key removed" else "Key saved on this phone", if (err == null) "ok" else "bad") }
        @JavascriptInterface fun camapsBlackout(on: Boolean) { CamapsScreen.blackout(c, on) }
        @JavascriptInterface fun camapsTrips(on: Boolean) { CamapsScreen.trips(c, on) }
        @JavascriptInterface fun camapsKeep(on: Boolean) { CamapsScreen.keepCamaps(c, on) }
        @JavascriptInterface fun clearChart() { runOnUiThread { CamapsScreen.clearChart(); web.evaluateJavascript("paint()", null) } }
        @JavascriptInterface fun shareScreen(on: Boolean) {
            setObservationSharing("screenShareHook", on)
        }
        @JavascriptInterface fun shareNotifications(on: Boolean) {
            setObservationSharing("notificationShareHook", on)
        }
        private fun setObservationSharing(key: String, on: Boolean) {
            val p = Glucose.prefs(c)
            p.edit().putString(key, if (on) p.getString("hook", "") else "").apply()
            GlucoseHost.pushNow(c)
        }
        // the PC: scan the code Albatross shows on the PC (Shortcuts → Albatross Gluco); it holds that PC's link
        @JavascriptInterface fun scanPc() { runOnUiThread {
            try {
                com.google.mlkit.vision.codescanner.GmsBarcodeScanning.getClient(c).startScan()
                    .addOnSuccessListener { b -> pcScanned(b.rawValue ?: "") }
                    .addOnFailureListener { say("Couldn't scan: " + (it.message ?: ""), "bad") }
            } catch (e: Exception) { say("Couldn't scan: " + (e.message ?: ""), "bad") }
        } }
        @JavascriptInterface fun disconnectPc() { Glucose.prefs(c).edit().remove("screenShareHook").remove("notificationShareHook").apply(); Glucose.set(c, JSONObject().put("hook", "")); }
        @JavascriptInterface fun update() { runOnUiThread { GlucoUpdate.install(c) } }
        /** the phone is on silent or vibrate: the page's own small sounds stay off */
        @JavascriptInterface fun quiet(): Boolean = getSystemService(android.media.AudioManager::class.java).ringerMode != android.media.AudioManager.RINGER_MODE_NORMAL
        @JavascriptInterface fun checkUpdate() { GlucoUpdate.check(c, force = true) { refresh() } }
        @JavascriptInterface fun albatross() { runOnUiThread { packageManager.getLaunchIntentForPackage("io.github.albatrossassistent.app")?.let { startActivity(it) } } }
    }
}
