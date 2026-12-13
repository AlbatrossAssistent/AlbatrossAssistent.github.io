package io.github.albatrossassistent.gluco

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.io.File
import java.io.OutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/**
 * Gluco moves to a new package name (Google's developer verification can't register the old one on a hobbyist account).
 * The old app (from 1.2.61) hands everything it keeps to the new one: settings, alarms, alarm screens, the pairing with the
 * spare phone, the 14-day history, CamAPS's readings. Only apps signed with the same key can ask for it (the GLUCO signature
 * permission on the provider). The new app takes it over once, on its first start, before anything else reads its settings.
 * The old app switches itself off only when the new one can read CamAPS's notifications, so the alarm never has a gap.
 */
internal object Move {
    const val OLD = "io.github.albatrossassistent.gluco"
    const val NEW = "io.github.albatrossassistent.glucoapp"
    /** the first old Gluco (1.2.61) that hands its data over */
    const val EXPORT_CODE = 65L
    private val DIRS = listOf("shared_prefs", "files", "databases")
    @Volatile var status = ""

    fun isNew(c: Context) = c.packageName != OLD
    private fun info(c: Context, pkg: String) = try { c.packageManager.getPackageInfo(pkg, 0) } catch (_: Exception) { null }
    private fun mark(c: Context, name: String) = File(c.noBackupFilesDir, name)

    // ---- the old app ----
    /** everything the app keeps, as a zip (settings, files, databases), for the new app */
    fun export(c: Context, out: OutputStream) {
        val root = c.dataDir
        ZipOutputStream(out).use { zip ->
            for (d in DIRS) File(root, d).walkTopDown().filter { it.isFile && it.length() < 20_000_000L }.forEach { f ->
                zip.putNextEntry(ZipEntry(f.relativeTo(root).path.replace('\\', '/')))
                f.inputStream().use { it.copyTo(zip) }
                zip.closeEntry()
            }
        }
    }

    /** the new app has taken over: stop ringing, switch everything off here, and step aside (the launcher icon goes too) */
    fun retire(c: Context) {
        runCatching { io.github.albatrossassistent.app.Glucose.stop(c) }
        runCatching { io.github.albatrossassistent.app.Glucose.set(c, JSONObject().put("on", false)) }
        runCatching { CamapsScreen.companion(c, false) }
        val pm = c.packageManager
        val all: List<String> = runCatching {
            val p = pm.getPackageInfo(c.packageName, PackageManager.GET_ACTIVITIES or PackageManager.GET_SERVICES or PackageManager.GET_RECEIVERS)
            p.activities.orEmpty().map { it.name } + p.services.orEmpty().map { it.name } + p.receivers.orEmpty().map { it.name }
        }.getOrDefault(emptyList())
        for (name in all) runCatching {
            pm.setComponentEnabledSetting(ComponentName(c, name), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
        }
        Handler(Looper.getMainLooper()).postDelayed({ android.os.Process.killProcess(android.os.Process.myPid()) }, 1500L)
    }

    // ---- the new app ----
    /** once, at the start of the app: take over what the old app keeps. Nothing happens when there is no old app. */
    fun takeOver(c: Context) {
        if (!isNew(c)) return
        val done = mark(c, "moved")
        if (done.exists()) return
        val old = info(c, OLD) ?: run { done.writeText("no old app"); return }
        if (old.longVersionCode < EXPORT_CODE) { status = "old"; return }
        try {
            val root = c.dataDir.canonicalFile
            val got = c.contentResolver.openInputStream(Uri.parse("content://$OLD.link/export"))?.use { inp ->
                var n = 0
                ZipInputStream(inp).use { zip ->
                    while (true) {
                        val e = zip.nextEntry ?: break
                        var name = e.name
                        if (e.isDirectory || DIRS.none { name.startsWith("$it/") } || name.contains("..")) continue
                        // the default settings file carries the package name
                        if (name == "shared_prefs/${OLD}_preferences.xml") name = "shared_prefs/${NEW}_preferences.xml"
                        val f = File(root, name).canonicalFile
                        if (!f.path.startsWith(root.path + File.separator)) continue
                        f.parentFile?.mkdirs()
                        val tmp = File(f.parentFile, f.name + ".moving")
                        tmp.outputStream().use { zip.copyTo(it) }
                        if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
                        n++
                    }
                }
                n
            } ?: throw IllegalStateException("the old Gluco didn't answer")
            done.writeText("took over $got files at ${System.currentTimeMillis()}")
            status = "moved"
        } catch (e: Exception) { status = "failed: " + (e.message ?: e.javaClass.simpleName) }
    }

    private fun listening(c: Context) = runCatching {
        c.getSystemService(NotificationManager::class.java).isNotificationListenerAccessGranted(ComponentName(c, io.github.albatrossassistent.app.GlucoseListener::class.java))
    }.getOrDefault(false)

    /** the new app can read CamAPS now (or the user said so): the old one switches itself off */
    fun retireOld(c: Context, now: Boolean = false): Boolean {
        if (!isNew(c) || info(c, OLD) == null || mark(c, "retired").exists() || !mark(c, "moved").exists()) return false
        if (!now && !listening(c)) return false
        return try {
            c.contentResolver.call(Uri.parse("content://$OLD.link"), "retire", null, null)
            mark(c, "retired").writeText(System.currentTimeMillis().toString()); true
        } catch (_: Exception) { false }
    }

    fun state(c: Context): JSONObject {
        retireOld(c)
        val j = JSONObject().put("role", if (isNew(c)) "new" else "old").put("status", status)
        if (isNew(c)) {
            val old = info(c, OLD)
            j.put("oldInstalled", old != null).put("oldCode", old?.longVersionCode ?: 0).put("moved", mark(c, "moved").exists())
                .put("retired", mark(c, "retired").exists()).put("listening", listening(c))
        } else j.put("newInstalled", info(c, NEW) != null).put("newReady", GlucoUpdate.moveReady)
        return j
    }

    fun openOther(c: Context, pkg: String) {
        c.packageManager.getLaunchIntentForPackage(pkg)?.let { c.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
    /** Android's own "uninstall this app?" window for the old Gluco */
    fun removeOld(c: Context) = c.startActivity(Intent(Intent.ACTION_DELETE, Uri.parse("package:$OLD")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}
