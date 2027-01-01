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
    @Volatile private var stateAt = 0L
    // "" idle · downloading · installing (Android's confirm window is up) · ready (downloaded, not installed: cancelled or never confirmed) · error
    private fun set(s: String, n: String = note) { state = s; note = n; stateAt = System.currentTimeMillis() }
    @Volatile private var checkedAt = 0L; @Volatile private var busy = false

    // the new Gluco (Move.NEW) has its own download: glucoapp.json and glucoapp.apk; the old one stays at gluco.json/gluco.apk
    private fun name(c: Context) = if (Move.isNew(c)) "glucoapp" else "gluco"
    /** the old app: the new Gluco can be downloaded */
    @Volatile var moveReady = false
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
    fun check(c: Context, force: Boolean = false, done: () -> Unit = {}) {
        if (busy || (!force && System.currentTimeMillis() - checkedAt < 15 * 60_000L)) return
        busy = true
        Thread {
            try {
                if (!Move.isNew(c)) moveReady = runCatching { JSONObject(get(BASE + "glucoapp.json").inputStream.bufferedReader().use { it.readText() }).optLong("code") > 0 }.getOrDefault(moveReady)
                val j = JSONObject(get(BASE + name(c) + ".json").inputStream.bufferedReader().use { it.readText() })
                latest = if (j.optLong("code") > code(c)) j.optString("name") else ""
                checkedAt = System.currentTimeMillis(); if (state == "error" || (state == "newest" && latest.isNotEmpty())) { state = ""; note = "" }
            } catch (e: Exception) { if (force) { state = "error"; note = "Couldn't look for updates: " + (e.message ?: "no connection") } }
            if (force && state == "looking" && latest.isNotEmpty()) set("")
            busy = false
            done()
        }.start()
    }

    fun json(c: Context): JSONObject {
        // the confirm window can vanish without a word (closed with a tap beside it): never stay "installing" for ever
        if (state == "installing" && System.currentTimeMillis() - stateAt > 45_000L) set("ready", "Not confirmed. Tap Install to try again.")
        if (state == "" && latest.isNotEmpty() && cached(c)) set("ready", note)
        return json2(c)
    }
    private fun json2(c: Context): JSONObject = JSONObject().put("current", try { c.packageManager.getPackageInfo(c.packageName, 0).versionName } catch (_: Exception) { "" })
        .put("latest", latest).put("state", state).put("note", note).put("progress", progress).put("cached", cached(c))

    /** The downloaded file, if it is newer than the app: a cancelled install can be repeated without downloading again. */
    private fun cached(c: Context): Boolean {
        val f = apk(c)
        if (!f.exists()) return false
        val info = try { c.packageManager.getPackageArchiveInfo(f.path, 0) } catch (_: Exception) { null }
        if (info == null || info.longVersionCode <= code(c)) { f.delete(); return false }
        return true
    }

    /** move = the old app installs the new Gluco (another package) */
    @Volatile var moving = false
    fun install(a: Activity, move: Boolean = false) {
        if (!a.packageManager.canRequestPackageInstalls()) {
            note = "Allow Albatross Gluco to install updates, then tap Update again."
            try { a.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${a.packageName}"))) } catch (_: Exception) {}
            return
        }
        load(a.applicationContext, move)
    }
    /** the spare phone: asked by the main phone (CamapsScreen). "started", or "error …" with why not */
    fun far(c: Context, typing: Boolean): String {
        if (io.github.albatrossassistent.app.Glucose.alarming(c)) return "error a glucose alarm rings there"
        if (typing) return "error something is being typed in CamAPS"
        if (!c.packageManager.canRequestPackageInstalls()) return "error Gluco may not install updates there yet. Allow it once on the spare phone: Gluco, then Update"
        if (busy || state == "downloading") return "started"
        set("looking", ""); check(c, force = true) { if (state == "error") return@check; if (latest.isEmpty()) set("newest", "") else load(c.applicationContext, false) }
        return "started"
    }
    /** which Gluco this is and how far an update is, for the main phone: version|state|percent|newer version */
    fun line(c: Context): String = json(c).let { j -> listOf(j.optString("current"), state, "$progress", latest).joinToString("|") { it.replace('|', ' ').replace('\n', ' ') } }
    private fun load(app: Context, move: Boolean) {
        if (busy) return
        busy = true; set("downloading", ""); progress = 0; moving = move
        Thread {
            try {
                // an earlier, unfinished install must not block this one
                try { app.packageManager.packageInstaller.mySessions.forEach { app.packageManager.packageInstaller.abandonSession(it.sessionId) } } catch (_: Exception) {}
                val f = (if (move) File(File(app.cacheDir, "update"), "glucoapp.apk") else apk(app)).also { it.parentFile?.mkdirs() }
                if (move || !cached(app)) {
                    val conn = get(BASE + (if (move) "glucoapp" else name(app)) + ".apk"); val total = conn.contentLengthLong
                    val part = File(f.parentFile, "gluco.apk.part")
                    conn.inputStream.use { inp -> part.outputStream().use { out ->
                        val buf = ByteArray(64 * 1024); var got = 0L
                        while (true) { val n = inp.read(buf); if (n < 0) break; out.write(buf, 0, n); got += n; progress = if (total > 0) (got * 100 / total).toInt() else -1 }
                    } }
                    f.delete(); part.renameTo(f)
                }
                set("installing", "Confirm it in Android's window.")
                commitApk(app, f, if (move) Move.NEW else app.packageName)     // the file stays until it is in: a cancelled confirm window can be repeated with one tap
            } catch (e: Exception) { set("error", e.message ?: "The update failed") }
            busy = false
        }.start()
    }
    fun commitApk(c: Context, f: File, pkg: String = c.packageName) {
        appCtx = c.applicationContext
        val pi = c.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(pkg)
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        val id = pi.createSession(params)
        pi.openSession(id).use { s ->
            s.openWrite("gluco.apk", 0, f.length()).use { out -> f.inputStream().use { it.copyTo(out) }; s.fsync(out) }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            s.commit(PendingIntent.getBroadcast(c, id, Intent(c, UpdateReceiver::class.java).setPackage(c.packageName), flags).intentSender)
        }
    }
    fun apk(c: Context) = File(File(c.cacheDir, "update"), "gluco.apk")
    fun cancelled() = set("ready", "Cancelled. Tap Install to try again.")
    fun done() {
        val c = appCtx ?: return
        apk(c).delete(); set(""); latest = ""
        // the new Gluco is in: open it, it takes over from here
        if (moving) { moving = false; File(File(c.cacheDir, "update"), "glucoapp.apk").delete(); runCatching { Move.openOther(c, Move.NEW) } }
    }
    @Volatile var appCtx: Context? = null
    fun failed(msg: String) = set("error", msg)
    fun asking() = set("installing", "Confirm it in Android's window.")
}

class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        GlucoUpdate.appCtx = c.applicationContext
        when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val confirm = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                GlucoUpdate.asking()
                try { c.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { GlucoUpdate.cancelled() }
            }
            PackageInstaller.STATUS_SUCCESS -> GlucoUpdate.done()
            PackageInstaller.STATUS_FAILURE_ABORTED -> GlucoUpdate.cancelled()      // the file stays: one tap installs it again
            else -> GlucoUpdate.failed(i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Android didn't install the update")
        }
    }
}
