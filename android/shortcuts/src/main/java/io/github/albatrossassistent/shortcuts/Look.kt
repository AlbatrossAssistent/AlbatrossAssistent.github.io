package io.github.albatrossassistent.shortcuts

import android.app.Activity
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.media.AudioAttributes
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * A look at a pop-up or a screen before anybody uses it: drawn by the same page (view.html) behind the open window, with made-up values.
 * Nothing in it can run, and nothing of the phone (glucose, position, names) is in the picture, so an AI may see it.
 */
object Look {
    private class Bridge(private val def: JSONObject, private val light: Boolean) {
        private val made = def.optJSONObject("sample") ?: JSONObject()
        @JavascriptInterface fun def(): String = def.toString()
        @JavascriptInterface fun light(): Boolean = light
        @JavascriptInterface fun words(): String = JSONObject().also { j -> for (s in listOf("Cancel", "Yes", "No", "Close", "Page", "Map", "Closer", "Further away")) j.put(s, Lang.t(s)) }.toString()
        @JavascriptInterface fun fill(a: String): String { val l = JSONArray(a); return JSONArray((0 until l.length()).map { made(l.getString(it), made) }).toString() }
        @JavascriptInterface fun map(what: String): String = "{}"
        @JavascriptInterface fun set(name: String, v: String) {}
        @JavascriptInterface fun run(flow: String, item: String) {}
        @JavascriptInterface fun buzz(kind: String, secs: Double) {}
        @JavascriptInterface fun held(up: String) {}
        @JavascriptInterface fun done(j: String) {}
        @JavascriptInterface fun size(dp: Int) {}
    }
    /** only the made-up values, never those of the phone */
    fun made(s: String, v: JSONObject): String = try { Text.fill(s) { n -> if (v.has(n)) v.optString(n) else "" } } catch (_: Problem) { "⚠" }

    fun at(a: Activity, over: WebView, def: JSONObject, done: (JSONObject) -> Unit) {
        val box = over.parent as? ViewGroup ?: return done(JSONObject().put("error", "")); val ui = Handler(Looper.getMainLooper()); val d = a.resources.displayMetrics.density; val light = Pages.light(a); var open = true
        val full = def.optString("as") == "full"; val back = if (full) (if (light) Color.WHITE else Color.BLACK) else if (light) 0xFFB9BEC6.toInt() else 0xFF30343B.toInt(); val web = Pages.web(a, back); fun px(dp: Int) = (dp * d).toInt()
        fun end(j: JSONObject) { if (!open) return; open = false; box.removeView(web); web.destroy(); done(j) }
        web.addJavascriptInterface(Bridge(def.put("look", true), light), "V"); web.isFocusable = false; web.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        val lp = FrameLayout.LayoutParams(px(360), px(if (full) 740 else 420)); (over.layoutParams as? ViewGroup.MarginLayoutParams)?.let { lp.topMargin = it.topMargin; lp.leftMargin = it.leftMargin }
        fun shoot(found: Any?) { try { val w = 480; val k = w.toFloat() / web.width; val b = Bitmap.createBitmap(w, (web.height * k).toInt().coerceIn(1, 2200), Bitmap.Config.ARGB_8888); val c = Canvas(b); c.drawColor(back); c.scale(k, k); web.draw(c)
                val o = ByteArrayOutputStream(); b.compress(Bitmap.CompressFormat.JPEG, 82, o); val small = Bitmap.createScaledBitmap(b, 24, 24, true); val px = IntArray(576).also { small.getPixels(it, 0, 24, 0, 0, 24, 24) }
                val j = JSONObject().put("found", found ?: JSONArray()); if (px.distinct().size > 2) j.put("pic", "data:image/jpeg;base64," + Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP)); end(j)
            } catch (e: Exception) { end(JSONObject().put("found", found ?: JSONArray())) } }
        web.webViewClient = object : WebViewClient() { private val p = Pages.client(a.applicationContext)
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? = p.shouldInterceptRequest(v, r)
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = true
            override fun onPageFinished(v: WebView, url: String) { ui.postDelayed({ if (open) v.evaluateJavascript("JSON.stringify(window.LOOK ? LOOK() : {})") { s -> val r = runCatching { JSONObject(JSONArray("[$s]").getString(0)) }.getOrDefault(JSONObject()); if (open) { lp.height = px(r.optInt("h", 420).coerceIn(if (full) 740 else 60, 1500)); web.layoutParams = lp; ui.postDelayed({ if (open) shoot(r.opt("found")) }, 450) } } }, 600) } }
        box.addView(web, 0, lp); web.loadUrl("https://${Pages.HOST}/view.html"); ui.postDelayed({ end(JSONObject().put("error", "")) }, 9000)
    }
}

/** Vibration for as long as a finger is down. It counts as touch vibration, so a ringing alarm (Gluco's too) always goes first. */
object Buzz {
    private val ui by lazy { Handler(Looper.getMainLooper()) }; private val off = Runnable { off(Engine.app) }
    class Wave(val times: LongArray, val strong: IntArray, val again: Int)
    /** again: from where it repeats, -1 never. strength: whether the phone can vibrate softer and harder */
    fun wave(kind: String, secs: Double, strength: Boolean): Wave? { val ms = (secs * 1000).toLong().coerceIn(200, 60_000); return when (kind) {
        "tick" -> Wave(longArrayOf(18), intArrayOf(160), -1)
        "done" -> Wave(longArrayOf(35, 60, 70), intArrayOf(255, 0, 255), -1)
        "steady" -> Wave(longArrayOf(1000, 1000), intArrayOf(120, 120), 0)
        "pulse" -> Wave(longArrayOf(60, 140), intArrayOf(220, 0), 0)
        "rising" -> { val n = 12; if (strength) Wave(LongArray(n + 1) { if (it == n) 1000 else ms / n }, IntArray(n + 1) { if (it == n) 255 else 20 + it * 235 / n }, n)
            else Wave(LongArray(2 * n) { val on = ms / n * (it / 2 + 1) / n; (if (it % 2 == 0) on else ms / n - on).coerceAtLeast(1) }, IntArray(2 * n) { if (it % 2 == 0) 255 else 0 }, -1) }
        else -> null } }
    fun go(c: Context, kind: String, secs: Double) {
        val v = c.getSystemService(Vibrator::class.java) ?: return; if (kind.isEmpty() || !v.hasVibrator()) return off(c); val w = wave(kind, secs, v.hasAmplitudeControl()) ?: return; val e = VibrationEffect.createWaveform(w.times, w.strong, w.again)
        ui.removeCallbacks(off)
        if (Build.VERSION.SDK_INT >= 33) v.vibrate(e, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH)) else @Suppress("DEPRECATION") v.vibrate(e, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).build())
        if (w.again >= 0) ui.postDelayed(off, 60_000)
        going = kind != "tick" && kind != "done"
    }
    @Volatile private var going = false
    /** ends only what began here: a vibration of the step "Vibrate" goes on */
    fun off(c: Context) { if (!going) return; going = false; ui.removeCallbacks(off); c.getSystemService(Vibrator::class.java)?.cancel() }
}
