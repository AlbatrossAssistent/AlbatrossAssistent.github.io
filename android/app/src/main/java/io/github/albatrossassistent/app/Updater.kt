package io.github.albatrossassistent.app

import android.app.Activity
import android.app.AlertDialog
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

// The app updates itself from the "android-app" GitHub release: the workflow (.github/workflows/android.yml) puts version.json
// ({code, name}) next to albatross.apk there. When the app opens (at most every 6 hours, or when asked from the page), it reads
// version.json; when the code is higher than its own, it asks, downloads the APK and hands it to Android's package installer.
// Android shows its own "update this app?" screen; the person confirms it there. Only an APK signed with the same key installs.
object Updater {
    private const val BASE = "https://github.com/AlbatrossAssistent/AlbatrossAssistent.github.io/releases/download/android-app/"
    private const val EVERY = 60 * 60 * 1000L          // at most hourly when the app opens (always again after a failed check)
    @Volatile var state = "idle"     // idle, checking, latest, available, downloading, installing, error
    @Volatile var latest = ""
    @Volatile var note = ""
    @Volatile var important = false   // a safety update (version.json "important": true): no "Skip this version"
    @Volatile private var busy = false
    @Volatile var progress = -1      // download percent, -1 when unknown
    @Volatile var visible = false          // the app is on screen (Android only lets it open the confirm screen then)
    @Volatile var confirm: Intent? = null   // Android's "update this app?" screen, when it couldn't be shown right away

    fun code(c: Context): Long = try {
        val p = c.packageManager.getPackageInfo(c.packageName, 0)
        if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else @Suppress("DEPRECATION") p.versionCode.toLong()
    } catch (_: Exception) { 0 }

    fun json(c: Context): String = JSONObject().put("current", BuildConfigLite.version(c)).put("latest", latest)
        .put("state", state).put("progress", progress).put("note", note).put("auto", prefs(c).getBoolean("auto", true)).put("important", important).toString()

    private fun prefs(c: Context) = c.getSharedPreferences("updates", Context.MODE_PRIVATE)
    fun setAuto(c: Context, on: Boolean) = prefs(c).edit().putBoolean("auto", on).apply()

    private fun get(url: String): HttpURLConnection {
        var u = URL(url)
        repeat(5) {   // GitHub sends release downloads on to its file host
            val h = u.openConnection() as HttpURLConnection
            h.instanceFollowRedirects = false; h.connectTimeout = 15000; h.readTimeout = 30000
            h.setRequestProperty("User-Agent", "AlbatrossAndroid")
            val s = h.responseCode
            if (s in 300..399) { u = URL(u, h.getHeaderField("Location")); h.disconnect() }
            else if (s == 200) return h
            else { h.disconnect(); throw Exception("The update server answered $s") }
        }
        throw Exception("Too many redirects")
    }

    // force=false (the app opening): only when automatic checks are on and 6 hours passed; force=true (asked from the page): always
    fun check(a: Activity, force: Boolean) {
        val p = prefs(a)
        if (busy) return
        if (!force && (!p.getBoolean("auto", true) || (state != "error" && System.currentTimeMillis() - p.getLong("at", 0) < EVERY))) return
        busy = true; state = "checking"; note = ""
        Thread {
            try {
                val j = JSONObject(get(BASE + "version.json").inputStream.bufferedReader().use { it.readText() })
                p.edit().putLong("at", System.currentTimeMillis()).apply()
                latest = j.optString("name"); important = j.optBoolean("important")
                if (j.optLong("code") <= code(a)) { state = "latest"; busy = false; return@Thread }
                state = "available"; busy = false
                if (force) return@Thread                     // asked from the page: its Update button installs
                if (p.getString("skip", "") == latest && !important) return@Thread
                a.runOnUiThread { if (!a.isFinishing) offer(a) }
            } catch (e: Exception) { state = "error"; note = e.message ?: "No connection"; busy = false }
        }.start()
    }

    // the app opened again: show Android's confirm screen if it was waiting
    fun resume(a: Activity) { val i = confirm ?: return; confirm = null; try { a.startActivity(i) } catch (e: Exception) { state = "error"; note = "Android didn't show the install screen: " + (e.message ?: "") } }

    fun skip(c: Context) { prefs(c).edit().putString("skip", latest).apply() }

    // the page shows its own update card (app.js albatrossAndroidUpdate); Android's dialog only when the page can't
    private fun offer(a: Activity) {
        if (a is MainActivity) { a.offerUpdate(json(a)) { shown -> if (!shown && !a.isFinishing) dialog(a) }; return }
        dialog(a)
    }
    private fun dialog(a: Activity) {
        val b = AlertDialog.Builder(a).setTitle(if (important) "Important safety update" else "Update Albatross")
            .setMessage((if (important) "Please install this one: it changes how the app keeps you safe. " else "") +
                "Version $latest is out (this is ${BuildConfigLite.version(a)}). Update now? Android asks you to confirm it once more.")
            .setPositiveButton("Update") { _, _ -> install(a) }
            .setNegativeButton("Later", null)
        if (!important) b.setNeutralButton("Skip this version") { _, _ -> prefs(a).edit().putString("skip", latest).apply() }
        b.show()
    }

    fun install(a: Activity) {
        // Android 8+: apps may only install other APKs after the person allows it once, in the settings page this opens
        if (!a.packageManager.canRequestPackageInstalls()) {
            note = "Allow Albatross to install updates, then tap Update again."
            try { a.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${a.packageName}"))) } catch (_: Exception) {}
            return
        }
        if (busy) return
        busy = true; state = "downloading"; note = ""
        Thread {
            try {
                val dir = File(a.cacheDir, "update").apply { mkdirs() }
                val f = File(dir, "albatross.apk")
                progress = 0
                val conn = get(BASE + "albatross.apk"); val total = conn.contentLengthLong
                conn.inputStream.use { inp -> f.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024); var got = 0L
                    while (true) { val n = inp.read(buf); if (n < 0) break; out.write(buf, 0, n); got += n; progress = if (total > 0) (got * 100 / total).toInt() else -1 }
                } }
                state = "installing"
                val pi = a.packageManager.packageInstaller
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                params.setAppPackageName(a.packageName)
                if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                val id = pi.createSession(params)
                pi.openSession(id).use { s ->
                    s.openWrite("albatross.apk", 0, f.length()).use { out -> f.inputStream().use { it.copyTo(out) }; s.fsync(out) }
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    val back = PendingIntent.getBroadcast(a, id, Intent(a, InstallReceiver::class.java).setPackage(a.packageName), flags)
                    s.commit(back.intentSender)
                }
                f.delete()
            } catch (e: Exception) { state = "error"; note = e.message ?: "The update failed" }
            busy = false
        }.start()
    }
}

// Android tells the app how the install went; "pending user action" carries the confirm screen, which is shown right away
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val confirm = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                Updater.state = "installing"; Updater.note = "Confirm the update in Android's window."
                Updater.confirm = confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (Updater.visible) try { c.startActivity(Updater.confirm); Updater.confirm = null } catch (_: Exception) {}
                if (Updater.confirm != null) Updater.note = "Open Albatross again to confirm the update."
            }
            PackageInstaller.STATUS_SUCCESS -> Updater.state = "latest"
            PackageInstaller.STATUS_FAILURE_ABORTED -> { Updater.state = "available"; Updater.note = "The update was cancelled. Tap Update to try again." }
            PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> { Updater.state = "error"; Updater.note = "Android refused it: the installed app was signed differently. Uninstall Albatross once, then install it from the download link." }
            PackageInstaller.STATUS_FAILURE_STORAGE -> { Updater.state = "error"; Updater.note = "Not enough free space on the phone for the update." }
            else -> { Updater.state = "error"; Updater.note = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Android didn't install the update" }
        }
    }
}
