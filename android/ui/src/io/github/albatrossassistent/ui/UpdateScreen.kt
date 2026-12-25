package io.github.albatrossassistent.ui

import android.app.Activity
import android.app.Dialog
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import java.util.Locale

// The "update available" screen of Albatross, Moonbase Ski and Moonbase Shortcuts: full screen, shown when the app is open and a
// newer version is out. The app's own updater does the work; Android's "install?" window and Play Protect still come after it.
object UpdateScreen {
    // what the app's updater is doing: busy while it downloads or installs; progress 0..100, -1 when unknown
    class State(val busy: Boolean, val progress: Int, val note: String)

    private const val DAY = 24 * 3600_000L
    private var open: Dialog? = null

    private fun prefs(c: Context) = c.getSharedPreferences("updatescreen", Context.MODE_PRIVATE)
    // "Later" hides this version for a day
    private fun put(c: Context, version: String) = prefs(c).edit().putString("later", version).putLong("at", System.currentTimeMillis()).apply()
    private fun putOff(c: Context, version: String) =
        prefs(c).getString("later", "") == version && System.currentTimeMillis() - prefs(c).getLong("at", 0) < DAY

    fun show(a: Activity, current: String, latest: String, important: Boolean = false, now: Boolean = false,
             state: () -> State, update: () -> Unit, skip: (() -> Unit)? = null) {
        if (a.isFinishing || a.isDestroyed || open?.isShowing == true) return
        if (!now && !important && putOff(a, latest)) return
        val de = Locale.getDefault().language == "de"
        fun t(en: String, german: String) = if (de) german else en
        val dp = a.resources.displayMetrics.density
        fun px(v: Int) = (v * dp).toInt()
        fun text(s: String, size: Float, color: Int, bold: Boolean = false) = TextView(a).apply {
            text = s; textSize = size; setTextColor(color); gravity = Gravity.CENTER
            if (bold) typeface = android.graphics.Typeface.DEFAULT_BOLD
        }
        fun button(s: String, fill: Int, color: Int) = Button(a).apply {
            text = s; isAllCaps = false; textSize = 16f; setTextColor(color); stateListAnimator = null
            background = GradientDrawable().apply { setColor(fill); cornerRadius = 28 * dp }
        }
        fun LinearLayout.add(v: View, width: Int = MATCH_PARENT, height: Int = WRAP_CONTENT, top: Int = 0) =
            addView(v, LinearLayout.LayoutParams(width, height).apply { topMargin = px(top); gravity = Gravity.CENTER_HORIZONTAL })

        val name = a.applicationInfo.loadLabel(a.packageManager).toString()
        val bar = ProgressBar(a, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100; visibility = View.INVISIBLE
            progressTintList = ColorStateList.valueOf(Color.WHITE); indeterminateTintList = ColorStateList.valueOf(Color.WHITE)
        }
        val status = text("", 14f, 0xFFB8B8C0.toInt())
        val go = button(t("Update now", "Jetzt aktualisieren"), Color.WHITE, Color.BLACK)
        val later = button(t("Later", "Später"), 0xFF1E1E24.toInt(), Color.WHITE)
        val page = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(px(32), px(48), px(32), px(32)) }
        page.add(ImageView(a).apply { setImageDrawable(a.applicationInfo.loadIcon(a.packageManager)) }, px(96), px(96))
        page.add(text(if (important) t("Important update", "Wichtiges Update") else t("Update available", "Update verfügbar"), 26f, Color.WHITE, true), top = 24)
        page.add(text("$name $latest", 17f, Color.WHITE), top = 10)
        page.add(text(t("You have $current", "Du hast $current"), 14f, 0xFFB8B8C0.toInt()), top = 4)
        if (important) page.add(text(t("Please install this one: it changes how the app keeps you safe.",
            "Bitte installiere dieses Update: Es ändert, wie die App dich schützt."), 15f, Color.WHITE), top = 16)
        page.add(bar, height = px(8), top = 32)
        page.add(status, top = 10)
        page.add(go, height = px(56), top = 16)
        page.add(later, height = px(56), top = 10)

        val d = Dialog(a, android.R.style.Theme_Material_NoActionBar)
        if (skip != null && !important) page.add(text(t("Skip this version", "Diese Version überspringen"), 14f, 0xFFB8B8C0.toInt()).apply {
            setPadding(0, px(14), 0, px(14)); setOnClickListener { skip(); d.dismiss() }
        }, top = 6)
        d.setContentView(ScrollView(a).apply { isFillViewport = true; setBackgroundColor(0xFF0B0B0F.toInt()); addView(page) })
        d.window?.setLayout(MATCH_PARENT, MATCH_PARENT)

        val ui = Handler(Looper.getMainLooper())
        val watch = object : Runnable {
            override fun run() {
                if (!d.isShowing) return
                val s = state()
                bar.visibility = if (s.busy) View.VISIBLE else View.INVISIBLE
                bar.isIndeterminate = s.busy && s.progress < 0
                if (s.progress >= 0) bar.progress = s.progress
                status.text = s.note.ifEmpty { if (!s.busy) "" else if (s.progress in 0..99) t("Downloading… ${s.progress} %", "Lädt… ${s.progress} %") else t("Installing…", "Wird installiert…") }
                go.isEnabled = !s.busy; go.alpha = if (s.busy) 0.5f else 1f
                ui.postDelayed(this, 400)
            }
        }
        fun start() { update(); ui.removeCallbacks(watch); ui.postDelayed(watch, 100) }
        go.setOnClickListener { start() }
        later.setOnClickListener { put(a, latest); d.dismiss() }
        d.setOnCancelListener { put(a, latest) }
        d.setOnDismissListener { ui.removeCallbacks(watch); if (open === d) open = null }
        open = d
        try { d.show() } catch (_: Exception) { open = null; return }
        if (now) start() else ui.post(watch)
    }
}
