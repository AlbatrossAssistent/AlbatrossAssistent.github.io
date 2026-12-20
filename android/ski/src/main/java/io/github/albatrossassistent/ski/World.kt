package io.github.albatrossassistent.ski

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.zip.GZIPInputStream

/**
 * All lifts and pistes of the world in one file on the phone (world.bin, made by tools/ski-data.js, about 8 MB): names for lifts and
 * pistes, and the search, without reception. It comes by itself over Wi-Fi and is renewed there every two weeks; over mobile data only
 * when asked for. It can always be downloaded again, so it isn't part of the backup.
 * The file: 4 bytes length of the table, the table (gzip, {at, files: {name: [from, length]}}), the files (gzip), SHA-256 of all that.
 */
object World {
    private const val MOST = 60_000_000L; private const val OLD = 14 * 86400_000L
    private class Table(val at: String, val from: Long, val files: Map<String, Pair<Long, Int>>)
    private var table: Table? = null; private var looked = false
    @Volatile private var busy = false; @Volatile private var progress = 0; @Volatile private var note = ""; @Volatile private var tried = 0L

    private fun file(c: Context) = File(c.noBackupFilesDir, "world.bin")
    private fun unzip(b: ByteArray) = GZIPInputStream(ByteArrayInputStream(b)).use { it.readBytes() }
    private fun read(f: File): Table = RandomAccessFile(f, "r").use { r ->
        val n = r.readInt(); if (n <= 0 || n > 5_000_000 || n > r.length()) throw java.io.IOException("the file is damaged")
        val b = ByteArray(n); r.readFully(b); val j = JSONObject(String(unzip(b))); val o = j.getJSONObject("files"); val m = HashMap<String, Pair<Long, Int>>()
        for (k in o.keys()) o.getJSONArray(k).let { m[k] = it.getLong(0) to it.getInt(1) }
        Table(j.getString("at"), 4L + n, m)
    }
    @Synchronized private fun open(c: Context): Table? { if (!looked) { looked = true; table = file(c).takeIf { it.exists() }?.let { f -> runCatching { read(f) }.getOrNull() } }; return table }
    /** null: there is no such file here */
    @Synchronized fun get(c: Context, name: String): ByteArray? {
        val t = open(c) ?: return null; val (from, n) = t.files[name] ?: return null
        return unzip(RandomAccessFile(file(c), "r").use { r -> r.seek(t.from + from); ByteArray(n).also { r.readFully(it) } })
    }
    fun here(c: Context) = open(c) != null
    fun json(c: Context): JSONObject = JSONObject().put("at", open(c)?.at ?: "").put("bytes", if (here(c)) file(c).length() else 0L).put("busy", busy).put("progress", progress).put("note", note)

    private fun wifi(c: Context) = runCatching { val m = c.getSystemService(ConnectivityManager::class.java); m.getNetworkCapabilities(m.activeNetwork)?.let { it.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) && it.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) } == true }.getOrDefault(false)
    /** by itself (over Wi-Fi, when missing or old), or because somebody asked for it */
    @Synchronized fun check(c: Context, asked: Boolean = false) {
        val now = System.currentTimeMillis()
        if (busy || (!asked && (now - tried < 3600_000L || (here(c) && now - file(c).lastModified() < OLD) || !wifi(c)))) return
        busy = true; progress = 0; note = ""; tried = now
        Thread {
            val tmp = File(c.noBackupFilesDir, "world.new")
            try {
                val h = URL(MainActivity.PIECES + "world.bin").openConnection() as HttpURLConnection
                h.connectTimeout = 15_000; h.readTimeout = 30_000; h.setRequestProperty("User-Agent", "MoonbaseSki/${Update.version(c)} (Android; github.com/albatrossassistent)"); h.setRequestProperty("Accept-Encoding", "identity")
                if (h.responseCode != 200) throw java.io.IOException("the server answered ${h.responseCode}")
                val total = h.contentLengthLong; var got = 0L
                h.inputStream.use { i -> tmp.outputStream().use { o -> val b = ByteArray(1 shl 16); while (true) { val n = i.read(b); if (n < 0) break; got += n; if (got > MOST) throw java.io.IOException("it is too large"); o.write(b, 0, n); if (total > 0) progress = (got * 100 / total).toInt() } } }
                // complete and undamaged, or the old one stays
                val sha = MessageDigest.getInstance("SHA-256"); var left = got - 32; if (left < 100) throw java.io.IOException("the download was cut off")
                tmp.inputStream().buffered(1 shl 16).use { i -> val b = ByteArray(1 shl 16); while (left > 0) { val n = i.read(b, 0, minOf(left, b.size.toLong()).toInt()); if (n < 0) break; sha.update(b, 0, n); left -= n }
                    val end = ByteArray(32); var k = 0; while (k < 32) { val n = i.read(end, k, 32 - k); if (n < 0) break; k += n }; if (!sha.digest().contentEquals(end)) throw java.io.IOException("the download was cut off") }
                val t = read(tmp)
                synchronized(this) { if (!tmp.renameTo(file(c))) throw java.io.IOException("no space left"); table = t; looked = true }
            } catch (e: Exception) { if (asked) note = "The download failed: " + (if (e is java.net.UnknownHostException) "no connection" else e.message ?: "try again") }
            tmp.delete(); busy = false
        }.start()
    }
}
