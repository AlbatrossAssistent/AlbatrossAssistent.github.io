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

// Gluco Albatross's screen: a page inside the app (assets/gluco.html, the Albatross glass look) with the current value, the
// alarm, the always-on display and its options, the lock-screen value, units, permissions and the connection to Albatross.
// It loads nothing from the internet; the page talks to the app through window.Gluco.
class MainActivity : Activity() {
    private lateinit var web: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        web = WebView(this).apply { setBackgroundColor(Color.rgb(11, 11, 15)) }
        val frame = FrameLayout(this).apply { setBackgroundColor(Color.rgb(11, 11, 15)) }
        frame.addView(web, FrameLayout.LayoutParams(-1, -1))
        setContentView(frame)
        if (Build.VERSION.SDK_INT >= 30) frame.setOnApplyWindowInsetsListener { v, ins ->
            val b = ins.getInsets(android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.displayCutout())
            v.setPadding(b.left, b.top, b.right, b.bottom); android.view.WindowInsets.CONSUMED
        }
        web.settings.javaScriptEnabled = true
        web.settings.allowFileAccess = false
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = true      // stays on its own page
        }
        web.addJavascriptInterface(Bridge(), "Gluco")
        web.loadUrl("file:///android_asset/gluco.html")
    }
    override fun onResume() { super.onResume(); Glucose.resume(this); if (::web.isInitialized) web.evaluateJavascript("window.paint&&paint()", null) }

    inner class Bridge {
        private val c get() = this@MainActivity
        @JavascriptInterface fun state(): String = Gluco.state(c)
            .put("albatross", try { c.packageManager.getPackageInfo("io.github.albatrossassistent.app", 0); true } catch (_: Exception) { false }).toString()
        @JavascriptInterface fun set(json: String) { try { Glucose.set(c, JSONObject(json)); Glucose.resume(c) } catch (_: Exception) {} }
        @JavascriptInterface fun ask(what: String) { runOnUiThread { startActivity(Intent(c, AskActivity::class.java).putExtra("what", what)) } }
        @JavascriptInterface fun test(low: Boolean) { Glucose.test(c, low) }
        @JavascriptInterface fun stop() { Glucose.stop(c) }
        @JavascriptInterface fun preview() { GlucoseHost.changed(c, preview = true) }
        @JavascriptInterface fun albatross() { runOnUiThread { packageManager.getLaunchIntentForPackage("io.github.albatrossassistent.app")?.let { startActivity(it) } } }
    }
}
