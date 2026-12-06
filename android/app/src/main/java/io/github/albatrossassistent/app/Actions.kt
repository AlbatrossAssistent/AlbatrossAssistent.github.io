package io.github.albatrossassistent.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject

// The phone steps of a shortcut (Shortcuts → Do → "Phone: …"): a notification, a list from Notes, ring mode, Do not disturb,
// media volume, brightness. A step Android doesn't allow yet says so in a notification instead.
object Actions {
    private const val CH = "albatross"

    fun run(c: Context, rule: JSONObject, lists: JSONArray) {
        val steps = rule.optJSONArray("steps") ?: return
        val name = rule.optString("name", "Albatross")
        for (i in 0 until steps.length()) {
            val s = steps.getJSONObject(i); val a = s.optString("a")
            try {
                when (s.optString("k")) {
                    "pnotify" -> notify(c, name, a, 100 + i + rule.optString("id").hashCode() % 1000)
                    "plist" -> showList(c, name, a, lists)
                    "pshop" -> openFull(c, name, a, lists)
                    "pring" -> ring(c, a)
                    "pdnd" -> dnd(c, a != "off")
                    "pvol" -> { val am = c.getSystemService(AudioManager::class.java); val mx = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC); am.setStreamVolume(AudioManager.STREAM_MUSIC, (pct(a) * mx + 50) / 100, 0) }
                    "pbright" -> bright(c, pct(a))
                }
            } catch (e: Exception) { notify(c, name, "Couldn't do a step: " + (e.message ?: "not allowed"), 900 + i) }
        }
    }
    private fun pct(a: String) = (a.replace("%", "").trim().toDoubleOrNull() ?: 0.0).toInt().coerceIn(0, 100)

    private fun channel(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CH) == null) nm.createNotificationChannel(NotificationChannel(CH, "Albatross", NotificationManager.IMPORTANCE_HIGH).apply { description = "Shortcuts: places, lists, reminders" })
    }
    private fun openApp(c: Context, url: String = MainActivity.SITE) = PendingIntent.getActivity(c, url.hashCode(), Intent(c, MainActivity::class.java).putExtra("url", url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    private fun canNotify(c: Context) = Build.VERSION.SDK_INT < 33 || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun notify(c: Context, title: String, text: String, id: Int) {
        if (!canNotify(c)) return
        channel(c)
        val n = NotificationCompat.Builder(c, CH).setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text)).setAutoCancel(true).setContentIntent(openApp(c)).build()
        try { NotificationManagerCompat.from(c).notify(id, n) } catch (_: SecurityException) {}
    }

    // a list from Notes: what isn't ticked off yet (a shopping list grouped by where it is in the shop); tapping it opens the list
    // full screen (on plain blue, to tick things off in the shop), "In Notes" opens Notes
    private fun showList(c: Context, title: String, id: String, lists: JSONArray) {
        var list: JSONObject? = null
        for (i in 0 until lists.length()) if (lists.getJSONObject(i).optString("id") == id) list = lists.getJSONObject(i)
        if (list == null) return notify(c, title, "The list isn't on this phone yet: open Albatross once.", id.hashCode())
        val items = list.optJSONArray("items") ?: JSONArray()
        val open = (0 until items.length()).map { items.getJSONObject(it) }.filter { !it.optBoolean("done") }
        val lines = mutableListOf<String>(); var aisle = ""
        for (it in open) { val a = it.optString("aisle"); if (a.isNotEmpty() && a != aisle) { aisle = a; lines.add("— $a —") }; lines.add("• " + it.optString("t")) }
        val head = list.optString("title", "List")
        if (!canNotify(c)) return
        channel(c)
        val style = NotificationCompat.InboxStyle().setBigContentTitle(head)
        lines.take(40).forEach { style.addLine(it) }
        if (lines.isEmpty()) style.addLine("Nothing left on it.")
        val n = NotificationCompat.Builder(c, CH).setSmallIcon(R.drawable.ic_stat).setContentTitle(head)
            .setContentText(if (open.isEmpty()) "Nothing left on it" else "${open.size} thing${if (open.size == 1) "" else "s"}: " + open.take(4).joinToString(", ") { it.optString("t") })
            .setSubText(title).setStyle(style).setAutoCancel(true).setContentIntent(openApp(c, MainActivity.SITE + "#list/" + id))
            .addAction(0, "Full screen", openApp(c, MainActivity.SITE + "#list/" + id)).addAction(0, "In Notes", openApp(c, MainActivity.SITE + "#notes")).build()
        try { NotificationManagerCompat.from(c).notify(id.hashCode(), n) } catch (_: SecurityException) {}
    }

    // a list full screen (Shortcuts → "Phone: open a list full screen"): the app opens on it when the screen is off or locked (a
    // full-screen notification, like an alarm clock); while the phone is in use Android shows it at the top, one tap opens it
    private fun openFull(c: Context, title: String, id: String, lists: JSONArray) {
        if (!canNotify(c)) return
        var head = "Your list"
        for (i in 0 until lists.length()) if (lists.getJSONObject(i).optString("id") == id) head = lists.getJSONObject(i).optString("title", head)
        val nm = c.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel("lists_full") == null) nm.createNotificationChannel(NotificationChannel("lists_full", "Lists full screen", NotificationManager.IMPORTANCE_HIGH).apply { description = "Shortcuts that open a list full screen" })
        val open = openApp(c, MainActivity.SITE + "#list/" + id)
        val n = NotificationCompat.Builder(c, "lists_full").setSmallIcon(R.drawable.ic_stat).setContentTitle(head).setContentText("Tap to open it full screen").setSubText(title)
            .setPriority(NotificationCompat.PRIORITY_HIGH).setCategory(NotificationCompat.CATEGORY_REMINDER).setAutoCancel(true)
            .setContentIntent(open).setFullScreenIntent(open, true).build()
        try { NotificationManagerCompat.from(c).notify(("full" + id).hashCode(), n) } catch (_: SecurityException) {}
    }

    private fun policy(c: Context) = c.getSystemService(NotificationManager::class.java).isNotificationPolicyAccessGranted
    private fun ring(c: Context, mode: String) {
        val am = c.getSystemService(AudioManager::class.java)
        if (!policy(c) && mode != "normal") throw Exception("allow “Change ring mode and Do not disturb” in Albatross → Shortcuts → This phone")
        am.ringerMode = when (mode) { "silent" -> AudioManager.RINGER_MODE_SILENT; "vibrate" -> AudioManager.RINGER_MODE_VIBRATE; else -> AudioManager.RINGER_MODE_NORMAL }
    }
    private fun dnd(c: Context, on: Boolean) {
        if (!policy(c)) throw Exception("allow “Change ring mode and Do not disturb” in Albatross → Shortcuts → This phone")
        c.getSystemService(NotificationManager::class.java).setInterruptionFilter(if (on) NotificationManager.INTERRUPTION_FILTER_PRIORITY else NotificationManager.INTERRUPTION_FILTER_ALL)
    }
    private fun bright(c: Context, p: Int) {
        if (!Settings.System.canWrite(c)) throw Exception("allow “Change the brightness” in Albatross → Shortcuts → This phone")
        Settings.System.putInt(c.contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL)
        Settings.System.putInt(c.contentResolver, Settings.System.SCREEN_BRIGHTNESS, (p * 255 + 50) / 100)
    }

    // for Shortcuts → This phone
    fun permissions(c: Context): JSONObject {
        val g = { p: String -> c.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED }
        return JSONObject()
            .put("location", g(Manifest.permission.ACCESS_FINE_LOCATION) || g(Manifest.permission.ACCESS_COARSE_LOCATION))
            .put("background", g(Manifest.permission.ACCESS_BACKGROUND_LOCATION))
            .put("notifications", canNotify(c) && NotificationManagerCompat.from(c).areNotificationsEnabled())
            .put("dnd", policy(c))
            .put("settings", Settings.System.canWrite(c))
            .put("battery", c.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(c.packageName))
            .put("notifaccess", GlucoseListener.allowed(c))
            .put("fullscreen", Build.VERSION.SDK_INT < 34 || c.getSystemService(NotificationManager::class.java).canUseFullScreenIntent())
            .put("overlay", Settings.canDrawOverlays(c))
            .put("exact", Glucose.canExact(c))
    }
}
