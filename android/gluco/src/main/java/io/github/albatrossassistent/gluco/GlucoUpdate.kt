package io.github.albatrossassistent.gluco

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

// Albatross Gluco updates itself (it doesn't need Albatross for that): gluco.json and gluco.apk sit next to Albatross's download.
object GlucoUpdate {
    private const val BASE = "https://github.com/AlbatrossAssistent/AlbatrossAssistent.github.io/releases/download/android-app/"
    @Volatile var state = ""; @Volatile var note = ""; @Volatile var latest = ""; @Volatile var progress = -1
    @Volatile private var checkedAt = 0L; @Volatile private var busy = false

    private fun code(c: Context) = try { c.packageManager.getPackageInfo(c.packageName, 0).longVersionCode } catch (_: Exception) { 0L }
    private fun get(url: String): HttpURLConnection {
        var u = url
        repeat(6) {
            val conn = URL(u).openConnection() as HttpURLConnection
            conn.instanceFollowRedirects = false; conn.connectTimeout = 15000; conn.readTimeout = 30000
            if (conn.responseCode in 300..399) { u = conn.getHeaderField("Location") ?: throw Exception("Bad redirect"); conn.disconnect() } else return conn
        }
        throw Exception("Too many redirects")
    }

    // on opening the app: at most every 15 minutes
    fun check(c: Context, force: Boolean = false) {
        if (busy || (!force && System.currentTimeMillis() - checkedAt < 15 * 60_000L)) return
        busy = true
        Thread {
            try {
                val j = JSONObject(get(BASE + "gluco.json").inputStream.bufferedReader().use { it.readText() })
                latest = if (j.optLong("code") > code(c)) j.optString("name") else ""
                checkedAt = System.currentTimeMillis(); if (state == "error") { state = ""; note = "" }
            } catch (e: Exception) { if (force) { state = "error"; note = "Couldn't look for updates: " + (e.message ?: "no connection") } }
            busy = false
        }.start()
    }

    fun json(c: Context): JSONObject = JSONObject().put("current", try { c.packageManager.getPackageInfo(c.packageName, 0).versionName } catch (_: Exception) { "" })
        .put("latest", latest).put("state", state).put("note", note).put("progress", progress)

    fun install(a: Activity) {
        if (!a.packageManager.canRequestPackageInstalls()) {
            note = "Allow Albatross Gluco to install updates, then tap Update again."
            try { a.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${a.packageName}"))) } catch (_: Exception) {}
            return
        }
        if (busy) return
        busy = true; retries = 0; retryGen++; state = "downloading"; note = ""; progress = 0
        Thread {
            try {
                val f = File(File(a.cacheDir, "update").apply { mkdirs() }, "gluco.apk")
                val conn = get(BASE + "gluco.apk"); val total = conn.contentLengthLong
                conn.inputStream.use { inp -> f.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024); var got = 0L
                    while (true) { val n = inp.read(buf); if (n < 0) break; out.write(buf, 0, n); got += n; progress = if (total > 0) (got * 100 / total).toInt() else -1 }
                } }
                state = "installing"
                commitApk(a.applicationContext, f)     // the file stays until it is in: a closed confirm window asks again
            } catch (e: Exception) { state = "error"; note = e.message ?: "The update failed" }
            busy = false
        }.start()
    }
    fun commitApk(c: Context, f: File) {
        val pi = c.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(c.packageName)
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        val id = pi.createSession(params)
        pi.openSession(id).use { s ->
            s.openWrite("gluco.apk", 0, f.length()).use { out -> f.inputStream().use { it.copyTo(out) }; s.fsync(out) }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            s.commit(PendingIntent.getBroadcast(c, id, Intent(c, UpdateReceiver::class.java).setPackage(c.packageName), flags).intentSender)
        }
    }
    // Android's confirm window was closed (often by a tap next to it): it opens again after 20 seconds, twice at most
    @Volatile var retries = 0; @Volatile var retryGen = 0
    fun apk(c: Context) = File(File(c.cacheDir, "update"), "gluco.apk")
    fun retryLater(c: Context): Boolean {
        val f = apk(c)
        if (retries >= 2 || !f.exists()) { retries = 0; f.delete(); return false }
        retries++
        val app = c.applicationContext; val gen = retryGen
        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ if (gen == retryGen) Thread { try { commitApk(app, f) } catch (_: Exception) {} }.start() }, 20_000)
        return true
    }
}

class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val confirm = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                GlucoUpdate.note = "Confirm it in Android's window."
                try { c.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { GlucoUpdate.note = "Open Albatross Gluco again to confirm the update." }
            }
            PackageInstaller.STATUS_SUCCESS -> { GlucoUpdate.retries = 0; GlucoUpdate.apk(c).delete(); GlucoUpdate.state = ""; GlucoUpdate.latest = "" }
            PackageInstaller.STATUS_FAILURE_ABORTED ->
                if (GlucoUpdate.retryLater(c)) { GlucoUpdate.state = "installing"; GlucoUpdate.note = "The confirm window was closed: it opens again in 20 seconds." }
                else { GlucoUpdate.state = ""; GlucoUpdate.note = "Cancelled. Tap Update to try again." }
            else -> { GlucoUpdate.state = "error"; GlucoUpdate.note = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Android didn't install the update" }
        }
    }
}
