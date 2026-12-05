package io.github.albatrossassistent.app

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

// Reads the glucose value from CamAPS FX's notifications (its apps are com.camdiab.*), for the diabetes alarm (Glucose.kt).
// Android only lets it in after "Notification access" is switched on for Albatross. Every other app's notifications are ignored:
// they aren't read, kept or sent anywhere.
class GlucoseListener : NotificationListenerService() {
    companion object {
        fun allowed(c: Context): Boolean {
            val on = Settings.Secure.getString(c.contentResolver, "enabled_notification_listeners") ?: return false
            return on.split(":").any { ComponentName.unflattenFromString(it)?.packageName == c.packageName }
        }
        private val UNIT = Regex("(\\d{1,3}(?:[.,]\\d)?)\\s*(mg\\s*/\\s*dl|mmol\\s*/\\s*l)", RegexOption.IGNORE_CASE)
        private val BARE = Regex("(?<![\\d.,:])(\\d{2,3})(?![\\d.,:%])")
        // "182 mg/dL ↗", "10,1 mmol/L", or a bare number in the title; mmol/L is turned into mg/dL
        fun parse(texts: List<String>): Int? {
            for (t in texts) UNIT.find(t)?.let { m ->
                val n = m.groupValues[1].replace(',', '.').toDoubleOrNull() ?: return@let
                return if (m.groupValues[2].lowercase().startsWith("mmol")) Math.round(n * 18.016).toInt() else n.toInt()
            }
            texts.firstOrNull()?.let { t -> BARE.find(t)?.groupValues?.get(1)?.toIntOrNull()?.let { if (it in 39..450) return it } }
            return null
        }
    }

    override fun onListenerConnected() {
        try { activeNotifications?.forEach { look(it) } } catch (_: Exception) {}
    }
    override fun onNotificationPosted(sbn: StatusBarNotification) = look(sbn)

    private fun look(sbn: StatusBarNotification) {
        if (!sbn.packageName.startsWith("com.camdiab")) return
        val x = sbn.notification?.extras ?: return
        val texts = listOf(Notification.EXTRA_TITLE, Notification.EXTRA_TEXT, Notification.EXTRA_BIG_TEXT, Notification.EXTRA_SUB_TEXT, Notification.EXTRA_INFO_TEXT)
            .mapNotNull { x.getCharSequence(it)?.toString()?.trim() }.filter { it.isNotEmpty() }
        if (texts.isEmpty()) return
        val raw = texts.joinToString(" · ")
        val v = parse(texts)
        if (v == null) Glucose.unreadable(this, raw) else Glucose.reading(this, v, raw)
    }
}
