package io.github.albatrossassistent.gluco

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

// Gluco Albatross's only screen: whether it is connected to Albatross, whether the always-on display service is on, and a
// preview. Everything else (size, height, colours) is set in Albatross → Diabetes alarm.
class MainActivity : Activity() {
    private lateinit var box: LinearLayout
    private val dp get() = resources.displayMetrics.density

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding((24 * dp).toInt(), (48 * dp).toInt(), (24 * dp).toInt(), (32 * dp).toInt()) }
        setContentView(ScrollView(this).apply { addView(box); setBackgroundColor(Color.rgb(11, 11, 15)) })
    }
    override fun onResume() { super.onResume(); paint() }

    private fun text(s: String, size: Float, colour: Int = Color.WHITE, bold: Boolean = false, top: Int = 0) = TextView(this).apply {
        text = s; textSize = size; setTextColor(colour); typeface = GlucoAod.font(if (bold) Typeface.BOLD else Typeface.NORMAL)
        setPadding(0, (top * dp).toInt(), 0, 0); setLineSpacing(0f, 1.15f)
    }
    private fun card(vararg views: View) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; setPadding((18 * dp).toInt(), (16 * dp).toInt(), (18 * dp).toInt(), (16 * dp).toInt())
        background = GradientDrawable().apply { cornerRadius = 20 * dp; setColor(Color.rgb(24, 24, 30)) }
        views.forEach { addView(it) }
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = (16 * dp).toInt() }
    }
    private fun button(s: String, primary: Boolean, go: () -> Unit) = Button(this).apply {
        text = s; isAllCaps = false; textSize = 15f; setTextColor(Color.WHITE); typeface = GlucoAod.font(Typeface.BOLD)
        background = GradientDrawable().apply { cornerRadius = 99 * dp; setColor(if (primary) Color.rgb(229, 72, 77) else Color.rgb(44, 44, 52)) }
        setOnClickListener { go() }
        layoutParams = LinearLayout.LayoutParams(-1, (48 * dp).toInt()).apply { topMargin = (12 * dp).toInt() }
    }

    private fun paint() {
        box.removeAllViews()
        val green = Color.rgb(48, 164, 108); val grey = Color.rgb(150, 150, 160)
        box.addView(ImageView(this).apply {
            setImageResource(R.drawable.ic_face)
            background = GradientDrawable().apply { cornerRadius = 22 * dp; setColor(Color.rgb(229, 72, 77)) }
            layoutParams = LinearLayout.LayoutParams((72 * dp).toInt(), (72 * dp).toInt())
        })
        box.addView(text("Gluco Albatross", 28f, bold = true, top = 18))
        box.addView(text("Your glucose on the always-on display.", 15f, grey, top = 4))

        val albatross = try { packageManager.getPackageInfo("io.github.albatrossassistent.app", 0); true } catch (_: Exception) { false }
        val linked = Link.lastLink(this) > 0
        val p = Link.prefs(this)
        val last = if (Link.has(this)) { val m = ((System.currentTimeMillis() - p.getLong("at", 0)) / 60000).coerceAtLeast(0); "Last value ${p.getInt("v", 0)} mg/dL, ${if (m == 0L) "just now" else "$m min ago"}." } else "No value yet."
        box.addView(card(
            text("CONNECTION", 12f, grey, bold = true),
            text(if (!albatross) "Albatross isn't installed" else if (linked) "● Connected to Albatross" else "○ Waiting for Albatross", 18f, if (linked) green else Color.WHITE, bold = true, top = 6),
            text(if (linked) last else "Open Albatross → Diabetes alarm → Big number on the always-on display. It connects by itself.", 14f, grey, top = 4),
            button("Open Albatross", false) { packageManager.getLaunchIntentForPackage("io.github.albatrossassistent.app")?.let { startActivity(it) } }
        ))

        val on = GlucoAod.enabled(this)
        box.addView(card(
            text("ALWAYS-ON DISPLAY", 12f, grey, bold = true),
            text(if (on) "● On" else "○ Off", 18f, if (on) green else Color.WHITE, bold = true, top = 6),
            text(if (on) "Lock the phone to see it. Size, height and colours are set in Albatross." else "Turn it on in Accessibility: Downloaded apps → Gluco Albatross. It only draws the number; it doesn't read the screen. The phone's own always-on display has to be on too.", 14f, grey, top = 4),
            button(if (on) "Accessibility settings" else "Turn on", !on) { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) },
            *(if (on && Link.has(this)) arrayOf<View>(button("Preview for 6 seconds", false) { GlucoAod.preview() }) else arrayOf())
        ))
        GlucoAod.picture(this)?.let { bmp ->
            box.addView(card(text("LOOKS LIKE", 12f, grey, bold = true), ImageView(this).apply {
                setImageBitmap(bmp); setBackgroundColor(Color.BLACK); setPadding(0, (20 * dp).toInt(), 0, (20 * dp).toInt())
                layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = (10 * dp).toInt() }
            }))
        }
        box.addView(text("A backup only, not a medical device. Gluco Albatross is part of Albatross and gets its values only from it.", 12f, grey, top = 20).apply { gravity = Gravity.CENTER })
    }
}
