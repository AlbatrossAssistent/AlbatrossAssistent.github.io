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
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

// "Update all" (Settings → This phone): every Moonbase app on this phone, one after the other, Moonbase itself last because Android
// closes it for that. Only apps that are installed already; Android checks that each APK is signed with the same key, and may ask
// to confirm each one. Nothing starts while a glucose alarm rings.
object AllApps {
    class App(val name: String, val pkg: String, val file: String) {
        @Volatile var latest = ""; @Volatile var code = 0L; @Volatile var state = ""; @Volatile var note = ""; @Volatile var progress = -1
    }
    // the APK and its .json ({code, name}) have the same name in the "android-app" release, but Moonbase's own
    val list = listOf(
        App("Moonbase Ski", "io.github.albatrossassistent.ski", "moonbase-ski"),
        App("Moonbase Shortcuts", "io.github.albatrossassistent.shortcuts", "moonbase-shortcuts"),
        App("Moonbase Server", "io.github.albatrossassistent.server", "moonbase-server"),
        App("Gluco", "io.github.albatrossassistent.glucoapp", "glucoapp"),
        App("Moonbase", "io.github.albatrossassistent.app", "albatross"),
    )
    @Volatile private var busy = false
    @Volatile private var checkedAt = 0L
    @Volatile var error = ""
    @Volatile private var waiting: Pair<App, CountDownLatch>? = null
    @Volatile var confirm: Intent? = null
    // "Update all" is under way since then: when Android closed Moonbase in between, it goes on at the next opening (within 15 minutes)
    private fun going(c: Context, on: Boolean) = c.getSharedPreferences("updates", Context.MODE_PRIVATE).edit().putLong("all", if (on) System.currentTimeMillis() else 0).commit()

    private fun own(c: Context, a: App): Pair<Long, String>? = try {
        val p = c.packageManager.getPackageInfo(a.pkg, 0)
        (if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else @Suppress("DEPRECATION") p.versionCode.toLong()) to (p.versionName ?: "")
    } catch (_: Exception) { null }
    private fun old(c: Context, a: App) = own(c, a)?.let { a.code > it.first } == true

    fun json(c: Context): String {
        val apps = JSONArray()
        for (a in list) { val o = own(c, a) ?: continue
            apps.put(JSONObject().put("name", a.name).put("current", o.second).put("latest", a.latest).put("update", a.code > o.first).put("state", a.state).put("progress", a.progress).put("note", a.note)) }
        return JSONObject().put("apps", apps).put("busy", busy).put("checked", checkedAt).put("error", error).toString()
    }

    private fun look(c: Context) {
        for (a in list) { if (own(c, a) == null) continue
            val j = JSONObject(Updater.get(Updater.BASE + (if (a.file == "albatross") "version" else a.file) + ".json").inputStream.bufferedReader().use { it.readText() })
            a.latest = j.optString("name"); a.code = j.optLong("code") }
        checkedAt = System.currentTimeMillis(); error = ""
    }
    fun check(c: Context) {
        if (busy) return
        busy = true; val x = c.applicationContext
        Thread { try { look(x) } catch (e: Exception) { error = e.message ?: "No connection" } finally { busy = false } }.start()
    }

    fun updateAll(a: Activity) {
        if (busy) return
        error = ""
        if (Glucose.alarming(a)) { error = "A glucose alarm is on. Update afterwards."; return }
        if (!a.packageManager.canRequestPackageInstalls()) {
            error = "Allow Moonbase to install updates, then tap Update all again."
            try { a.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${a.packageName}"))) } catch (_: Exception) {}
            return
        }
        busy = true; val c = a.applicationContext; going(c, true)
        list.forEach { it.state = ""; it.note = ""; it.progress = -1 }
        Thread {
            try {
                look(c)
                val todo = list.filter { old(c, it) }
                todo.forEach { it.state = "waiting" }
                for (x in todo) {
                    if (Glucose.alarming(c)) { todo.filter { it.state == "waiting" }.forEach { it.state = "" }; error = "Stopped, because a glucose alarm is on."; break }
                    if (x.pkg == c.packageName) going(c, false)     // Moonbase itself is the last one: nothing left to go on with
                    one(c, x)
                }
            } catch (e: Exception) { list.forEach { if (it.state == "waiting") it.state = "" }; error = e.message ?: "No connection" } finally { going(c, false); waiting = null; confirm = null; busy = false }
        }.start()
    }

    private fun one(c: Context, x: App) {
        val f = File(File(c.cacheDir, "updateall").apply { mkdirs() }, x.file + ".apk")
        try {
            x.state = "downloading"; x.progress = 0
            val h = Updater.get(Updater.BASE + x.file + ".apk"); val total = h.contentLengthLong
            h.inputStream.use { inp -> f.outputStream().use { out ->
                val buf = ByteArray(64 * 1024); var got = 0L
                while (true) { val n = inp.read(buf); if (n < 0) break; out.write(buf, 0, n); got += n; x.progress = if (total > 0) (got * 100 / total).toInt() else -1 }
            } }
            x.state = "installing"; x.progress = -1
            val done = CountDownLatch(1); waiting = x to done
            val pi = c.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply { setAppPackageName(x.pkg) }
            if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            val id = pi.createSession(params)
            pi.openSession(id).use { s ->
                s.openWrite("base.apk", 0, f.length()).use { out -> f.inputStream().use { it.copyTo(out) }; s.fsync(out) }
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                s.commit(PendingIntent.getBroadcast(c, id, Intent(c, AllAppsReceiver::class.java).setPackage(c.packageName).putExtra("app", x.pkg), flags).intentSender)
            }
            // nobody confirmed for 5 minutes: on with the next one
            if (!done.await(5, TimeUnit.MINUTES)) { x.state = "error"; x.note = "Not confirmed"; try { pi.abandonSession(id) } catch (_: Exception) {} }
        } catch (e: Exception) { x.state = "error"; x.note = e.message ?: "The update failed" } finally { waiting = null; confirm = null; f.delete() }
    }

    // Moonbase is on screen again: show Android's confirm window if it was waiting
    fun resume(a: Activity) {
        val i = confirm
        if (i != null) { confirm = null; try { a.startActivity(i) } catch (_: Exception) {}; return }
        val at = a.getSharedPreferences("updates", Context.MODE_PRIVATE).getLong("all", 0)
        if (!busy && at > 0) { if (System.currentTimeMillis() - at in 0..15 * 60_000L) updateAll(a) else going(a, false) }
    }

    fun answer(c: Context, i: Intent) {
        val (x, done) = waiting ?: return
        if (i.getStringExtra("app") != x.pkg) return
        when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val ask = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                confirm = ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); x.note = "Confirm it in Android's window"
                if (Updater.visible) try { c.startActivity(ask); confirm = null } catch (_: Exception) {}
                return
            }
            PackageInstaller.STATUS_SUCCESS -> { x.state = "done"; x.note = "" }
            PackageInstaller.STATUS_FAILURE_ABORTED -> { x.state = "error"; x.note = "Cancelled" }
            PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> { x.state = "error"; x.note = "Android refused it: the installed app was signed differently" }
            PackageInstaller.STATUS_FAILURE_STORAGE -> { x.state = "error"; x.note = "Not enough free space on the phone" }
            else -> { x.state = "error"; x.note = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Android didn't install it" }
        }
        done.countDown()
    }
}

class AllAppsReceiver : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) = AllApps.answer(c, i) }
