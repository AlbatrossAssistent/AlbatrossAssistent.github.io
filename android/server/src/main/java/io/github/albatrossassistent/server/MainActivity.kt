package io.github.albatrossassistent.server

import android.Manifest
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import java.text.DateFormat
import java.util.Date

/** The one screen: what the server is doing, the DuckDNS name and token, and the setup steps. */
class MainActivity : Activity() {
    private val ui = Handler(Looper.getMainLooper())
    private lateinit var state: TextView
    private lateinit var log: TextView
    private val tick = object : Runnable { override fun run() { show(); ui.postDelayed(this, 2000) } }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        val p = ServerService.prefs(this)
        val dp = resources.displayMetrics.density
        fun text(s: String, size: Float = 15f, bold: Boolean = false, color: Int = Color.rgb(220, 226, 235)) = TextView(this).apply {
            text = s; textSize = size; setTextColor(color); if (bold) typeface = Typeface.DEFAULT_BOLD; setPadding(0, (6 * dp).toInt(), 0, (6 * dp).toInt())
        }
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding((20 * dp).toInt(), (28 * dp).toInt(), (20 * dp).toInt(), (28 * dp).toInt()) }
        col.addView(text("Moonbase Server", 24f, true))
        col.addView(text("This phone passes your Moonbase connections between your PC and your devices over your home internet, instead of the server on the internet. When it can't be reached, everything goes the old way by itself.", 14f, color = Color.rgb(160, 170, 185)))

        val on = Switch(this).apply { text = "Server on"; isChecked = p.getBoolean("on", true); setTextColor(Color.WHITE); textSize = 16f }
        on.setOnCheckedChangeListener { _, v ->
            p.edit().putBoolean("on", v).apply()
            if (v) ServerService.start(this) else stopService(Intent(this, ServerService::class.java))
        }
        col.addView(on)
        state = text("", 15f); col.addView(state)

        col.addView(text("Address", 18f, true))
        col.addView(text("1. On duckdns.org sign in and add a name (e.g. mymoonbase). Copy the token shown at the top.\n" +
            "2. In the FRITZ!Box: Internet → Freigaben → Portfreigaben → this phone → Neue Freigabe → Portfreigabe, Andere Anwendung, " +
            "Protokoll TCP, Port 48630, only IPv6 (\"IPv6\" ticked, IPv4 not needed).\n" +
            "3. Enter the name and the token here and press the button.", 14f, color = Color.rgb(160, 170, 185)))
        val name = EditText(this).apply { hint = "DuckDNS name (mymoonbase)"; setText(p.getString("duck", "")); setSingleLine(); setTextColor(Color.WHITE); setHintTextColor(Color.GRAY) }
        val token = EditText(this).apply {
            hint = "DuckDNS token"; setText(p.getString("token", "")); setSingleLine(); setTextColor(Color.WHITE); setHintTextColor(Color.GRAY)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        col.addView(name); col.addView(token)
        col.addView(text("Pressing it asks Let's Encrypt for a free certificate for the name, and with that you accept Let's Encrypt's subscriber agreement (letsencrypt.org/repository).", 12f, color = Color.rgb(140, 150, 165)))
        col.addView(Button(this).apply {
            text = "Save and get the certificate"
            setOnClickListener {
                val n = Duck.sub(name.text.toString()); val t = token.text.toString().trim()
                if (n.isEmpty() || t.length < 20) { Toast.makeText(this@MainActivity, "Enter the DuckDNS name and its token", Toast.LENGTH_LONG).show(); return@setOnClickListener }
                p.edit().putString("duck", n).putString("token", t).putBoolean("on", true).apply()
                on.isChecked = true
                ServerService.start(this@MainActivity)
                ui.postDelayed({ ServerService.instance?.reconfigure() }, 800)
                Toast.makeText(this@MainActivity, "Getting the certificate, this takes 1–5 minutes", Toast.LENGTH_LONG).show()
            }
        })
        col.addView(Button(this).apply {
            text = "Keep running in the background"
            setOnClickListener {
                val pm = getSystemService(PowerManager::class.java)
                if (pm.isIgnoringBatteryOptimizations(packageName)) Toast.makeText(this@MainActivity, "Already allowed", Toast.LENGTH_SHORT).show()
                else runCatching { startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))) }
            }
        })
        col.addView(text("Log", 18f, true))
        log = text("", 12f, color = Color.rgb(150, 160, 175)).apply { typeface = Typeface.MONOSPACE }
        col.addView(log)
        setContentView(ScrollView(this).apply { setBackgroundColor(Color.rgb(17, 22, 30)); addView(col) })
        ServerService.start(this)
    }

    override fun onResume() { super.onResume(); ui.post(tick) }
    override fun onPause() { ui.removeCallbacks(tick); super.onPause() }

    private fun show() {
        val s = ServerService.instance
        val sb = StringBuilder()
        if (s == null) sb.append("Off")
        else {
            sb.append(s.status)
            if (s.url().isNotEmpty()) sb.append("\n").append(s.url())
            sb.append("\nIPv6: ").append(ServerService.ipv6(this) ?: "none on Wi-Fi").append("\nWi-Fi: ").append(ServerService.ipv4(this) ?: "not connected")
            if (s.certUntil > 0) sb.append("\nCertificate until ").append(DateFormat.getDateInstance().format(Date(s.certUntil))).append(" (renews itself)")
            val pcs = s.hub.pcs()
            sb.append("\nPCs: ").append(if (pcs.isEmpty()) "none connected yet" else pcs.joinToString(", "))
            sb.append("\nRequests: ").append(s.hub.requests.get()).append(" · ").append(mb(s.hub.bytesIn.get() + s.hub.bytesOut.get())).append(" passed")
            val pm = getSystemService(PowerManager::class.java)
            if (!pm.isIgnoringBatteryOptimizations(packageName)) sb.append("\n⚠ Battery saving may pause it: press \"Keep running in the background\"")
        }
        state.text = sb
        log.text = synchronized(ServerService.logLines) { ServerService.logLines.joinToString("\n") }
    }
    private fun mb(b: Long) = if (b < 1_000_000) "${b / 1000} KB" else String.format("%.1f MB", b / 1e6)
}

/**
 * Gluco's spare phone care asks: does the server run? With "start" it is started, unless it was switched off or never set up here.
 * Answers 1 runs, 2 not wanted, 3 starting, 4 Android didn't allow it, 5 doesn't run.
 */
class CareReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val s = ServerService.instance
        val r = when {
            !ServerService.prefs(c).getBoolean("on", true) || !ServerService.ready(c) -> 2
            // Gluco protects this phone's battery: paused until it asks for a start again (or the phone restarts)
            i.getBooleanExtra("rest", false) -> { if (s != null) c.stopService(Intent(c, ServerService::class.java)); 6 }
            s?.listening == true -> 1
            !i.getBooleanExtra("start", false) -> 5
            else -> try { if (s != null) Thread { s.listen() }.start() else ServerService.start(c); 3 } catch (_: RuntimeException) { 4 }
        }
        if (isOrderedBroadcast) resultCode = r
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { ServerService.start(c) }
}
