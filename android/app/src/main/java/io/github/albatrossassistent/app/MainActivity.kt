package io.github.albatrossassistent.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.window.OnBackInvokedDispatcher
import org.json.JSONObject

// The Albatross website in a window of its own. The page talks to the phone through window.AlbatrossAndroid (Bridge below): it
// hands over the places, rules and lists (Engine keeps them and works with them in the background), and asks for permissions.
class MainActivity : Activity() {
    companion object {
        const val SITE = "https://albatrossassistent.github.io/public/"
        private const val HOST = "albatrossassistent.github.io"
    }
    private lateinit var web: WebView
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private var geoAsk: Pair<String, GeolocationPermissions.Callback>? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        web = WebView(this)
        setContentView(web)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            setGeolocationEnabled(true)
            userAgentString = "$userAgentString AlbatrossAndroid/${BuildConfigLite.version(this@MainActivity)}"
        }
        web.addJavascriptInterface(Bridge(), "AlbatrossAndroid")
        web.webViewClient = object : WebViewClient() {
            // the Albatross pages stay in here; anything else (a link in a chat) opens in the browser
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                val u = req.url
                if (u.host == HOST || u.host == "127.0.0.1" || u.host == "localhost") return false
                try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (_: Exception) {}
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                if (hasLocation()) callback.invoke(origin, true, false)
                else { geoAsk = origin to callback; requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 1) }
            }
            override fun onPermissionRequest(request: PermissionRequest) {
                if (Uri.parse(request.origin.toString()).host != HOST) return request.deny()
                val audio = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                if (audio && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 2); request.deny(); return
                }
                request.grant(request.resources.filter { it == PermissionRequest.RESOURCE_AUDIO_CAPTURE || it == PermissionRequest.RESOURCE_VIDEO_CAPTURE }.toTypedArray())
            }
            override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCb?.onReceiveValue(null); fileCb = cb
                return try { startActivityForResult(params.createIntent(), 9); true } catch (_: Exception) { fileCb = null; false }
            }
        }
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { if (web.canGoBack()) web.goBack() else finish() }
        web.loadUrl(intent?.getStringExtra("url") ?: SITE)
        Engine.start(this)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { if (web.canGoBack()) web.goBack() else @Suppress("DEPRECATION") super.onBackPressed() }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); intent.getStringExtra("url")?.let { web.loadUrl(it) } }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(req: Int, res: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(req, res, data)
        if (req == 9) { fileCb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data)); fileCb = null }
    }

    override fun onRequestPermissionsResult(req: Int, perms: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(req, perms, results)
        geoAsk?.let { (o, cb) -> cb.invoke(o, hasLocation(), false); geoAsk = null }
        Engine.start(this)
    }

    override fun onResume() { super.onResume(); Engine.start(this); Updater.check(this, false); askStop() }

    // the diabetes alarm rings: opening the app asks to stop it
    private var stopAsk: android.app.AlertDialog? = null
    private fun askStop() {
        if (!Glucose.alarming(this) || stopAsk?.isShowing == true) return
        val v = Glucose.prefs(this).getInt("last", 0)
        stopAsk = android.app.AlertDialog.Builder(this).setTitle("Glucose alarm").setMessage("Glucose is $v mg/dL. Stop the alarm? It stays quiet for ${Glucose.QUIET_MIN} minutes.")
            .setPositiveButton("Stop alarm") { _, _ -> Glucose.stop(this) }.setNegativeButton("Not yet", null).setCancelable(false).show()
    }

    private fun hasLocation() = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
        checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    // window.AlbatrossAndroid: only for the Albatross pages
    inner class Bridge {
        // calls come on a background thread; the page's address can only be read on the main one
        private fun ours(): Boolean {
            val done = java.util.concurrent.CountDownLatch(1); var ok = false
            runOnUiThread { ok = Uri.parse(web.url ?: "").host == HOST; done.countDown() }
            done.await(2, java.util.concurrent.TimeUnit.SECONDS)
            return ok
        }

        @JavascriptInterface fun version(): String = BuildConfigLite.version(this@MainActivity)

        @JavascriptInterface fun permissions(): String = Actions.permissions(this@MainActivity).toString()

        @JavascriptInterface fun state(): String = JSONObject().put("text", Engine.stateText(this@MainActivity)).toString()

        @JavascriptInterface fun setRules(json: String) {
            if (!ours() || json.length > 2_000_000) return
            Store.saveRules(this@MainActivity, json)
            runOnUiThread { Engine.start(this@MainActivity) }
        }

        // updates (Updater.kt): the state as JSON, look now, install the newer version, and automatic checks on/off
        @JavascriptInterface fun update(): String = Updater.json(this@MainActivity)
        @JavascriptInterface fun checkUpdate() { if (ours()) runOnUiThread { Updater.check(this@MainActivity, true) } }
        @JavascriptInterface fun installUpdate() { if (ours()) runOnUiThread { Updater.install(this@MainActivity) } }
        @JavascriptInterface fun autoUpdate(on: Boolean) { if (ours()) Updater.setAuto(this@MainActivity, on) }

        // the diabetes alarm (Glucose.kt): its state, switching it on and off, a test, and stopping it
        @JavascriptInterface fun glucose(): String = Glucose.state(this@MainActivity).toString()
        @JavascriptInterface fun glucoseSet(json: String) { if (ours()) try { Glucose.set(this@MainActivity, JSONObject(json)); Glucose.resume(this@MainActivity) } catch (_: Exception) {} }
        @JavascriptInterface fun glucoseTest() { if (ours()) Glucose.test(this@MainActivity) }
        @JavascriptInterface fun glucoseStop() { if (ours()) Glucose.stop(this@MainActivity) }

        @JavascriptInterface fun test() { Actions.notify(this@MainActivity, "Albatross", "Notifications from Albatross arrive like this.", 1) }

        @JavascriptInterface fun askPermission(what: String) {
            if (!ours()) return
            runOnUiThread {
                val pkg = Uri.parse("package:$packageName")
                try {
                    when (what) {
                        "location" -> requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 3)
                        // "all the time" can only be picked in the app's settings on Android 11 and newer; asking opens that page
                        "background" -> if (!hasLocation()) requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 3)
                            else requestPermissions(arrayOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION), 4)
                        "notifications" -> if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 5)
                            else startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
                        "dnd" -> startActivity(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS))
                        "settings" -> startActivity(Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, pkg))
                        "battery" -> startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkg))
                        "notifaccess" -> startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                        "fullscreen" -> startActivity(if (Build.VERSION.SDK_INT >= 34) Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkg) else Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
                        "exact" -> startActivity(if (Build.VERSION.SDK_INT >= 31) Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkg) else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg))
                        "appinfo" -> startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg))
                    }
                } catch (_: Exception) { startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg)) }
            }
        }
    }
}

object BuildConfigLite {
    fun version(a: android.content.Context): String = try { a.packageManager.getPackageInfo(a.packageName, 0).versionName ?: "" } catch (_: Exception) { "" }
}
