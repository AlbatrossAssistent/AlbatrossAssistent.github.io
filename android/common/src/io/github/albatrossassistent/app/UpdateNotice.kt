package io.github.albatrossassistent.app

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

// "Update ready" notifications, for Albatross and Albatross Gluco alike: about every 30 minutes while the device is awake
// each app looks at its own version file (version.json or gluco.json) and, once per new version, says so. A tap (or "Update now")
// opens the app and starts the update at once (EXTRA: MainActivity of each app); Android then asks to confirm it. Albatross's "Skip this version" and "check automatically: off" are respected.
object UpdateNotice {
    private const val BASE = "https://github.com/AlbatrossAssistent/AlbatrossAssistent.github.io/releases/download/android-app/"
    private const val CH = "app_updates"; private const val NOTE = 7801
    private const val EVERY = 30 * 60_000L
    const val EXTRA = "io.github.albatrossassistent.UPDATE_NOW"

    // which app this is: Albatross (version.json), Albatross Gluco (gluco.json) or Albatross Remote (remote.json)
    private fun extra(c: Context) = c.packageName.substringAfterLast(".").takeIf { it == "gluco" || it == "remote" }
    private fun gluco(c: Context) = extra(c) != null
    private fun prefs(c: Context) = c.getSharedPreferences("updatenotice", Context.MODE_PRIVATE)
    private fun own(c: Context): Long = try {
        val p = c.packageManager.getPackageInfo(c.packageName, 0)
        if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else @Suppress("DEPRECATION") p.versionCode.toLong()
    } catch (_: Exception) { 0 }
    private fun pi(c: Context, flags: Int) = PendingIntent.getBroadcast(c, NOTE, Intent(c, UpdateCheckReceiver::class.java).setPackage(c.packageName), flags or PendingIntent.FLAG_IMMUTABLE)

    // sets up the repeating check once (again after a restart or an update, which clear it); cheap to call often
    fun start(c: Context) {
        try {
            if (prefs(c).getLong("code", 0) in 1..own(c)) clear(c)        // updated since the note: it's done
            if (prefs(c).getLong("interval", 0) == EVERY && pi(c, PendingIntent.FLAG_NO_CREATE) != null) return
            c.getSystemService(AlarmManager::class.java).setInexactRepeating(AlarmManager.ELAPSED_REALTIME,
                SystemClock.elapsedRealtime() + 20 * 60_000L, EVERY, pi(c, PendingIntent.FLAG_UPDATE_CURRENT))
            prefs(c).edit().putLong("interval", EVERY).apply()
        } catch (_: Exception) {}
    }
    fun clear(c: Context) { NotificationManagerCompat.from(c).cancel(NOTE); prefs(c).edit().remove("code").apply() }

    fun check(c: Context) {
        val up = c.getSharedPreferences("updates", Context.MODE_PRIVATE)       // Albatross's own update settings
        if (!gluco(c) && !up.getBoolean("auto", true)) return
        var u = URL(BASE + (extra(c)?.let { "$it.json" } ?: "version.json")); var h: HttpURLConnection? = null
        for (i in 0 until 5) {
            val x = u.openConnection() as HttpURLConnection
            x.instanceFollowRedirects = false; x.connectTimeout = 15000; x.readTimeout = 20000; x.setRequestProperty("User-Agent", "AlbatrossAndroid")
            if (x.responseCode in 300..399) { u = URL(u, x.getHeaderField("Location")); x.disconnect() } else { h = x; break }
        }
        val conn = h ?: return; if (conn.responseCode != 200) { conn.disconnect(); return }
        val j = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
        val code = j.optLong("code"); val name = j.optString("name"); val important = j.optBoolean("important")
        if (code <= own(c)) { clear(c); return }
        if (!important && up.getString("skip", "") == name) return
        if (prefs(c).getLong("code", 0) == code) return                         // already said
        val nm = c.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CH) == null) nm.createNotificationChannel(NotificationChannel(CH, "Updates", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "When a new version is ready" })
        val app = when (extra(c)) { "gluco" -> "Albatross Gluco"; "remote" -> "Albatross Remote"; else -> "Albatross" }
        val open = c.packageManager.getLaunchIntentForPackage(c.packageName)?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)?.putExtra(EXTRA, true) ?: return
        val go = PendingIntent.getActivity(c, NOTE, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = NotificationCompat.Builder(c, CH).setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(if (important) "Important update for $app" else "$app $name is ready")
            .setContentText(if (important) "Version $name changes how the app keeps you safe. Tap to update." else "Tap to update.")
            .setAutoCancel(true).setContentIntent(go).addAction(0, "Update now", go).build()
        try { NotificationManagerCompat.from(c).notify(NOTE, n); prefs(c).edit().putLong("code", code).apply() } catch (_: SecurityException) {}
    }
}

class UpdateCheckReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val done = goAsync()
        Thread { try { UpdateNotice.check(c) } catch (_: Exception) {} finally { done.finish() } }.start()
    }
}
