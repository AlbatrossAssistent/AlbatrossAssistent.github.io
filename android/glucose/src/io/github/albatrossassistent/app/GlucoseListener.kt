package io.github.albatrossassistent.app

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.RemoteViews
import android.widget.TextView

// Reads the glucose value from CamAPS FX's notifications (its apps are com.camdiab.*), for the diabetes alarm (Glucose.kt).
// CamAPS draws its notification with a layout of its own, so the plain notification text often has no number: then the layout is
// opened here (as xDrip+ does) and its texts are read. The unit comes from the text, or else from the app: CamAPS has a mg/dL app
// (….mgdl) and a mmol/L one (….mmoll). Android only lets this in after "Notification access" is switched on for Albatross. Every
// other app's notifications are ignored here. (On a spare phone, Gluco lists them for the patient's own main phone when it asks,
// so they can be closed from there: SpareNotes.kt.)
class GlucoseListener : NotificationListenerService() {
    companion object {
        /** the running listener: a spare phone's Gluco lists and closes notifications through it when the main phone asks (SpareNotes) */
        @Volatile var instance: GlucoseListener? = null
        fun allowed(c: Context): Boolean {
            val on = Settings.Secure.getString(c.contentResolver, "enabled_notification_listeners") ?: return false
            return on.split(":").any { ComponentName.unflattenFromString(it)?.packageName == c.packageName }
        }
        // Android sometimes doesn't reconnect a listener after an app update: ask it to
        fun rebind(c: Context) {
            if (Build.VERSION.SDK_INT >= 24 && allowed(c)) try { requestRebind(ComponentName(c, GlucoseListener::class.java)) } catch (_: Exception) {}
        }
        fun isCamaps(pkg: String) = pkg.startsWith("com.camdiab") || pkg.contains("camaps", ignoreCase = true)

        private val UNIT = Regex("(\\d{1,3}(?:[.,]\\d)?)\\s*(mg\\s*/\\s*dl|mmol\\s*/\\s*l)", RegexOption.IGNORE_CASE)
        private val ONLY_INT = Regex("^\\s*(\\d{2,3})\\s*[↑↓→↗↘⇈⇊⬆⬇➚➘]*\\s*$")
        private val ONLY_DEC = Regex("^\\s*(\\d{1,2}[.,]\\d)\\s*[↑↓→↗↘⇈⇊⬆⬇➚➘]*\\s*$")
        private val BARE_INT = Regex("(?<![\\d.,:])(\\d{2,3})(?![\\d.,:%])")
        // CamAPS' "insulin given" note: a word for insulin or bolus, and an amount in units (U, IE, E, units, Einheiten…)
        private val INSULIN_WORD = Regex("insulin|bolus", RegexOption.IGNORE_CASE)

        // the glucose in mg/dL from a notification's texts; mmol says the app's unit when the texts don't
        fun parse(texts: List<String>, mmol: Boolean, allowEmbeddedNumber: Boolean = true): Int? {
            for (t in texts) UNIT.find(t)?.let { m ->
                val n = m.groupValues[1].replace(',', '.').toDoubleOrNull() ?: return@let
                return if (m.groupValues[2].lowercase().startsWith("mmol")) Math.round(n * 18.016).toInt() else n.toInt()
            }
            val anyMmol = mmol || texts.any { it.contains("mmol", true) }
            // a text that is only the number (and maybe a trend arrow): that's how CamAPS shows it
            if (anyMmol) {
                for (t in texts) ONLY_DEC.find(t)?.let { m -> m.groupValues[1].replace(',', '.').toDoubleOrNull()?.let { v -> if (v in 2.0..33.3) return Math.round(v * 18.016).toInt() } }
            } else {
                for (t in texts) ONLY_INT.find(t)?.groupValues?.get(1)?.toIntOrNull()?.let { if (it in 39..450) return it }
                if (allowEmbeddedNumber) texts.firstOrNull()?.let { t -> BARE_INT.find(t)?.groupValues?.get(1)?.toIntOrNull()?.let { if (it in 39..450) return it } }
            }
            return null
        }
    }

    override fun onListenerConnected() {
        instance = this
        Glucose.prefs(this).edit().putLong("connectedAt", System.currentTimeMillis()).apply()
        try { activeNotifications?.forEach { look(it) } } catch (_: Exception) {}
    }
    override fun onListenerDisconnected() { if (instance === this) instance = null }
    override fun onNotificationPosted(sbn: StatusBarNotification) = look(sbn)

    private fun look(sbn: StatusBarNotification) {
        if (!isCamaps(sbn.packageName)) { if (sbn.isOngoing && sbn.packageName != packageName) Glucose.otherApp(this, sbn.packageName); return }
        val n = sbn.notification ?: return
        val x = n.extras
        val texts = mutableListOf<String>()
        if (x != null) listOf(Notification.EXTRA_TITLE, Notification.EXTRA_TEXT, Notification.EXTRA_BIG_TEXT, Notification.EXTRA_SUB_TEXT, Notification.EXTRA_INFO_TEXT)
            .mapNotNull { x.getCharSequence(it)?.toString()?.trim() }.filter { it.isNotEmpty() }.forEach { texts.add(it) }
        n.tickerText?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { texts.add(it) }
        @Suppress("DEPRECATION")
        val layoutTexts by lazy { listOfNotNull(n.contentView, n.bigContentView).distinct().flatMap { viewTexts(it) } }
        @Suppress("DEPRECATION")
        val allLayoutTexts by lazy { (layoutTexts + n.headsUpContentView?.let { viewTexts(it) }.orEmpty()).distinct() }
        val observed = GlucoseHost.observeNotification(this, sbn.packageName, sbn.postTime) {
            val lines = x?.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.map { it.toString() }.orEmpty()
            val title = x?.getCharSequence(Notification.EXTRA_TITLE)
            val body = x?.getCharSequence(Notification.EXTRA_TEXT)
            val titledValue = if (title != null && body != null) listOf("$title $body") else emptyList()
            (texts + lines + titledValue + allLayoutTexts).distinct()
        }
        val mmol = sbn.packageName.contains("mmol", true)
        // a note that can be swiped away and talks about insulin: a dose, never read as a glucose value. (The ongoing glucose
        // notification is never taken for a dose, even if it mentions insulin, so the alarm keeps its readings.)
        if (!sbn.isOngoing) {
            val all = (texts + layoutTexts).distinct()
            val dose = observed["bolusDelivered"] ?: DeliveredBolus.read(all)
            dose?.let { u ->
                val now = System.currentTimeMillis()
                val at = n.`when`.takeIf { it > 0 && now - it in 0..6 * 3600_000L } ?: sbn.postTime
                if (now - at !in 0L until 24 * 3600_000L) return
                Glucose.seen(this, sbn.packageName, "Insulin $u U · " + all.joinToString(" · "), null)
                Glucose.insulin(this, u, at); return
            }
            // A carb amount or active insulin snapshot may contain a number in the glucose range.
            if ((observed.isNotEmpty() || all.any { INSULIN_WORD.containsMatchIn(it) }) && all.none { UNIT.containsMatchIn(it) }) return
        }
        var v = parse(texts, mmol, allowEmbeddedNumber = observed.isEmpty())
        var fromViews = emptyList<String>()
        if (v == null) {
            // CamAPS' own layout: open it and read its texts
            fromViews = allLayoutTexts
            v = parse(fromViews, mmol, allowEmbeddedNumber = observed.isEmpty())
        }
        val raw = (texts + fromViews).distinct().joinToString(" · ").ifEmpty { "(no text)" }
        Glucose.seen(this, sbn.packageName, raw, v)
        if (v == null) Glucose.unreadable(this, raw) else Glucose.reading(this, v, raw)
    }

    private fun viewTexts(rv: RemoteViews): List<String> = try {
        val root = rv.apply(applicationContext, FrameLayout(applicationContext))
        val out = mutableListOf<String>()
        fun walk(v: View) {
            if (v is TextView) v.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { out.add(it) }
            if (v is ViewGroup) {
                for (i in 0 until v.childCount) walk(v.getChildAt(i))
                if (v.childCount in 2..3) {
                    val parts = (0 until v.childCount).mapNotNull { (v.getChildAt(it) as? TextView)?.text?.toString()?.trim() }
                    if (parts.size == v.childCount) {
                        val line = parts.joinToString(" ")
                        if (DeliveredBolus.read(listOf(line)) != null) out.add(line)
                    }
                }
            }
        }
        walk(root); out
    } catch (_: Exception) { emptyList() }
}
