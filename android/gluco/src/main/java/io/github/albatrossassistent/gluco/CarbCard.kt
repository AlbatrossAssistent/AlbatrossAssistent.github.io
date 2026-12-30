package io.github.albatrossassistent.gluco

import android.Manifest
import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Outline
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Gravity
import android.view.TextureView
import android.view.View
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.util.Locale

/**
 * Carbs from a photo without leaving CamAPS: a small window of the accessibility service over CamAPS's meal screen, with the
 * camera, then what the AI saw, then "Use … g". The window never takes the keyboard or the focus (only while the patient writes a
 * hint), so CamAPS stays in front with its entry open. Gluco's part ends with typing the grams the patient chose
 * (CamapsScreen.fillCarbs); every button in CamAPS stays the patient's.
 */
internal class CarbCard(private val s: AccessibilityService, private val changed: () -> Unit) {
    private val german = Locale.getDefault().language == "de"
    val flow = CarbFlow(german)
    private val wm = s.getSystemService(WindowManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private var window: View? = null
    private var camera: CarbCamera? = null
    private var photo: CarbImage? = null
    private var result: Carbs.Result? = null
    private var extra = 0                 // what the patient added to or took off the sum
    private var status: TextView? = null

    private fun t(en: String, de: String) = if (german) de else en
    private val dark get() = (s.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    private val fg get() = if (dark) Color.WHITE else Color.BLACK
    private val quiet get() = if (dark) 0xFF98989F.toInt() else 0xFF6C6C70.toInt()
    private val link get() = if (dark) 0xFF409CFF.toInt() else 0xFF0066D6.toInt()
    private val soft get() = if (dark) 0x3D767680 else 0x1F767680
    private val warn get() = if (dark) 0xFFFFB340.toInt() else 0xFFB25000.toInt()
    private fun dp(v: Int) = (v * s.resources.displayMetrics.density).toInt()

    // ---- the way ----
    fun start() { if (flow.on) return; drop(); flow.start(); draw(); changed() }
    fun cancel() { drop(); flow.cancel(); hide(); changed() }
    fun use() {
        if (flow.phase != CarbFlow.Phase.RESULT || flow.grams !in 1..500) return
        val g = flow.grams
        cancel(); CamapsScreen.fillCarbs(s, g)
    }
    private fun drop() { camera?.close(); camera = null; photo = null; result = null; extra = 0; status = null }

    /** from the reader's loop: shows or hides the window; an alarm or another screen puts it away at once */
    fun check(meal: Boolean, alarm: Boolean) {
        if (!flow.on) { if (window != null) { drop(); hide() }; return }
        val show = flow.visible(SystemClock.elapsedRealtime(), meal, alarm)
        if (!flow.on) { drop(); hide(); changed(); return }
        if (show && window == null) draw() else if (!show && window != null) hide()
    }

    private fun ask(note: String = "", only: String? = null) {
        val pic = photo ?: return
        val turn = flow.look(); draw(); changed()
        Thread {
            try {
                val r = Carbs.analyse(s, pic.small, pic.big, note, only) { m -> main.post { if (flow.say(turn, m)) status?.text = words(m) } }
                main.post { if (turn == flow.turn) { result = r; extra = 0; if (flow.result(turn, r.items.sumOf { it.carbs })) { draw(); changed() } } }
            } catch (e: Throwable) { main.post { fail(turn, e.message ?: "") } }
        }.start()
    }
    private fun fail(turn: Int, why: String) { if (flow.failed(turn, why)) { camera = null; draw(); changed() } }
    private fun words(m: String) = if (!german) m else m.replace("Asking your PC…", "Dein PC wird gefragt …").replace("Asking Gemini…", "Gemini wird gefragt …").replace("Asking Claude…", "Claude wird gefragt …")
        .replace("Gemini didn't answer.", "Gemini hat nicht geantwortet.").replace("No answer from the cloud.", "Keine Antwort aus der Cloud.")
        .replace("The camera didn't start", "Die Kamera ist nicht gestartet").replace("Another app took the camera", "Eine andere App hat die Kamera übernommen")
        .replace("Android doesn't allow the camera here", "Android erlaubt die Kamera hier nicht").replace("The camera is in use", "Die Kamera wird gerade benutzt")
        .replace("The photo didn't work", "Das Foto hat nicht geklappt").replace("no food recognised", "kein Essen erkannt").replace("took too long", "hat zu lange gedauert")

    // ---- the window ----
    private fun hide() {
        camera?.close(); camera = null; status = null
        window?.let { try { wm.removeView(it) } catch (_: RuntimeException) {} }; window = null
    }
    private fun params(focus: Boolean = false) = WindowManager.LayoutParams(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        (if (focus) 0 else WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE) or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
        PixelFormat.TRANSLUCENT).apply { gravity = Gravity.BOTTOM; title = "Gluco carbs"; softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE }

    private fun draw() {
        hide(); writing = false
        val box = LinearLayout(s).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(14), dp(16), dp(12))
            background = GradientDrawable().apply { cornerRadius = dp(14).toFloat(); setColor(if (dark) 0xFF1C1C1E.toInt() else Color.WHITE); setStroke(dp(1) / 2, if (dark) 0x99545458.toInt() else 0x2E3C3C43) }
            elevation = dp(8).toFloat() }
        when (flow.phase) {
            CarbFlow.Phase.CAMERA -> camera(box)
            CarbFlow.Phase.LOOKING -> { title(box, t("Recognising the meal", "Mahlzeit wird erkannt")); status = text(words(flow.message), 15f, quiet).also(box::addView); buttons(box, plain(t("Cancel", "Abbrechen")) { cancel() }) }
            CarbFlow.Phase.RESULT -> result(box)
            CarbFlow.Phase.FAILED -> failed(box)
            CarbFlow.Phase.OFF -> return
        }
        val outer = FrameLayout(s).apply { setPadding(dp(8), dp(8), dp(8), dp(12)); addView(box) }
        try { wm.addView(outer, params()); window = outer } catch (_: RuntimeException) { flow.cancel(); drop() }
        if (flow.phase == CarbFlow.Phase.CAMERA) camera?.open()
    }

    private fun allowed() = s.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
    private fun camera(box: LinearLayout) {
        if (!allowed()) {
            title(box, t("Gluco may not use the camera yet", "Gluco darf die Kamera noch nicht benutzen"))
            box.addView(text(t("Android asks for it on its own page, so CamAPS may close this entry once. After that it stays open.", "Android fragt auf einer eigenen Seite danach, deshalb schließt CamAPS diese Eingabe vielleicht einmal. Danach bleibt sie offen."), 15f, quiet))
            box.addView(primary(t("Allow the camera", "Kamera erlauben")) { cancel(); s.startActivity(Intent(s, CarbsActivity::class.java).putExtra("allow", true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) })
            buttons(box, plain(t("Cancel", "Abbrechen")) { cancel() }); return
        }
        val view = TextureView(s)
        box.addView(FrameLayout(s).apply { addView(view, FrameLayout.LayoutParams(-1, -1)); clipToOutline = true
            outlineProvider = object : ViewOutlineProvider() { override fun getOutline(v: View, o: Outline) = o.setRoundRect(0, 0, v.width, v.height, dp(10).toFloat()) }
            layoutParams = LinearLayout.LayoutParams(-1, (s.resources.displayMetrics.heightPixels * 0.34).toInt()) })
        val turn = flow.turn
        lateinit var take: TextView
        take = primary(t("Take photo", "Foto machen")) {
            take.isEnabled = false; take.alpha = .5f
            camera?.shoot { jpeg, by -> camera = null
                Thread { val p = try { CarbImage.of(jpeg, by) } catch (e: Throwable) { null }
                    main.post { if (turn == flow.turn) { if (p == null) fail(turn, "The photo didn't work") else { photo = p; ask() } } } }.start() }
        }
        take.isEnabled = false; take.alpha = .5f
        box.addView(take)
        buttons(box, plain(t("Cancel", "Abbrechen")) { cancel() })
        camera = CarbCamera(s, view, { take.isEnabled = true; take.alpha = 1f }) { why -> fail(turn, why) }
    }

    private fun result(box: LinearLayout) {
        val r = result ?: return
        title(box, t("Estimate from the photo", "Schätzung vom Foto"))
        val total = text("", 20f, fg, true)
        val use = primary("") { use() }
        fun refresh() {
            flow.grams = (r.items.sumOf { it.carbs } + extra).coerceIn(0, 500)
            total.text = t("Total ${flow.grams} g", "Zusammen ${flow.grams} g"); use.text = t("Use ${flow.grams} g", "${flow.grams} g übernehmen")
            use.isEnabled = flow.grams >= 1; use.alpha = if (use.isEnabled) 1f else .5f; changed()
        }
        val list = LinearLayout(s).apply { orientation = LinearLayout.VERTICAL }
        for (i in r.items) {
            val g = text("${i.carbs} g", 17f, fg).apply { gravity = Gravity.CENTER; minWidth = dp(58) }
            list.addView(line(text(i.food, 17f, fg), text(t("about ${i.grams} g of it", "etwa ${i.grams} g davon"), 14f, quiet), g, i.food) { d -> i.carbs = (i.carbs + d * 5).coerceIn(0, 500); g.text = "${i.carbs} g"; refresh() })
        }
        if (r.notes.isNotEmpty()) list.addView(text(r.notes, 14f, quiet))
        // more ways, one level down: another photo, a hint, another AI
        val more = LinearLayout(s).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE }
        val hint = EditText(s).apply { hint = t("Tell the AI more, e.g. diet cola", "Mehr dazu sagen, z. B. Cola light"); textSize = 16f; setTextColor(fg); setHintTextColor(quiet); isFocusableInTouchMode = true
            setOnTouchListener { _, e -> if (e.action == android.view.MotionEvent.ACTION_DOWN) focus(true); false } }
        more.addView(hint)
        fun note() = hint.text.toString().trim()
        more.addView(plain(t("Ask again", "Noch einmal fragen")) { ask(note()) })
        if (!r.by.startsWith("Gemini") && Carbs.hasGemini(s)) more.addView(plain(t("Ask Gemini", "Gemini fragen")) { ask(note(), "gemini") })
        if (!r.by.startsWith("Claude") && Carbs.hasClaude(s)) more.addView(plain(t("Ask Claude", "Claude fragen")) { ask(note(), "claude") })
        if (!r.by.startsWith("PC") && Carbs.hasPc(s)) more.addView(plain(t("Ask your PC", "Deinen PC fragen")) { ask(note(), "pc") })
        more.addView(plain(t("New photo", "Neues Foto")) { drop(); flow.cancel(); start() })
        list.addView(plain(t("More", "Mehr")) { more.visibility = if (more.visibility == View.GONE) View.VISIBLE else View.GONE }); list.addView(more)
        box.addView(object : ScrollView(s) { override fun onMeasure(w: Int, h: Int) = super.onMeasure(w, MeasureSpec.makeMeasureSpec((s.resources.displayMetrics.heightPixels * (if (writing) 0.18 else 0.30)).toInt(), MeasureSpec.AT_MOST)) }.apply { addView(list) })
        box.addView(line(total, null, null, t("total", "Summe")) { d -> extra += d; if (r.items.sumOf { it.carbs } + extra < 0) extra = -r.items.sumOf { it.carbs }; refresh() })
        box.addView(text(t("Only an estimate by ${r.by}. Check the grams in CamAPS before it gives insulin.", "Nur eine Schätzung von ${r.by}. Prüfe die Gramm in CamAPS, bevor es Insulin abgibt."), 14f, warn))
        box.addView(use); buttons(box, plain(t("Cancel", "Abbrechen")) { cancel() })
        refresh()
    }

    private fun failed(box: LinearLayout) {
        title(box, t("No estimate", "Keine Schätzung"))
        box.addView(text(words(flow.message).ifEmpty { t("Something went wrong", "Etwas ist schiefgegangen") }, 15f, fg).apply { maxLines = 6 })
        box.addView(text(t("Type the grams in CamAPS yourself, or try again.", "Gib die Gramm selbst in CamAPS ein oder versuche es noch einmal."), 15f, quiet))
        if (photo != null) { box.addView(primary(t("Try again", "Noch einmal")) { ask() }); buttons(box, plain(t("New photo", "Neues Foto")) { drop(); flow.cancel(); start() }, plain(t("Cancel", "Abbrechen")) { cancel() }) }
        else { box.addView(primary(t("Try again", "Noch einmal")) { drop(); flow.cancel(); start() })
            buttons(box, plain(t("Camera app (leaves CamAPS)", "Kamera-App (verlässt CamAPS)")) { cancel(); s.startActivity(Intent(s, CarbsActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }, plain(t("Cancel", "Abbrechen")) { cancel() }) }
    }
    // the keyboard for the hint: only then does the window take the focus; CamAPS stays open under it
    private var writing = false            // the keyboard takes half the screen: the list of foods gets shorter then
    private fun focus(on: Boolean) { if (on == writing) return; writing = on; window?.let { try { wm.updateViewLayout(it, params(on)) } catch (_: RuntimeException) {} } }

    // ---- building blocks (Design/RULES.md) ----
    private fun text(x: String, size: Float, color: Int, bold: Boolean = false) = TextView(s).apply { text = x; textSize = size; setTextColor(color)
        if (bold) typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL); setPadding(0, dp(3), 0, dp(3)) }
    private fun title(box: LinearLayout, x: String) = box.addView(text(x, 20f, fg, true))
    private fun primary(x: String, go: () -> Unit) = TextView(s).apply { text = x; textSize = 17f; gravity = Gravity.CENTER; setTextColor(Color.WHITE); typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        val shape = GradientDrawable().apply { cornerRadius = dp(13).toFloat(); setColor(if (dark) 0xFF0A6FE0.toInt() else 0xFF0066D6.toInt()) }
        background = RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), shape, null); role(); setOnClickListener { go() }
        minHeight = dp(50); layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(10) } }
    private fun plain(x: String, go: () -> Unit) = TextView(s).apply { text = x; textSize = 17f; gravity = Gravity.CENTER; setTextColor(link); minHeight = dp(46); setPadding(dp(8), dp(4), dp(8), dp(4)); role(); setOnClickListener { go() } }
    private fun buttons(box: LinearLayout, vararg b: View) = box.addView(LinearLayout(s).apply { for (v in b) addView(v, LinearLayout.LayoutParams(0, -2, 1f)) })
    private fun View.role() { accessibilityDelegate = object : View.AccessibilityDelegate() {
        override fun onInitializeAccessibilityNodeInfo(v: View, i: android.view.accessibility.AccessibilityNodeInfo) { super.onInitializeAccessibilityNodeInfo(v, i); i.className = "android.widget.Button" } } }
    private fun line(name: View, below: View?, value: View?, what: String, step: (Int) -> Unit) = LinearLayout(s).apply {
        gravity = Gravity.CENTER_VERTICAL; minimumHeight = dp(52)
        addView(LinearLayout(s).apply { orientation = LinearLayout.VERTICAL; addView(name); below?.let(::addView) }, LinearLayout.LayoutParams(0, -2, 1f))
        fun knob(x: String, d: Int, says: String) = TextView(s).apply { text = x; textSize = 22f; gravity = Gravity.CENTER; setTextColor(link); contentDescription = "$says $what"; role()
            background = RippleDrawable(ColorStateList.valueOf(0x33808080), GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(soft) }, null); setOnClickListener { step(d) }
            layoutParams = LinearLayout.LayoutParams(dp(44), dp(44)) }
        addView(knob("−", -1, t("less", "weniger"))); value?.let(::addView) ?: addView(View(s), LinearLayout.LayoutParams(dp(12), 1)); addView(knob("+", 1, t("more", "mehr")))
    }
}
