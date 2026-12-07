package io.github.albatrossassistent.app

import android.app.Activity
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
import java.util.concurrent.ConcurrentHashMap

// Downloads and installs one of the Albatross apps (remote.apk: Albatross Remote) from the android-app release, for installing it
// from Albatross and for an app updating itself. Android asks the person to confirm; only an APK signed with the same key installs.
object AppInstall {
    const val BASE = "https://github.com/AlbatrossAssistent/AlbatrossAssistent.github.io/releases/download/android-app/"
    class St { @Volatile var state = ""; @Volatile var note = ""; @Volatile var progress = -1; @Volatile var latest = ""; @Volatile var checkedAt = 0L; @Volatile var busy = false }
    private val all = ConcurrentHashMap<String, St>()
    fun st(name: String): St = all.getOrPut(name) { St() }

    fun installed(c: Context, pkg: String): Long = try {
        val p = c.packageManager.getPackageInfo(pkg, 0); if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else @Suppress("DEPRECATION") p.versionCode.toLong()
    } catch (_: Exception) { 0L }
    fun versionName(c: Context, pkg: String): String = try { c.packageManager.getPackageInfo(pkg, 0).versionName ?: "" } catch (_: Exception) { "" }

    fun json(c: Context, name: String, pkg: String): JSONObject { val s = st(name)
        return JSONObject().put("installed", installed(c, pkg) > 0).put("version", versionName(c, pkg)).put("latest", s.latest)
            .put("state", s.state).put("note", s.note).put("progress", s.progress) }

    private fun get(url: String): HttpURLConnection {
        var u = URL(url)
        repeat(6) {
            val h = u.openConnection() as HttpURLConnection
            h.instanceFollowRedirects = false; h.connectTimeout = 15000; h.readTimeout = 30000; h.setRequestProperty("User-Agent", "AlbatrossAndroid")
            if (h.responseCode in 300..399) { u = URL(u, h.getHeaderField("Location")); h.disconnect() }
            else if (h.responseCode == 200) return h else { h.disconnect(); throw Exception("The update server answered ${h.responseCode}") }
        }
        throw Exception("Too many redirects")
    }

    // is a newer one out? (name: "remote"; at most every 15 minutes unless forced) → St.latest is its version name, or ""
    fun check(c: Context, name: String, pkg: String, force: Boolean = false) {
        val s = st(name); if (s.busy || (!force && System.currentTimeMillis() - s.checkedAt < 15 * 60_000L)) return
        Thread {
            try {
                val j = JSONObject(get("$BASE$name.json").inputStream.bufferedReader().use { it.readText() })
                s.latest = if (j.optLong("code") > installed(c, pkg)) j.optString("name") else ""; s.checkedAt = System.currentTimeMillis()
                if (s.state == "error") { s.state = ""; s.note = "" }
            } catch (e: Exception) { if (force) { s.state = "error"; s.note = "Couldn't look for updates: " + (e.message ?: "no connection") } }
        }.start()
    }

    fun install(a: Activity, name: String, pkg: String) {
        val s = st(name)
        if (!a.packageManager.canRequestPackageInstalls()) {
            s.note = "Allow installing apps for this app, then tap it again."
            try { a.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${a.packageName}"))) } catch (_: Exception) {}
            return
        }
        if (s.busy) return
        s.busy = true; s.state = "downloading"; s.note = ""; s.progress = 0
        Thread {
            try {
                val f = File(File(a.cacheDir, "update").apply { mkdirs() }, "$name.apk")
                val conn = get("$BASE$name.apk"); val total = conn.contentLengthLong
                conn.inputStream.use { inp -> f.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024); var got = 0L
                    while (true) { val n = inp.read(buf); if (n < 0) break; out.write(buf, 0, n); got += n; s.progress = if (total > 0) (got * 100 / total).toInt() else -1 }
                } }
                s.state = "installing"
                val pi = a.packageManager.packageInstaller
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                params.setAppPackageName(pkg)
                if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                val id = pi.createSession(params)
                pi.openSession(id).use { ss ->
                    ss.openWrite("$name.apk", 0, f.length()).use { out -> f.inputStream().use { it.copyTo(out) }; ss.fsync(out) }
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    ss.commit(PendingIntent.getBroadcast(a, id, Intent(a, AppInstallReceiver::class.java).setPackage(a.packageName).putExtra("name", name), flags).intentSender)
                }
                f.delete()
            } catch (e: Exception) { s.state = "error"; s.note = e.message ?: "The install failed" }
            s.busy = false
        }.start()
    }
}

class AppInstallReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val s = AppInstall.st(i.getStringExtra("name") ?: return)
        when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val confirm = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                s.note = "Confirm it in Android's window."
                try { c.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { s.note = "Open the app again to confirm." }
            }
            PackageInstaller.STATUS_SUCCESS -> { s.state = ""; s.note = ""; s.latest = "" }
            PackageInstaller.STATUS_FAILURE_ABORTED -> { s.state = ""; s.note = "Cancelled. Tap it again to try once more." }
            PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> { s.state = "error"; s.note = "Android refused it: a copy signed differently is installed. Uninstall it once, then try again." }
            else -> { s.state = "error"; s.note = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Android didn't install it" }
        }
    }
}
