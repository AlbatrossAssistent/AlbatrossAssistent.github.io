package io.github.albatrossassistent.shortcuts

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom

/** The window with the editor (assets/index.html). window.M in the page is the Bridge below; answers that take time come back as got(what, json). */
open class MainActivity : Activity() {
    private lateinit var web: WebView
    protected open val hash = ""
    @Volatile private var bottom = 0                                                   // the height of the gesture area, in the page's pixels

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        val light = Pages.appLight(this); val bg = if (light) 0xFFF2F2F7.toInt() else Color.BLACK
        window.decorView.setBackgroundColor(bg); @Suppress("DEPRECATION") run { window.statusBarColor = bg; window.navigationBarColor = if (Build.VERSION.SDK_INT >= 30) Color.TRANSPARENT else bg }; if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        web = Pages.web(this, bg); web.addJavascriptInterface(Bridge(), "M"); setContentView(web, ViewGroup.LayoutParams(-1, -1))
        if (Build.VERSION.SDK_INT >= 30) { window.setDecorFitsSystemWindows(false); web.setOnApplyWindowInsetsListener { _, i -> val s = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                // the page goes down to the edge and keeps the gesture area free itself; only a keyboard makes it shorter
                val typing = i.getInsets(WindowInsets.Type.ime()).bottom > i.getInsets(WindowInsets.Type.systemBars()).bottom; val under = if (typing) s.bottom else 0; bottom = if (typing) 0 else (s.bottom / resources.displayMetrics.density).toInt(); js("sab($bottom)")
                (web.layoutParams as ViewGroup.MarginLayoutParams).let { if (it.topMargin != s.top || it.bottomMargin != under || it.leftMargin != s.left || it.rightMargin != s.right) { it.setMargins(s.left, s.top, s.right, under); web.layoutParams = it } }; WindowInsets.CONSUMED }
            window.insetsController?.setSystemBarsAppearance(if (light) 24 else 0, 24) } else @Suppress("DEPRECATION") { window.decorView.systemUiVisibility = if (light) 0x2010 else 0 }
        web.post { web.requestApplyInsets() }                                         // a window that is made anew is not told its sizes by itself
        web.loadUrl("https://${Pages.HOST}/index.html?theme=${if (light) "light" else "dark"}$hash")
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(0) { back() }
    }
    override fun onStart() { super.onStart(); Engine.visible++; AiWork.seen(this) }
    @Volatile private var working = false                                             // this window's page is waiting for the AI: it mustn't go to sleep
    override fun onStop() { Engine.visible--; super.onStop() }
    override fun onResume() { super.onResume(); web.onResume(); Places.forget(); Engine.refresh(); Update.check(applicationContext) { runOnUiThread { if (javaClass == MainActivity::class.java) Update.offer(this) } }; js("back2front()") }
    override fun onPause() { if (!working) web.onPause(); NfcAdapter.getDefaultAdapter(this)?.disableReaderMode(this); super.onPause() }
    override fun onDestroy() { if (working) { Ai.stopAll(); AiWork.now(applicationContext, "") }; (web.parent as? ViewGroup)?.removeView(web); web.destroy(); super.onDestroy() }
    protected open fun back() { web.evaluateJavascript("window.back ? window.back() : false") { if (it != "true") moveTaskToBack(true) } }
    @Deprecated("Android 12 and older") override fun onBackPressed() = back()
    private fun js(s: String) = runOnUiThread { web.evaluateJavascript("window.got && $s", null) }
    private fun got(what: String, j: Any) = js("got(${JSONObject.quote(what)}, $j)")
    override fun onRequestPermissionsResult(code: Int, p: Array<String>, r: IntArray) { Places.forget(); Engine.refresh(); js("back2front()") }

    private var saving = ""
    @Deprecated("the plain Activity has nothing newer") override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        if (code == 3) { if (result == RESULT_OK && data != null) got("plug", try { val b = data.getBundleExtra(Plug.BUNDLE) ?: Bundle(); JSONObject().put("bundle", Plug.text(b)).put("blurb", (data.getStringExtra(Plug.BLURB) ?: "").take(200)) } catch (e: Exception) { JSONObject().put("error", e.message ?: "This plug-in's settings can't be kept") }); return }
        val u = data?.data; if (result != RESULT_OK || u == null) return
        if (code == 4) { Engine.soon { try { val f = More.file("", "picture", ".jpg"); contentResolver.openInputStream(u)!!.use { i -> f.outputStream().use { o -> val b = ByteArray(65536); var n = 0L; while (true) { val r = i.read(b); if (r < 0) break; n += r; if (n > 60_000_000) throw Problem("That picture is too big"); o.write(b, 0, r) } } }; if (More.picture(f, 200) == null) { f.delete(); throw Problem("That isn't a picture") }; got("pic", JSONObject().put("name", f.name)) } catch (e: Exception) { got("pic", JSONObject().put("error", e.message ?: "That file couldn't be read")) } }; return }
        if (code == 1) try { contentResolver.openOutputStream(u, "wt")!!.use { it.write(saving.toByteArray()) }; Phone.toast("Saved") } catch (_: Exception) { Phone.toast("It couldn't be saved there") }
        if (code == 2) try { val t = contentResolver.openInputStream(u)!!.use { i -> val b = i.readNBytesOld(8_000_000); String(b) }; got("file", JSONObject.quote(t)) } catch (_: Exception) { Phone.toast("That file couldn't be read") }
    }
    private fun java.io.InputStream.readNBytesOld(max: Int): ByteArray { val o = java.io.ByteArrayOutputStream(); val b = ByteArray(65536); while (o.size() < max) { val n = read(b); if (n < 0) break; o.write(b, 0, n) }; return o.toByteArray() }

    /** every method is called on a background thread */
    inner class Bridge {
        private val c: Context get() = applicationContext
        @JavascriptInterface fun db(): String = Store.db.toString()
        @JavascriptInterface fun bottom(): Int = bottom
        /** light or dark was chosen: the open window takes the colours */
        @JavascriptInterface fun theme() = runOnUiThread { val light = Pages.appLight(this@MainActivity); val bg = if (light) 0xFFF2F2F7.toInt() else Color.BLACK
            window.decorView.setBackgroundColor(bg); web.setBackgroundColor(bg); @Suppress("DEPRECATION") run { window.statusBarColor = bg; if (Build.VERSION.SDK_INT < 30) window.navigationBarColor = bg }
            if (Build.VERSION.SDK_INT >= 30) window.insetsController?.setSystemBarsAppearance(if (light) 24 else 0, 24) else @Suppress("DEPRECATION") { window.decorView.systemUiVisibility = if (light) 0x2010 else 0 }
            js("document.documentElement.classList.toggle('light',$light);accent()") }
        @JavascriptInterface fun save(j: String): String = try { Engine.save(j); "" } catch (e: Exception) { e.message ?: "couldn't save" }
        @JavascriptInterface fun run(id: String) { Engine.start(id, "by hand") }
        @JavascriptInterface fun stop(id: String) { Engine.stop(id) }
        @JavascriptInterface fun stopAll() = Engine.stopAll()
        @JavascriptInterface fun running(): String = JSONArray(Store.flows().map { it.optString("id") }.filter(Engine::isRunning)).toString()
        @JavascriptInterface fun ended(): String = Engine.ended()
        @JavascriptInterface fun vars(): String = Store.vars().toString()
        @JavascriptInterface fun setVar(n: String, v: String) { if (Run.NAME.matches(n)) Phone.setGlobal(n, v) }
        @JavascriptInterface fun dropVar(n: String) = Phone.setGlobal(n, null)
        @JavascriptInterface fun live(): String { val j = JSONObject(); for (n in Phone.LIVE) j.put(n, Phone.live(n) ?: ""); return j.toString() }
        /** f: the shortcut or screen the text is in, so its own variables are known */
        private fun near(f: String): (String) -> String? { val r = runCatching { JSONObject(f) }.getOrDefault(JSONObject()); val l = Run.list(r.optJSONArray("vars")).associate { it.optString("name") to it.optString("value") }; val o = r.optString("of").ifEmpty { r.optString("id") }; return { n -> Store.own(o, n) ?: l[n]?.let { Pop.fillOne(it) } } }
        @JavascriptInterface fun fill(s: String): String = Pop.fillOne(s, true)
        @JavascriptInterface fun fillIn(s: String, f: String): String = Pop.fillOne(s, true, near(f))
        /** is this condition true right now: 1, 0, or what is wrong with it */
        @JavascriptInterface fun check(cond: String, f: String): String = try { val j = runCatching { JSONObject(f) }.getOrDefault(JSONObject()); j.remove("steps"); val r = Run(j, emptyMap(), Phone); if (r.check(JSONObject(cond))) "1" else "0" } catch (e: Exception) { e.message ?: "?" }
        @JavascriptInterface fun test(f: String, dry: Boolean) { runCatching { Engine.test(JSONObject(f), dry) } }
        @JavascriptInterface fun testLog(): String = Engine.testLog()
        @JavascriptInterface fun testStop() = Engine.testStop()
        /** the next times a clock trigger is due, as long as nothing changes */
        @JavascriptInterface fun next(t: String): String { val j = JSONObject(t); var at = java.time.ZonedDateTime.now(); val h = if (j.optString("t") == "sun") Engine.here() else null; val out = JSONArray(); for (i in 1..3) { at = Clock.next(j, at, h) { DayOff.on(it).isNotEmpty() } ?: break; out.put(at.toInstant().toEpochMilli()) }; return out.toString() }
        @JavascriptInterface fun share(t: String) = runOnUiThread { runCatching { startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, t), null)) }; Unit }
        @JavascriptInterface fun own(id: String): String = Store.ownAll(id).toString()
        @JavascriptInterface fun setOwn(id: String, n: String, v: String) { if (Run.NAME.matches(n)) Phone.setOwn(id, n, v) }
        @JavascriptInterface fun dropOwn(id: String, n: String) = Phone.setOwn(id, n, null)
        @JavascriptInterface fun remember(id: String, json: String) = Store.remember(id, json)
        @JavascriptInterface fun was(id: String): String = Store.was(id).toString()
        @JavascriptInterface fun backups(): String = JSONArray(Store.backups()).toString()
        @JavascriptInterface fun backup(day: String): String = Store.backup(day)
        @JavascriptInterface fun pause(mins: Int) { Engine.pausedUntil = if (mins <= 0) 0L else System.currentTimeMillis() + mins * 60_000L; Engine.refresh() }
        @JavascriptInterface fun paused(): String = if (Engine.paused) "${Engine.pausedUntil}" else ""
        @JavascriptInterface fun log(): String = Store.log().toString()
        @JavascriptInterface fun clearLog() = Store.clearLog()
        @JavascriptInterface fun allowed(): String = Allow.json(c).toString()
        @JavascriptInterface fun allow(w: String) = runOnUiThread { Allow.ask(this@MainActivity, w) }
        @JavascriptInterface fun apps(): String { val pm = packageManager; return JSONArray(pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0).map { it.activityInfo.packageName to it.loadLabel(pm).toString() }.distinctBy { it.first }.filter { it.first != packageName }.sortedBy { it.second.lowercase() }.map { JSONObject().put("id", it.first).put("name", it.second) }).toString() }
        @JavascriptInterface fun places(): String = JSONObject().also { j -> for (p in Store.places()) j.put(p.optString("id"), Places.at(p.optString("id")) ?: JSONObject.NULL) }.toString()
        @JavascriptInterface fun locate() = Engine.soon { try { val r = Run(JSONObject(), emptyMap(), Phone); Phone.act(JSONObject().put("k", "locate").put("how", "best"), r); got("here", JSONObject().put("lat", r.vars["lat"]).put("lon", r.vars["lon"]).put("acc", r.vars["accuracy"])) } catch (e: Exception) { got("here", JSONObject().put("error", e.message ?: "No position")) } }
        /** the map: what is on it, and a search (only when asked for) */
        @JavascriptInterface fun map(what: String): String = Maps.data(what).toString()
        @JavascriptInterface fun mapFind(t: String) = Engine.soon { got("found", try { JSONObject().put("items", Maps.search(t)) } catch (e: Exception) { JSONObject().put("error", e.message ?: "Nothing found.") }) }
        @JavascriptInterface fun showScreen(json: String, how: String) = Engine.soon { try { val s = JSONObject(json); Pop.screen(this@MainActivity, s.getString("id"), how, false) } catch (e: Exception) { Phone.toast(e.message ?: "It couldn't be shown") } }
        @JavascriptInterface fun link(id: String): String = "moonbase-shortcuts://run?id=$id&key=${key()}"
        @JavascriptInterface fun copy(t: String) = runOnUiThread { getSystemService(android.content.ClipboardManager::class.java).setPrimaryClip(android.content.ClipData.newPlainText("Shortcuts", t)) }
        @JavascriptInterface fun pin(id: String) = runOnUiThread { if (!Home.pin(this@MainActivity, id)) Phone.toast("This home screen doesn't take icons from apps") }
        @JavascriptInterface fun addTile(n: Int) = runOnUiThread { Home.addTile(this@MainActivity, n) }
        @JavascriptInterface fun phone(): String = JSONObject().put("sdk", Build.VERSION.SDK_INT).put("holiday", DayOff.on(java.time.LocalDate.now())).put("chips", Live.chips(c)).put("nfc", NfcAdapter.getDefaultAdapter(c) != null).put("watching", Watcher.running()).put("version", Update.version(c)).put("update", Update.json()).put("pc", Engine.prefs().getString("pcname", "")).put("pcset", !Engine.prefs().getString("pc", "").isNullOrEmpty()).put("pkg", packageName).toString()
        @JavascriptInterface fun nfc() = runOnUiThread { NfcAdapter.getDefaultAdapter(this@MainActivity)?.enableReaderMode(this@MainActivity, { t: Tag -> got("nfc", JSONObject.quote(hex(t))); runOnUiThread { NfcAdapter.getDefaultAdapter(this@MainActivity)?.disableReaderMode(this@MainActivity) } }, 0x1F, null) }

        /** the PC: the code stays in this app's own storage */
        @JavascriptInterface fun pcSet(code: String) = Engine.soon {
            if (code.isBlank()) { Engine.prefs().edit().remove("pc").remove("pcname").apply(); got("pc", JSONObject().put("ok", false)); return@soon }
            val had = Engine.prefs().getString("pc", ""); val t = Pc.tidy(code); if (t == null) { got("pc", JSONObject().put("error", "That isn't a Moonbase code. It looks like K7QM-4XPT-9F2C-HW3D.")); return@soon }
            Engine.prefs().edit().putString("pc", t).apply()
            try { val j = Phone.learnPc(); got("pc", JSONObject().put("ok", true).put("name", j.optString("name"))) } catch (e: Exception) { Engine.prefs().edit().putString("pc", had).apply(); got("pc", JSONObject().put("error", e.message ?: "No connection")) }
        }
        @JavascriptInterface fun pcList() = Engine.soon { try { val j = Phone.pc().call("GET", "/pc/shortcuts"); got("pclist", JSONObject().put("items", j.optJSONArray("items")).put("places", j.optJSONArray("places"))) } catch (e: Exception) { got("pclist", JSONObject().put("error", e.message ?: "No connection")) } }

        @JavascriptInterface fun export(name: String, json: String) { saving = json; runOnUiThread { @Suppress("DEPRECATION") runCatching { startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name), 1) } } }
        @JavascriptInterface fun saveText(name: String, text: String) { saving = text; runOnUiThread { @Suppress("DEPRECATION") runCatching { startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("text/plain").putExtra(Intent.EXTRA_TITLE, name), 1) } } }
        /** what was copied. Only read when the user taps “Paste” */
        @JavascriptInterface fun paste(): String = runCatching { getSystemService(android.content.ClipboardManager::class.java).primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.toString()?.take(400_000) }.getOrNull() ?: ""
        /** a shortcut as text that another app shared: the page shows its preview, once */
        @JavascriptInterface fun handed(): String = if (this@MainActivity.javaClass == MainActivity::class.java) handed.getAndSet("") else ""
        @JavascriptInterface fun import() = runOnUiThread { @Suppress("DEPRECATION") runCatching { startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 2) }; Unit }
        /** the voices for reading aloud */
        @JavascriptInterface fun voices() = Engine.soon { try { got("voices", JSONObject().put("items", Phone.voices())) } catch (e: Exception) { got("voices", JSONObject().put("error", e.message ?: "This phone has no voice set up")) } }
        @JavascriptInterface fun tones() = Engine.soon { got("tones", JSONObject().put("items", Rings.phone(c))) }
        @JavascriptInterface fun hear(kind: String, tone: String) = Engine.soon { Phone.hear(kind, tone) }
        @JavascriptInterface fun pickPic() = runOnUiThread { @Suppress("DEPRECATION") runCatching { startActivityForResult(Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"), 4) }; Unit }
        @JavascriptInterface fun plugs(cond: Boolean): String = Plug.list(c, cond).toString()
        @JavascriptInterface fun plugEdit(cond: Boolean, pkg: String, cls: String, bundle: String, blurb: String) = runOnUiThread { @Suppress("DEPRECATION") try { startActivityForResult(Intent(if (cond) Plug.EDIT_IF else Plug.EDIT).setClassName(pkg, cls).putExtra(Plug.CRUMB, "Moonbase Shortcuts").also { if (bundle.isNotEmpty()) it.putExtra(Plug.BUNDLE, Plug.bundle(bundle)).putExtra(Plug.BLURB, blurb) }, 3) } catch (_: Exception) { Phone.toast("The app of this plug-in is gone") } }
        @JavascriptInterface fun speak() = runOnUiThread { startActivity(Intent(this@MainActivity, SpeakActivity::class.java)) }
        @JavascriptInterface fun lang(): String = Lang.code()
        @JavascriptInterface fun files(): String = JSONArray((Phone.files().listFiles() ?: emptyArray()).sortedBy { it.name }.map { JSONObject().put("name", it.name).put("size", it.length()) }).toString()
        /** AI help. n: which question it was; rules: the page's own list of what exists; the page checks what comes back */
        @JavascriptInterface fun aiAsk(n: Int, rules: String, talk: String, pace: String) = Engine.soon { got("ai$n", try { JSONObject().put("text", Ai.ask(n, rules, JSONArray(talk), pace) { t, k -> got("aistep$n", JSONObject().put("t", t).put("k", k)) }).put("blind", Ai.blind()) } catch (e: Exception) { JSONObject().put("error", e.message ?: "The AI gave no answer") }) }
        @JavascriptInterface fun aiWork(stage: String) { working = stage.isNotEmpty(); AiWork.now(c, stage.take(100)); if (!working) runOnUiThread { if (Engine.visible <= 0 && !isDestroyed) web.onPause() } }
        @JavascriptInterface fun aiReady(good: Boolean) { AiWork.ready(c, good) }
        @JavascriptInterface fun aiGuess(key: String): String = AiTalk.guess(key.trim())
        @JavascriptInterface fun aiTry(id: String) = Engine.soon { got("aitry", try { Ai.tryOut(id) } catch (e: Exception) { JSONObject().put("error", e.message ?: "No connection") }) }
        /** earlier talks with the AI: only on this phone, never in a backup or a shared shortcut */
        @JavascriptInterface fun chats(): String = Store.chats()
        @JavascriptInterface fun keepChats(j: String) = Store.keepChats(j)
        @JavascriptInterface fun aiStop(n: Int) = Engine.soon { Ai.stop(n) }
        @JavascriptInterface fun sound(kind: String) = Tones.ui(c, kind)
        /** every diabetes value: is it there, how old, and if not, why */
        @JavascriptInterface fun sugar(): String = Gluco.about(c).toString()
        @JavascriptInterface fun buzz(kind: String, secs: Double) = Buzz.go(c, kind, secs)
        /** draws a pop-up or a screen behind this window, with made-up values, and says what is wrong with it. The answer: look$n */
        @JavascriptInterface fun look(n: Int, def: String) = runOnUiThread { try { Look.at(this@MainActivity, web, JSONObject(def)) { got("look$n", it) } } catch (e: Exception) { got("look$n", JSONObject().put("error", e.message ?: "")) } }
        @JavascriptInterface fun aiState(): String = Ai.state().toString()
        @JavascriptInterface fun aiSet(maker: String, url: String, key: String) = Engine.soon { got("aiset", try { JSONObject().put("models", Ai.connect(maker, url, key)) } catch (e: Exception) { JSONObject().put("error", e.message ?: "No connection") }) }
        @JavascriptInterface fun aiModels() = Engine.soon { got("aimodels", try { JSONObject().put("models", Ai.models()) } catch (e: Exception) { JSONObject().put("error", e.message ?: "No connection") }) }
        @JavascriptInterface fun aiForget() = Ai.forget()
        @JavascriptInterface fun would(j: String): String = runCatching { Engine.would(JSONObject(j)).toString() }.getOrDefault("[]")
        /** the QR code for a shortcut as a picture; "" when it is too large for one */
        @JavascriptInterface fun qr(j: String): String { val t = Small.pack(j); if (t.length > 2300) return ""
            return runCatching { val m = com.google.zxing.qrcode.QRCodeWriter().encode(t, com.google.zxing.BarcodeFormat.QR_CODE, 0, 0, mapOf(com.google.zxing.EncodeHintType.ERROR_CORRECTION to com.google.zxing.qrcode.decoder.ErrorCorrectionLevel.L, com.google.zxing.EncodeHintType.MARGIN to 4))
                val k = maxOf(1, 1000 / m.width); val b = android.graphics.Bitmap.createBitmap(m.width * k, m.width * k, android.graphics.Bitmap.Config.RGB_565); for (y in 0 until b.height) for (x in 0 until b.width) b.setPixel(x, y, if (m.get(x / k, y / k)) Color.BLACK else Color.WHITE); png(b) }.getOrDefault("") }
        @JavascriptInterface fun scan() = Engine.soon { got("scan", try { val t = Extra.code(this@MainActivity); if (t.isEmpty()) JSONObject() else Small.open(t)?.let { JSONObject().put("text", it) } ?: JSONObject().put("error", "That isn't a Moonbase Shortcuts code") } catch (e: Exception) { JSONObject().put("error", e.message ?: "") }) }
        @JavascriptInterface fun sugarPic(j: String) = Engine.soon { val f = Home.preview(this@MainActivity, JSONObject(j)); runOnUiThread { got("sugar", JSONObject.quote(runCatching { png(f()) }.getOrDefault(""))) } }
        private fun png(b: android.graphics.Bitmap): String { val o = java.io.ByteArrayOutputStream(); b.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, o); return "data:image/png;base64," + android.util.Base64.encodeToString(o.toByteArray(), android.util.Base64.NO_WRAP) }
        /** Home Assistant: address and token; an empty token keeps the one there is */
        @JavascriptInterface fun haSet(url: String, token: String) { val e = Engine.prefs().edit().putString("ha_url", url.trim()); if (url.isBlank()) e.remove("ha_token") else if (token.isNotBlank()) e.putString("ha_token", token.trim()); e.apply() }
        @JavascriptInterface fun haUrl(): String = if (Engine.prefs().getString("ha_token", "").isNullOrEmpty()) "" else Engine.prefs().getString("ha_url", "") ?: ""
        /** prints the page that is open, or saves it as a PDF: Android's own print page */
        @JavascriptInterface fun print(name: String) = runOnUiThread { runCatching { getSystemService(android.print.PrintManager::class.java).print(name, web.createPrintDocumentAdapter(name), null) }; Unit }
        @JavascriptInterface fun checkUpdate() = Update.check(c, true)
        @JavascriptInterface fun update() = runOnUiThread { Update.install(this@MainActivity) }
        @JavascriptInterface fun widget(j: String) = runOnUiThread { widgetDone(j) }
    }
    protected open fun widgetDone(j: String) {}
    companion object {
        /** a shortcut as text that was shared with the app and waits for the page (EntryActivity) */
        val handed = java.util.concurrent.atomic.AtomicReference("")
        fun key(): String = Engine.prefs().getString("key", null) ?: ByteArray(18).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }.also { Engine.prefs().edit().putString("key", it).apply() }
        fun hex(t: Tag) = t.id.joinToString("") { "%02x".format(it) }
    }
}

/** choosing what a new widget shows */
class WidgetActivity : MainActivity() {
    private val id by lazy { intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID) }
    override val hash: String get() = "&widget=" + when (AppWidgetManager.getInstance(this).getAppWidgetInfo(id)?.provider?.className) { InfoWidget::class.java.name -> "info"; SugarWidget::class.java.name -> "sugar"; ScreenWidget::class.java.name -> "screen"; else -> "one" }
    override fun onCreate(b: Bundle?) { super.onCreate(b); setResult(RESULT_CANCELED, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)); if (id == AppWidgetManager.INVALID_APPWIDGET_ID) finish() }
    override fun back() = finish()
    override fun widgetDone(j: String) { Home.configure(applicationContext, id, j); setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)); finish() }
}

/** an icon on the home screen (only the phone's home screen can start this) */
class RunActivity : Activity() { override fun onCreate(b: Bundle?) { super.onCreate(b); intent.getStringExtra("id")?.let { Engine.start(it, "home screen") }; finish() } }

/** the ways in from outside: the secret link, "Share" in another app, an NFC tag */
class EntryActivity : Activity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b); val i = intent
        when (i.action) {
            Intent.ACTION_VIEW -> { val u: Uri? = i.data; if (u?.scheme == "moonbase-shortcuts" && java.security.MessageDigest.isEqual((u.getQueryParameter("key") ?: "").toByteArray(), MainActivity.key().toByteArray())) Engine.start(u.getQueryParameter("id") ?: "", "its link", mapOf("trigger" to "link", "trigger_text" to (u.getQueryParameter("text") ?: "").take(20_000))) else Phone.toast("This link isn't valid") }
            Intent.ACTION_SEND -> { val all = i.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.take(400_000) ?: file(i); val t = all.take(100_000)
                if (LANG.containsMatchIn(all)) { MainActivity.handed.set(all); startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } else if (!Engine.uses("share")) Phone.toast("No shortcut waits for shared text yet") else Engine.event("share", mapOf("text" to t, "title" to (i.getStringExtra(Intent.EXTRA_SUBJECT) ?: ""))) }
            NfcAdapter.ACTION_TECH_DISCOVERED, NfcAdapter.ACTION_TAG_DISCOVERED -> @Suppress("DEPRECATION") i.getParcelableExtra<Tag>(NfcAdapter.EXTRA_TAG)?.let { Engine.event("nfc", mapOf("tag" to MainActivity.hex(it))) }
        }
        finish()
    }
    /** a text file that was shared: only through another app's provider, and not more than a shortcut can have */
    private fun file(i: Intent): String { @Suppress("DEPRECATION") val u = i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) ?: return ""; if (u.scheme != "content" || u.authority?.startsWith(packageName) == true) return ""
        return runCatching { contentResolver.openInputStream(u)!!.use { s -> val b = ByteArray(400_000); var n = 0; while (n < b.size) { val r = s.read(b, n, b.size - n); if (r < 0) break; n += r }; String(b, 0, n) } }.getOrDefault("") }
    companion object { private val LANG = Regex("^[\\s`*>]*moonbase-shortcuts\\s+v?\\d", setOf(RegexOption.IGNORE_CASE, RegexOption.MULTILINE)) }
}
