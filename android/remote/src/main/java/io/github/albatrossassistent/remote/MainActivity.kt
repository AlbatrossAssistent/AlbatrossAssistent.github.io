package io.github.albatrossassistent.remote

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import io.github.albatrossassistent.app.AppInstall
import io.github.albatrossassistent.app.UpdateNotice
import org.json.JSONObject

// Albatross Remote: the website opened straight on Remote control (public/remote.js), full screen, the screen kept on. The connection
// to your PC (the remote code) comes from the Albatross app (its LinkProvider, only for apps signed with the same key), so there is
// nothing to set up when Albatross is connected; on its own it connects with the PC's QR code or remote code (its own connect page).
class MainActivity : Activity() {
    companion object {
        const val SITE = "https://albatrossassistent.github.io/public/?go=remote"
        private const val HOST = "albatrossassistent.github.io"
        const val ALBATROSS = "io.github.albatrossassistent.app"
    }
    private lateinit var web: WebView
    private var fullView: View? = null
    private var fullCb: WebChromeClient.CustomViewCallback? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        UpdateNotice.start(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        web = WebView(this)
        val frame = FrameLayout(this).apply { setBackgroundColor(android.graphics.Color.BLACK) }
        frame.addView(web, FrameLayout.LayoutParams(-1, -1))
        setContentView(frame)
        if (Build.VERSION.SDK_INT >= 30) frame.setOnApplyWindowInsetsListener { v, ins ->
            val b = ins.getInsets(android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.displayCutout() or android.view.WindowInsets.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom); android.view.WindowInsets.CONSUMED
        }
        val ver = AppInstall.versionName(this, packageName)
        web.settings.apply {
            javaScriptEnabled = true; domStorageEnabled = true; databaseEnabled = true; mediaPlaybackRequiresUserGesture = false
            userAgentString = "$userAgentString AlbatrossRemote/$ver"
        }
        web.addJavascriptInterface(Bridge(), "AlbatrossRemote")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                if (req.url.host == HOST) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, req.url)) } catch (_: Exception) {}
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            // the page's full-screen button
            override fun onShowCustomView(view: View, cb: CustomViewCallback) {
                if (fullView != null) { cb.onCustomViewHidden(); return }
                fullView = view; fullCb = cb
                (window.decorView as FrameLayout).addView(view, FrameLayout.LayoutParams(-1, -1)); bars(false)
            }
            override fun onHideCustomView() { leaveFull() }
        }
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT) { back() }
        web.loadUrl(SITE)
        updateNow(intent)
    }
    override fun onResume() { super.onResume(); io.github.albatrossassistent.app.UpdateNotice.visible(this); AppInstall.check(this, "remote", packageName) }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); updateNow(i) }
    private fun updateNow(i: Intent?) {
        if (i?.getBooleanExtra(UpdateNotice.EXTRA, false) != true) return
        i.removeExtra(UpdateNotice.EXTRA); UpdateNotice.clear(this); AppInstall.install(this, "remote", packageName)
    }
    private fun back() { if (fullView != null) leaveFull() else if (web.canGoBack()) web.goBack() else finish() }
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { back() }
    private fun leaveFull() {
        val v = fullView ?: return; fullView = null
        (window.decorView as FrameLayout).removeView(v); bars(true); fullCb?.onCustomViewHidden(); fullCb = null
    }
    private fun bars(show: Boolean) {
        if (Build.VERSION.SDK_INT >= 30) window.insetsController?.let { c ->
            if (show) c.show(android.view.WindowInsets.Type.systemBars())
            else { c.systemBarsBehavior = android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE; c.hide(android.view.WindowInsets.Type.systemBars()) }
        } else @Suppress("DEPRECATION") { window.decorView.systemUiVisibility = if (show) 0 else (View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY) }
    }

    inner class Bridge {
        // the connection Albatross uses ({mode, code, relay}), or null when Albatross isn't installed or not connected to a PC
        @JavascriptInterface fun conn(): String? = try {
            contentResolver.call(Uri.parse("content://io.github.albatrossassistent.app.link"), "conn", null, null)?.getString("json")
        } catch (_: Exception) { null }
        @JavascriptInterface fun hasAlbatross(): Boolean = AppInstall.installed(this@MainActivity, ALBATROSS) > 0
        @JavascriptInterface fun openAlbatross() { runOnUiThread { packageManager.getLaunchIntentForPackage(ALBATROSS)?.let { startActivity(it) } } }
        @JavascriptInterface fun update(): String = AppInstall.json(this@MainActivity, "remote", packageName).put("current", AppInstall.versionName(this@MainActivity, packageName)).toString()
        @JavascriptInterface fun checkUpdate() { AppInstall.check(this@MainActivity, "remote", packageName, force = true) }
        @JavascriptInterface fun installUpdate() { runOnUiThread { AppInstall.install(this@MainActivity, "remote", packageName) } }
        @JavascriptInterface fun version(): String = AppInstall.versionName(this@MainActivity, packageName)
        // the PC's QR code (Settings → Connection → QR code on the PC): the page gets what it says and connects with the code in it
        @JavascriptInterface fun scan() { runOnUiThread {
            try {
                com.google.mlkit.vision.codescanner.GmsBarcodeScanning.getClient(this@MainActivity).startScan()
                    .addOnSuccessListener { b -> web.evaluateJavascript("window.remoteScanned && remoteScanned(" + JSONObject.quote(b.rawValue ?: "") + ")", null) }
            } catch (_: Exception) { web.evaluateJavascript("window.remoteScanned && remoteScanned(\"\")", null) }
        } }
    }
}
