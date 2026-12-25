package io.github.albatrossassistent.ski

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import org.json.JSONObject
import java.io.File
import java.io.OutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/**
 * A copy of everything somebody made with the app (days, downloaded maps, settings) in one zip in the phone's Documents folder. Android
 * deletes an app's own files with the app; this one stays. It is written again a few seconds after every change and every quarter
 * of an hour while recording. The new file is complete before the old one goes, so there is always a whole one. After a new
 * installation the old file belongs to nobody: it is never touched, and restore() reads it once the user has picked it.
 */
object Backup {
    private const val DIR = "Documents/Moonbase Ski"; private const val NAME = "Moonbase Ski backup"
    private const val MOST = 2_000_000_000L
    private val work = Executors.newSingleThreadScheduledExecutor(); private var next: ScheduledFuture<*>? = null
    @Volatile private var note = ""; @Volatile private var tried = 0L; @Volatile private var restored = 0
    private val DAY = Regex("""days/(\d{4}-\d{2}-\d{2})\.(trk|sum)"""); private val AREA = Regex("""areas/(a\d{1,15})\.(head|json|hgt)""")

    fun json(c: Context): JSONObject = Days.prefs(c).let { p -> JSONObject().put("can", Build.VERSION.SDK_INT >= 29).put("at", p.getLong("backupAt", 0L) / 1000.0).put("file", DIR + "/" + (p.getString("backupName", "") ?: "")).put("note", note).put("restored", restored) }

    /** something changed: save it in a moment, together with what else changes until then */
    @Synchronized fun soon(c: Context, seconds: Long = 5) {
        val a = c.applicationContext; Days.prefs(a).edit().putBoolean("unsaved", true).apply()
        next?.cancel(false); next = work.schedule({ save(a) }, seconds, TimeUnit.SECONDS)
    }
    /** the app was ended before the last change was saved, or there has never been a copy */
    fun catchUp(c: Context) { if (Days.prefs(c).let { it.getBoolean("unsaved", false) || it.getLong("backupAt", 0L) == 0L }) soon(c) }
    fun whileRecording(c: Context) { val n = System.currentTimeMillis(); if (n - maxOf(tried, Days.prefs(c).getLong("backupAt", 0L)) > 900_000) { tried = n; soon(c, 0) } }

    private fun files(c: Context): List<Pair<String, File>> {
        val days = Days.dir(c).listFiles().orEmpty().map { "days/" + it.name to it }.filter { DAY.matches(it.first) && it.second.length() > 0 }
        val areas = Days.areas(c).listFiles().orEmpty().map { "areas/" + it.name to it }.filter { (n, f) -> AREA.matches(n) && File(f.parentFile, f.nameWithoutExtension + ".head").exists() }
        return (days + areas).sortedBy { it.first }
    }
    private fun write(c: Context, all: List<Pair<String, File>>, o: OutputStream) = ZipOutputStream(o.buffered(1 shl 16)).use { z ->
        z.setLevel(Deflater.BEST_SPEED)
        val s = JSONObject(); for (k in Days.PREFS) Days.prefs(c).getString(k, "")?.takeIf { it.isNotEmpty() }?.let { s.put(k, it) }
        z.putNextEntry(ZipEntry("settings.json")); z.write(s.toString().toByteArray()); z.closeEntry()
        for ((n, f) in all) { if (!f.exists()) continue; z.putNextEntry(ZipEntry(n)); f.inputStream().use { it.copyTo(z) }; z.closeEntry() }
    }
    private fun save(c: Context) {
        if (Build.VERSION.SDK_INT < 29) return
        val p = Days.prefs(c); val r = c.contentResolver; var fresh: Uri? = null
        p.edit().putBoolean("unsaved", false).commit()
        try {
            val all = files(c); val old = p.getString("backupUri", "")?.takeIf { it.isNotEmpty() }?.let(Uri::parse)
            if (all.isEmpty()) {                                                 // the user deleted the last day and map: no copy stays behind
                if (old != null) { runCatching { r.delete(old, null, null) }; p.edit().remove("backupUri").remove("backupName").remove("backupAt").commit() }
                return
            }
            fresh = r.insert(MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, "$NAME ${System.currentTimeMillis()}.zip"); put(MediaStore.MediaColumns.MIME_TYPE, "application/zip")
                put(MediaStore.MediaColumns.RELATIVE_PATH, DIR); put(MediaStore.MediaColumns.IS_PENDING, 1)
            }) ?: throw java.io.IOException("the Documents folder can't be written")
            val u = fresh
            write(c, all, r.openOutputStream(u, "w") ?: throw java.io.IOException("the Documents folder can't be written"))
            r.update(u, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            p.edit().putString("backupUri", u.toString()).putLong("backupAt", System.currentTimeMillis()).commit(); fresh = null
            if (old != null) runCatching { r.delete(old, null, null) }
            // the plain name; when a file from an earlier installation has it, the day of this installation is added
            val since = SimpleDateFormat("yyyy-MM-dd HHmm", Locale.US).format(Date(c.packageManager.getPackageInfo(c.packageName, 0).firstInstallTime))
            for (n in listOf("$NAME.zip", "$NAME $since.zip")) if (runCatching { r.update(u, ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, n) }, null, null) }.getOrDefault(0) > 0 && name(c, u) == n) break
            p.edit().putString("backupName", name(c, u)).commit(); if (note.startsWith("The backup")) note = ""
        } catch (e: Exception) {
            fresh?.let { f -> runCatching { r.delete(f, null, null) } }
            p.edit().putBoolean("unsaved", true).commit(); note = "The backup couldn't be saved: " + (e.message ?: "no space left")
        }
    }
    private fun name(c: Context, u: Uri) = runCatching { c.contentResolver.query(u, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else "" } }.getOrNull() ?: ""

    /** adds what is in a backup to what is here: a day that is already here stays unless the copy has more of it */
    fun restore(c: Context, from: Uri) { val a = c.applicationContext; note = "Restoring"; work.execute { note = try { read(a, from) } catch (e: Exception) { "This file couldn't be restored: " + (e.message ?: "it is damaged") }; restored++ } }
    private fun read(c: Context, from: Uri): String {
        val tmp = File(c.cacheDir, "restore").also { it.deleteRecursively() }; File(tmp, "days").mkdirs(); File(tmp, "areas").mkdirs(); var size = 0L; var settings: JSONObject? = null
        try {
            ZipInputStream((c.contentResolver.openInputStream(from) ?: throw java.io.IOException("it can't be opened")).buffered()).use { z ->
                while (true) {
                    val n = (z.nextEntry ?: break).name
                    if (n != "settings.json" && !DAY.matches(n) && !AREA.matches(n)) continue              // only names the app itself gives
                    File(tmp, n).outputStream().use { o -> val b = ByteArray(1 shl 16); while (true) { val k = z.read(b); if (k < 0) break; size += k; if (size > MOST) throw java.io.IOException("it is too large"); o.write(b, 0, k) } }
                    if (n == "settings.json") settings = runCatching { JSONObject(File(tmp, n).readText()) }.getOrNull()
                }
            }
            if (settings == null) return "This isn't a Moonbase Ski backup."
            var days = 0; var areas = 0
            for (f in File(tmp, "days").listFiles().orEmpty().filter { it.extension == "trk" }) {
                val id = f.nameWithoutExtension; val to = Days.track(c, id); if (id == Days.active(c) || f.length() <= to.length()) continue
                val sum = File(Days.dir(c), "$id.sum"); sum.delete(); f.copyTo(to, true); File(tmp, "days/$id.sum").let { if (it.exists()) it.copyTo(sum, true) }; days++
            }
            for (h in File(tmp, "areas").listFiles().orEmpty().filter { it.extension == "head" }) {
                val id = h.nameWithoutExtension; val d = Days.areas(c); val rest = listOf("json", "hgt").map { File(tmp, "areas/$id.$it") }
                if (File(d, h.name).exists() || rest.any { !it.exists() }) continue
                for (f in rest) f.copyTo(File(d, f.name), true); h.copyTo(File(d, h.name), true); areas++
            }
            val p = Days.prefs(c); val e = p.edit(); for (k in Days.PREFS) settings!!.optString(k).let { if (it.isNotEmpty() && (p.getString(k, "") ?: "").isEmpty()) e.putString(k, it.take(if (k == "passes") 8000 else 200)) }; e.commit()
            if (days + areas > 0) soon(c)
            return if (days + areas == 0) "Everything in this backup is already here." else "Restored: $days ${if (days == 1) "day" else "days"} and $areas ski ${if (areas == 1) "area" else "areas"}."
        } finally { tmp.deleteRecursively() }
    }
}
