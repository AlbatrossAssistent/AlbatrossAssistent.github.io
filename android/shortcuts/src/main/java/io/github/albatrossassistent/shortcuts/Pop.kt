package io.github.albatrossassistent.shortcuts

import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs

/** The pages in assets/, served under an address that never leaves the phone. They can't open anything else. */
object Pages {
    const val HOST = "appassets.androidplatform.net"
    private val FILES = setOf("index.html", "view.html", "app.css", "calm.css", "app.js", "ai.js", "map.js", "view.js", "catalog.js", "ready.js", "lang.js", "check.js", "text.js", "guide.js", "guide.css", "guides.js", "de.js", "de-lines.js")
    fun client(c: Context) = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
            if (r.url.host == HOST) return false
            if (r.url.scheme == "https" && v.context is Activity) runCatching { v.context.startActivity(Intent(Intent.ACTION_VIEW, r.url)) }
            return true
        }
        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
            if (r.url.host != HOST) return null                                           // pictures of a screen; the page's own rules allow nothing else
            Maps.parts(r.url.pathSegments)?.let { t -> val b = Maps.tile(c, t); return WebResourceResponse(if (b == null) "text/plain" else "image/png", null, if (b == null) 404 else 200, if (b == null) "No picture" else "OK", mapOf("Cache-Control" to "max-age=3600"), ByteArrayInputStream(b ?: ByteArray(0))) }
            if (r.url.pathSegments.size == 2 && r.url.pathSegments[0] == "pic") { val b = Pop.picture(r.url.pathSegments[1]); return WebResourceResponse(if (b == null) "text/plain" else "image/jpeg", null, if (b == null) 404 else 200, if (b == null) "No picture" else "OK", mapOf("Cache-Control" to "max-age=3600"), ByteArrayInputStream(b ?: ByteArray(0))) }
            val f = r.url.pathSegments.singleOrNull()?.takeIf { it in FILES } ?: return WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            return WebResourceResponse(when (f.substringAfterLast('.')) { "html" -> "text/html"; "js" -> "text/javascript"; else -> "text/css" }, "utf-8", 200, "OK", mapOf("Cache-Control" to "no-store"), c.assets.open(f))
        }
    }
    /** the app's own pages: light or dark as chosen in its settings, otherwise as the phone. Pop-ups and screens always go by the phone */
    fun appLight(c: Context) = when (Store.db.optString("theme")) { "light" -> true; "dark" -> false; else -> light(c) }
    fun light(c: Context) = c.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK != Configuration.UI_MODE_NIGHT_YES
    @SuppressLint("SetJavaScriptEnabled") fun web(c: Context, bg: Int) = WebView(c).apply { setBackgroundColor(bg); settings.javaScriptEnabled = true; settings.allowFileAccess = false; settings.allowContentAccess = false; isVerticalScrollBarEnabled = false; overScrollMode = WebView.OVER_SCROLL_NEVER; isHapticFeedbackEnabled = false; webViewClient = client(c.applicationContext) }
}

/** Pop-ups, questions, the user's own screens and floating chips: one page (view.html) in a window over the other apps, or full screen. */
object Pop {
    private val ui = Handler(Looper.getMainLooper())
    private class Win(val id: String, val def: JSONObject, val done: (JSONObject) -> Unit) { var close: () -> Unit = {}; var over = false; @Volatile var left = false; var shown: () -> Unit = {}; @Volatile var up = "" }
    private val open = ConcurrentHashMap<String, Win>()
    private var n = 0
    /** what a pop-up can look like besides its style (catalog.js, DESIGN); view.js draws it */
    val LOOKS = listOf("bg2", "dir", "pic", "dim", "clear", "round", "line", "font", "ink", "tsize", "align", "wide", "tall", "shade", "blay", "blook", "bshape", "out", "cross", "away")
    /** a picture the user chose, as large as a screen needs it */
    fun picture(name: String): ByteArray? = runCatching { if (name.any { it in "/\\" } || name.startsWith(".")) return null; val b = More.picture(java.io.File(Phone.files(), name), 1440) ?: return null; java.io.ByteArrayOutputStream().also { b.compress(android.graphics.Bitmap.CompressFormat.JPEG, 86, it) }.toByteArray() }.getOrNull()
    /** said by the step, or by the screen it shows */
    private fun look(w: Win, k: String) = w.def.optString(k).ifEmpty { w.def.optJSONObject("screen")?.optString(k) ?: "" }
    private fun side(p: String, none: Int) = when (p) { "top" -> Gravity.TOP or Gravity.CENTER_HORIZONTAL; "bottom" -> Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL; "tl" -> Gravity.TOP or Gravity.LEFT; "tr" -> Gravity.TOP or Gravity.RIGHT; "bl" -> Gravity.BOTTOM or Gravity.LEFT; "br" -> Gravity.BOTTOM or Gravity.RIGHT; "center" -> Gravity.CENTER; else -> none }
    private fun wide(c: Context, w: Win, usual: Float): Int { val m = c.resources.displayMetrics.widthPixels; return when (look(w, "wide")) { "s" -> minOf(m - dp(c, 24f), dp(c, 250f)); "l" -> minOf(m - dp(c, 12f), dp(c, 640f)); "full" -> m; else -> minOf(m - dp(c, 24f), dp(c, usual)) } }
    private fun tall(c: Context, w: Win) = (c.resources.displayMetrics.heightPixels * if (look(w, "tall") == "high") .92 else .8).toInt()

    /** shows it and waits; null: nobody answered in time */
    fun ask(c: Context, def: JSONObject, secs: Double, run: Run): JSONObject? {
        val l = CountDownLatch(1); var r: JSONObject? = null; val w = show(c, def) { r = it; l.countDown() }
        val end = if (secs > 0) System.currentTimeMillis() + (secs * 1000).toLong() else Long.MAX_VALUE
        try { while (!l.await(300, TimeUnit.MILLISECONDS)) { if (run.stopped) throw Stopped(); if (System.currentTimeMillis() > end) return null } } finally { shut(w) }
        return r
    }
    fun screen(c: Context, id: String, how: String, lock: Boolean, vars: Map<String, String> = emptyMap(), move: String = "", swap: Boolean = false, snd: String = "") {
        val s = Store.screen(id) ?: throw Problem("That screen is gone")
        open.values.filter { it.def.optString("id") == id }.forEach { shut(it.id) }          // picked now, before the new one is among them
        if (swap) { val l = open.values.filter { it.def.optString("kind") == "screen" }.map { it.id }; ui.postDelayed({ l.forEach(::shut) }, 700) }          // when the new one covers them
        show(c, JSONObject().put("move", move).put("snd", snd).put("kind", "screen").put("id", id).put("as", how).put("lock", lock).put("screen", s).put("vars", JSONObject(vars))) {}
    }
    fun closeAll() { open.keys.toList().forEach(::shut) }
    private fun shut(id: String) { ui.post { open.remove(id)?.let { letGo(it); it.close() } } }
    /** a button that works while it is held: what has to run when it is let go runs even if the window goes away first */
    private fun letGo(w: Win) { val f = synchronized(w) { w.up.also { w.up = "" } }; Buzz.off(Engine.app); if (f.isNotEmpty()) Engine.start(f, "screen", hand(w, f)) }
    private fun hand(w: Win, flow: String): Map<String, String> = if (Store.flow(flow)?.optBoolean("sub") == true) w.def.optJSONObject("vars")?.let { j -> j.keys().asSequence().associateWith { j.optString(it) } } ?: emptyMap() else emptyMap()

    private fun show(c: Context, def: JSONObject, done: (JSONObject) -> Unit): String {
        val id = "w" + synchronized(this) { ++n }; val w = Win(id, def, done); val full = def.optString("as") == "full"; val can = Allow.has(c, "overlay")
        if (!can && Engine.visible == 0) throw Problem("Allow “Show over other apps” first (Settings, What it may do)")
        open[id] = w
        if (full || !can) c.startActivity(Intent(c, PageActivity::class.java).setData(Uri.parse("win:$id")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_MULTIPLE_TASK))
        else ui.post { try { over(c, w) } catch (e: Exception) { open.remove(id); Phone.toast("The pop-up couldn't be shown") ; done(JSONObject().put("cancel", true)) } }
        return id
    }
    private fun answer(w: Win, j: JSONObject) { w.done(j); shut(w.id) }

    /** window.V in view.html */
    class Bridge(private val id: String, private val size: (Int) -> Unit) {
        private val w get() = open[id]
        @JavascriptInterface fun def(): String = (w?.def ?: JSONObject()).toString()
        @JavascriptInterface fun light(): Boolean = Pages.light(Engine.app)
        @JavascriptInterface fun words(): String = JSONObject().also { j -> for (s in listOf("Cancel", "Yes", "No", "Close", "Page", "Map", "Closer", "Further away")) j.put(s, Lang.t(s)) }.toString()
        @JavascriptInterface fun fill(a: String): String { val l = JSONArray(a); return JSONArray((0 until l.length()).map { fillOne(l.getString(it), true, ::mine) }).toString() }
        /** nearest first: the shortcut that opened the screen, the screen's own variables */
        private fun mine(n: String): String? { val d = w?.def ?: return null; return d.optJSONObject("vars")?.takeIf { it.has(n) }?.optString(n) ?: Store.own(d.optString("id"), n) }
        @JavascriptInterface fun set(name: String, v: String) { if (!Run.NAME.matches(name)) return; val d = w?.def; val o = d?.optString("id") ?: ""
            if (d?.optJSONObject("vars")?.has(name) == true) d.getJSONObject("vars").put(name, v) else if (o.isNotEmpty() && Store.own(o, name) != null) Phone.setOwn(o, name, v) else Engine.soon { Phone.setGlobal(name, v) } }
        @JavascriptInterface fun run(flow: String, item: String) { val m = w?.let { hand(it, flow) } ?: emptyMap()
            Engine.start(flow, "screen", if (item.isEmpty()) m else m + ("item" to item)) }
        @JavascriptInterface fun buzz(kind: String, secs: Double) = Buzz.go(Engine.app, kind, secs)
        @JavascriptInterface fun held(up: String) { val x = w ?: return; if (up.isEmpty()) letGo(x) else synchronized(x) { x.up = up } }
        /** what a map on the screen shows; only for a screen that has one */
        @JavascriptInterface fun map(what: String): String = if (w?.def?.optString("kind") == "screen") Maps.data(what).toString() else "{}"
        @JavascriptInterface fun sound(kind: String) = Tones.ui(Engine.app, kind)
        /** it has come in: what is behind it needn't show any more */
        @JavascriptInterface fun shown() { ui.post { w?.shown?.invoke() } }
        @JavascriptInterface fun done(j: String) { w?.let { it.left = true; answer(it, JSONObject(j)) } }
        @JavascriptInterface fun size(dp: Int) { ui.post { size.invoke(dp) } }
    }
    /** shown: somebody reads it, so a value that is not available says "N/A" */
    fun fillOne(s: String, shown: Boolean = false, first: (String) -> String? = { null }): String = try { Text.fill(s, if (shown) Phone::none else { _ -> null }) { first(it) ?: Store.get(it) ?: Phone.live(it) } } catch (e: Problem) { "⚠ " + e.message }

    private fun dp(c: Context, v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, c.resources.displayMetrics).toInt()
    @SuppressLint("ClickableViewAccessibility")
    private fun over(c: Context, w: Win) {
        val wm = c.getSystemService(WindowManager::class.java); val float = w.def.optString("as") == "float"; val m = c.resources.displayMetrics
        val lp = WindowManager.LayoutParams(wide(c, w, if (float) 260f else 400f), dp(c, 120f), WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            if (float) WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE else WindowManager.LayoutParams.FLAG_DIM_BEHIND, PixelFormat.TRANSLUCENT)
        lp.dimAmount = look(w, "shade").toFloatOrNull()?.let { it.coerceIn(0f, 95f) / 100 } ?: .45f; lp.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE; lp.windowAnimations = 0          // the page itself moves
        lp.gravity = if (float) Gravity.TOP or Gravity.START else side(look(w, "pos"), Gravity.CENTER); val full = look(w, "wide") == "full"; if (float) { lp.x = dp(c, 12f); lp.y = dp(c, 80f) } else if (lp.gravity != Gravity.CENTER) { lp.y = dp(c, if (full) 0f else 40f); if (!full && lp.gravity and Gravity.HORIZONTAL_GRAVITY_MASK != Gravity.CENTER_HORIZONTAL) lp.x = dp(c, 12f) }
        val web = Pages.web(c, Color.TRANSPARENT); val max = tall(c, w); var pushed = false; val pos = look(w, "pos").takeIf { it.isNotEmpty() && it != "auto" }
        /** a floating one begins where it was asked for, until somebody pushes it away */
        fun place() { if (!float || pushed || pos == null) return; lp.x = when (pos) { "tl", "bl" -> dp(c, 12f); "tr", "br" -> m.widthPixels - lp.width - dp(c, 12f); else -> (m.widthPixels - lp.width) / 2 }; lp.y = when (pos) { "top", "tl", "tr" -> dp(c, 80f); "bottom", "bl", "br" -> m.heightPixels - lp.height - dp(c, 60f); else -> (m.heightPixels - lp.height) / 2 } }
        web.addJavascriptInterface(Bridge(w.id) { h -> lp.height = dp(c, h.toFloat()).coerceIn(dp(c, 40f), max); place(); if (w.over) runCatching { wm.updateViewLayout(web, lp) } }, "V")
        if (float) { var x = 0f; var y = 0f; var sx = 0; var sy = 0; var moved = false              // it can be pushed around
            web.setOnTouchListener { _, e -> when (e.actionMasked) { MotionEvent.ACTION_DOWN -> { x = e.rawX; y = e.rawY; sx = lp.x; sy = lp.y; moved = false; false }
                MotionEvent.ACTION_MOVE -> { if (abs(e.rawX - x) + abs(e.rawY - y) > dp(c, 12f)) { moved = true; pushed = true }; if (moved) { lp.x = sx + (e.rawX - x).toInt(); lp.y = sy + (e.rawY - y).toInt(); if (w.over) wm.updateViewLayout(web, lp) }; moved }
                MotionEvent.ACTION_UP -> { if (moved) { val t = MotionEvent.obtain(e).also { it.action = MotionEvent.ACTION_CANCEL }; web.onTouchEvent(t); t.recycle() }; moved } else -> false } } }
        else if (look(w, "away") == "true") web.setOnTouchListener { v, e -> val out = e.x < 0 || e.y < 0 || e.x > v.width || e.y > v.height; if (out && e.actionMasked == MotionEvent.ACTION_DOWN) answer(w, JSONObject().put("cancel", true)); out }
        if (!float) web.setOnKeyListener { _, k, e -> if (k == android.view.KeyEvent.KEYCODE_BACK && e.action == android.view.KeyEvent.ACTION_UP) { answer(w, JSONObject().put("cancel", true)); true } else false }
        w.close = { val end = { w.over = false; runCatching { wm.removeView(web) }; web.destroy() }; if (w.left) end() else { web.evaluateJavascript("window.BYE && BYE()", null); ui.postDelayed(end, 200) } }
        web.loadUrl("https://${Pages.HOST}/view.html"); wm.addView(web, lp); w.over = true
    }

    // ---------- the floating chip ----------
    private val pills = HashMap<String, Pill>()
    fun pillOff(id: String) { ui.post { pills.remove(id)?.leave() } }
    fun pill(c: Context, id: String, s: Chip) { if (Allow.has(c, "overlay")) ui.post { runCatching {
        val p = pills[id] ?: Pill(c, id, pills.size) { pillOff(id) }.also { pills[id] = it }; p.show(s)
        ui.removeCallbacksAndMessages(p); if (s.secs > 0) ui.postAtTime({ if (pills[id] === p) pillOff(id) }, p, android.os.SystemClock.uptimeMillis() + (s.secs * 1000).toLong())
    } } }

    /** a page of its own: a full-screen screen, or a pop-up while the app itself is open */
    class PageActivity : Activity() {
        private var leaving = false; private var w: Win? = null; private var web: WebView? = null
        override fun onCreate(b: Bundle?) {
            val w = open[intent.data?.schemeSpecificPart ?: ""]; val full = w?.def?.optString("as") == "full"; if (full) setTheme(R.style.AppTheme)
            super.onCreate(b); if (w == null) return finish(); this.w = w; val light = Pages.light(this)
            if (w.def.optBoolean("lock") && Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true) }
            val v = Pages.web(this, Color.TRANSPARENT); web = v; still()
            val m = resources.displayMetrics
            v.addJavascriptInterface(Bridge(w.id) { h -> if (!full) window.setLayout(wide(this, w, 400f), dp(this, h.toFloat()).coerceAtMost(tall(this, w))) }, "V")
            setContentView(v, ViewGroup.LayoutParams(-1, -1)); w.close = { finish() }
            if (full) { window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(Color.TRANSPARENT)); w.shown = { if (!leaving) window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(if (light) Color.WHITE else Color.BLACK)) }; window.setLayout(-1, -1); window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
                if (Build.VERSION.SDK_INT >= 30) { window.setDecorFitsSystemWindows(false); window.insetsController?.setSystemBarsAppearance(if (light) 24 else 0, 24)
                    v.setOnApplyWindowInsetsListener { x, i -> val s = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime()); (x.layoutParams as ViewGroup.MarginLayoutParams).let { it.setMargins(s.left, s.top, s.right, s.bottom); x.layoutParams = it }; WindowInsets.CONSUMED } } }
            else { window.setGravity(side(look(w, "pos").takeIf { w.def.optJSONObject("screen") != null || Pop.LOOKS.any { k -> w.def.has(k) } } ?: "", Gravity.CENTER)); window.setLayout(wide(this, w, 400f), dp(this, 120f)); look(w, "shade").toFloatOrNull()?.let { window.setDimAmount(it.coerceIn(0f, 95f) / 100) }; if (look(w, "away").isNotEmpty()) setFinishOnTouchOutside(look(w, "away") == "true") }
            v.loadUrl("https://${Pages.HOST}/view.html")
        }
        /** no movement by Android on top of the page's own */
        private fun still() { @Suppress("DEPRECATION") overridePendingTransition(0, 0) }
        override fun finish() { val v = web; if (leaving) return; leaving = true; val end = { super.finish(); still() }; if (v == null || w?.left == true) return end()
            window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(Color.TRANSPARENT)); v.evaluateJavascript("window.BYE && BYE()", null); ui.postDelayed(end, 200) }
        override fun onStart() { super.onStart(); Engine.visible++ }
        override fun onStop() { Engine.visible--; super.onStop() }
        override fun onDestroy() { val x = w; if (x != null && isFinishing && open.remove(x.id) != null) { letGo(x); x.done(JSONObject().put("cancel", true)) }; web?.destroy(); super.onDestroy() }
    }
}
