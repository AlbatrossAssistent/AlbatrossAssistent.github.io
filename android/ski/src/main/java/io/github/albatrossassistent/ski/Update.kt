package io.github.albatrossassistent.ski

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import io.github.albatrossassistent.ui.UpdateScreen
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** Moonbase Ski updates itself like the other Moonbase apps: moonbase-ski.json ({code, name}) and moonbase-ski.apk next to Moonbase's download. */
object Update {
    private const val BASE = "https://github.com/AlbatrossAssistent/AlbatrossAssistent.github.io/releases/download/android-app/moonbase-ski"
    @Volatile private var latest = ""; @Volatile private var state = ""; @Volatile private var note = ""; @Volatile private var progress = 0; @Volatile private var busy = false; @Volatile private var checkedAt = 0L

    private fun info(c: Context) = c.packageManager.getPackageInfo(c.packageName, 0)
    private fun code(c: Context) = @Suppress("DEPRECATION") if (Build.VERSION.SDK_INT >= 28) info(c).longVersionCode else info(c).versionCode.toLong()
    fun version(c: Context): String = info(c).versionName ?: ""
    fun json(): JSONObject = JSONObject().put("latest", latest).put("state", state).put("note", note).put("progress", progress).put("checked", checkedAt > 0)

    private fun get(url: String): HttpURLConnection {
        var u = url
        repeat(6) {
            val h = URL(u).openConnection() as HttpURLConnection
            h.instanceFollowRedirects = false; h.connectTimeout = 15_000; h.readTimeout = 30_000
            if (h.responseCode in 300..399) { u = h.getHeaderField("Location") ?: throw Exception("Bad redirect"); h.disconnect() } else if (h.responseCode == 200) return h else throw Exception("The download answered ${h.responseCode}")
        }
        throw Exception("Too many redirects")
    }
    // the update screen (android/ui), when a newer version is known
    fun offer(a: Activity) {
        if (latest.isEmpty() || Recorder.running) return
        UpdateScreen.show(a, version(a), latest,
            state = { UpdateScreen.State(state == "downloading", progress, note) }, update = { install(a) })
    }
    // found: called when a newer version is known, also from a check made a little earlier
    fun check(c: Context, force: Boolean = false, found: (() -> Unit)? = null) {
        if (busy) return
        if (!force && System.currentTimeMillis() - checkedAt < 3 * 3600_000L) { if (latest.isNotEmpty()) found?.invoke(); return }
        busy = true
        Thread {
            try {
                val j = JSONObject(get("$BASE.json").inputStream.bufferedReader().use { it.readText() })
                latest = if (j.optLong("code") > code(c)) j.optString("name") else ""; checkedAt = System.currentTimeMillis(); note = ""
                if (latest.isNotEmpty()) found?.invoke()
            } catch (e: Exception) { if (force) note = "Couldn't look for updates: " + (e.message ?: "no connection") }
            busy = false
        }.start()
    }
    fun install(a: Activity) {
        if (Recorder.running) { note = "Finish the day first, then update."; return }
        if (!a.packageManager.canRequestPackageInstalls()) {
            note = "Allow Moonbase Ski to install updates, then tap Update again."
            runCatching { a.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${a.packageName}"))) }; return
        }
        if (busy) return
        busy = true; state = "downloading"; note = ""; progress = 0
        val c = a.applicationContext
        Thread {
            try {
                val f = File(c.cacheDir, "update.apk"); val h = get("$BASE.apk"); val total = h.contentLengthLong
                h.inputStream.use { i -> f.outputStream().use { o -> val b = ByteArray(65536); var got = 0L; while (true) { val n = i.read(b); if (n < 0) break; o.write(b, 0, n); got += n; if (total > 0) progress = (got * 100 / total).toInt() } } }
                val pi = c.packageManager.packageInstaller
                pi.mySessions.forEach { runCatching { pi.abandonSession(it.sessionId) } }
                val p = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply { setAppPackageName(c.packageName) }
                if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                val id = pi.createSession(p)
                pi.openSession(id).use { s ->
                    s.openWrite("ski.apk", 0, f.length()).use { o -> f.inputStream().use { it.copyTo(o) }; s.fsync(o) }
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    s.commit(PendingIntent.getBroadcast(c, id, Intent(c, UpdateReceiver::class.java).setPackage(c.packageName), flags).intentSender)
                }
                say("", "Confirm it in Android's window.")
            } catch (e: Exception) { say("", "The update failed: " + (e.message ?: "try again")) }
            busy = false
        }.start()
    }
    fun say(s: String, n: String) { state = s; note = n }
}

class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val ask = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                runCatching { c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            }
            PackageInstaller.STATUS_SUCCESS -> Update.say("", "")
            PackageInstaller.STATUS_FAILURE_ABORTED -> Update.say("", "Cancelled. Tap Update to try again.")
            else -> Update.say("", i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Android didn't install the update")
        }
    }
}
