package io.github.albatrossassistent.ski

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.zip.GZIPInputStream
import kotlin.math.floor

/**
 * One big file of the map on the phone: many small gzip files behind a table (tools/ski-data.js, bundle()): 4 bytes length of the
 * table, the table (gzip, {at, files: {name: [from, length]}}), the files, SHA-256 of all that. While it isn't here, its parts can be read
 * one by one over the internet (part()). Everything can be downloaded again, so none of it is in the backup.
 */
class Pack(private val name: String, private val url: String, private val most: Long) {
    private class Table(val at: String, val from: Long, val files: Map<String, Pair<Long, Int>>)
    private var table: Table? = null; private var looked = false; private var far: Table? = null; private var farAt = 0L
    @Volatile var busy = false; @Volatile private var progress = 0; @Volatile var note = ""

    private fun dir(c: Context) = c.noBackupFilesDir
    fun file(c: Context) = File(dir(c), "$name.bin")
    private fun part(c: Context) = File(dir(c), "$name.part")
    private fun parse(head: ByteArray, n: Int): Table {
        val j = JSONObject(String(unzip(head))); val o = j.getJSONObject("files"); val m = HashMap<String, Pair<Long, Int>>(o.length() * 2)
        for (k in o.keys()) o.getJSONArray(k).let { m[k] = it.getLong(0) to it.getInt(1) }
        return Table(j.getString("at"), 4L + n, m)
    }
    private fun read(f: File): Table = RandomAccessFile(f, "r").use { r ->
        val n = r.readInt(); if (n <= 0 || n > 5_000_000 || n > r.length()) throw IOException("the file is damaged")
        parse(ByteArray(n).also { r.readFully(it) }, n)
    }
    @Synchronized private fun open(c: Context): Table? { if (!looked) { looked = true; table = file(c).takeIf { it.exists() }?.let { f -> runCatching { read(f) }.getOrNull() } }; return table }
    fun here(c: Context) = file(c).exists()
    fun at(c: Context) = open(c)?.at ?: ""
    fun json(c: Context): JSONObject = JSONObject().put("here", here(c)).put("bytes", file(c).length()).put("part", part(c).length()).put("busy", busy).put("progress", progress).put("note", note)

    /** null: there is no such file here */
    @Synchronized fun get(c: Context, k: String): ByteArray? {
        val t = open(c) ?: return null; val (from, n) = t.files[k] ?: return null
        return unzip(RandomAccessFile(file(c), "r").use { r -> r.seek(t.from + from); ByteArray(n).also { r.readFully(it) } })
    }
    /** does the whole pack have it, here or on the server? null: nobody knows (never been online) */
    fun has(c: Context, k: String): Boolean? = (open(c) ?: known(c))?.files?.containsKey(k)

    // ---------- piece by piece, while the file isn't here ----------
    private fun tab(c: Context) = File(dir(c), "$name.table")
    @Synchronized private fun known(c: Context): Table? { if (far == null) far = tab(c).takeIf { it.exists() }?.let { f -> runCatching { read(f) }.getOrNull() }; return far }
    private var real = ""; private var realAt = 0L
    private fun range(c: Context, from: Long, n: Int): ByteArray {
        // the download page sends on to another server; that address is good for a few minutes
        val u = if (System.currentTimeMillis() - realAt < 180_000) real else url
        val h = connect(c, u, 12_000); h.setRequestProperty("Range", "bytes=$from-${from + n - 1}")
        if (h.responseCode != 206) { h.disconnect(); realAt = 0; throw IOException("the server answered ${h.responseCode}") }
        real = h.url.toString(); if (u == url) realAt = System.currentTimeMillis()
        return h.inputStream.use { it.readBytes() }
    }
    private fun table(c: Context): Table {
        known(c)?.let { return it }
        synchronized(tab(c).path.intern()) {
            known(c)?.let { return it }; if (System.currentTimeMillis() - farAt < 5000) throw IOException("no connection"); farAt = System.currentTimeMillis()
            val b = range(c, 0, 4); val n = java.nio.ByteBuffer.wrap(b).int; if (n <= 0 || n > 5_000_000) throw IOException("the file is damaged")
            val h = range(c, 4, n); val t = parse(h, n); File(dir(c), "$name.table.new").let { it.writeBytes(b + h); it.renameTo(tab(c)) }; synchronized(this) { far = t }; farAt = 0; return t
        }
    }
    /** from the file, from what was looked at before, or over the internet. null: the pack has no such part */
    fun part(c: Context, k: String): ByteArray? {
        if (open(c) != null) return get(c, k)
        val t = table(c); val (from, n) = t.files[k] ?: return null; val f = File(File(c.cacheDir, "map").also { it.mkdirs() }, "$name-$k")
        runCatching { if (f.exists()) return unzip(f.readBytes()).also { f.setLastModified(System.currentTimeMillis()) } }
        val b = range(c, t.from + from, n); val o = unzip(b); runCatching { f.writeBytes(b) }; return o
    }

    // ---------- the whole file ----------
    /** goes on where an earlier download stopped when `steady` (a file that never changes) */
    fun download(c: Context, steady: Boolean, asked: Boolean) {
        val tmp = part(c); busy = true; note = ""
        try {
            if (!steady) tmp.delete(); var got = tmp.length(); val h = connect(c, url, 30_000); if (got > 0) h.setRequestProperty("Range", "bytes=$got-")
            val code = h.responseCode; if (code == 200) got = 0 else if (code == 416) { tmp.delete(); throw IOException("the download was cut off") } else if (code != 206) throw IOException("the server answered $code")
            val total = got + h.contentLengthLong; if (total > most) throw IOException("it is too large"); if (total - got > dir(c).usableSpace - 50_000_000) throw IOException("there isn't enough space on the phone")
            progress = if (total > 0) (got * 100 / total).toInt() else 0
            h.inputStream.use { i -> FileOutputStream(tmp, got > 0).use { o -> val b = ByteArray(1 shl 16); while (true) { val n = i.read(b); if (n < 0) break; got += n; if (got > most) throw IOException("it is too large"); o.write(b, 0, n); if (total > 0) progress = (got * 100 / total).toInt() } } }
            if (got < total) throw IOException("the download was cut off")
            // complete and undamaged, or the old one stays
            val sha = MessageDigest.getInstance("SHA-256"); var left = got - 32; val end = ByteArray(32); if (left < 100) { tmp.delete(); throw IOException("the file is damaged") }
            tmp.inputStream().buffered(1 shl 16).use { i -> val b = ByteArray(1 shl 16); while (left > 0) { val n = i.read(b, 0, minOf(left, b.size.toLong()).toInt()); if (n < 0) break; sha.update(b, 0, n); left -= n }; var k = 0; while (k < 32) { val n = i.read(end, k, 32 - k); if (n < 0) break; k += n } }
            if (!sha.digest().contentEquals(end)) { tmp.delete(); throw IOException("the file is damaged") }
            val t = read(tmp); synchronized(this) { if (!tmp.renameTo(file(c))) throw IOException("no space left"); table = t; looked = true; far = null; tab(c).delete() }
            File(c.cacheDir, "map").listFiles()?.filter { it.name.startsWith("$name-") }?.forEach { it.delete() }
        } catch (e: Exception) { if (asked) note = if (e is java.net.SocketException || e is java.net.UnknownHostException || e is java.io.InterruptedIOException || e is javax.net.ssl.SSLException || e is java.net.ProtocolException) "The connection was lost" + (if (steady) ". Download goes on where it stopped" else "") else "The download stopped: " + (e.message ?: "try again") }
        busy = false
    }
    @Synchronized fun delete(c: Context) { if (busy) return; file(c).delete(); part(c).delete(); table = null; looked = false; note = "" }

    private fun connect(c: Context, u: String, wait: Int) = (URL(u).openConnection() as HttpURLConnection).also { it.connectTimeout = 15_000; it.readTimeout = wait; it.setRequestProperty("User-Agent", "MoonbaseSki/${Update.version(c)} (Android; github.com/albatrossassistent)"); it.setRequestProperty("Accept-Encoding", "identity") }
    private fun unzip(b: ByteArray) = GZIPInputStream(ByteArrayInputStream(b)).use { it.readBytes() }
}

/**
 * The map: all lifts and pistes of the world (renewed every two weeks over Wi-Fi), and the mountains in 3D, which never change: the
 * Alps come by themselves over Wi-Fi, the rest of the world when somebody asks for it. Over mobile data nothing big comes unasked.
 */
object World {
    private const val MAPS = "https://github.com/AlbatrossAssistent/AlbatrossAssistent.github.io/releases/download/ski-map/"
    private const val OLD = 14 * 86400_000L
    val lifts = Pack("world", MainActivity.PIECES + "world.bin", 60_000_000L)
    /** a new version of the ground gets a new name */
    val alps = Pack("alps-1", MAPS + "alps-1.bin", 300_000_000L); val rest = Pack("rest-1", MAPS + "rest-1.bin", 900_000_000L)
    private val work = Executors.newSingleThreadExecutor(); private val tried = HashMap<Pack, Long>()

    fun json(c: Context): JSONObject = JSONObject().put("lifts", lifts.json(c).put("at", lifts.at(c)).put("v", prefs(c).getInt("liftsV", 0))).put("alps", alps.json(c)).put("rest", rest.json(c)).put("wifi", wifi(c))
    private fun wifi(c: Context) = runCatching { val m = c.getSystemService(ConnectivityManager::class.java); m.getNetworkCapabilities(m.activeNetwork)?.let { it.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) && it.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) } == true }.getOrDefault(false)
    private fun prefs(c: Context) = Days.prefs(c)

    /** looks every minute while the app is open (the page asks), and gets over Wi-Fi what is missing or old */
    fun check(c: Context) {
        if (!wifi(c)) return
        // the file of 1.3.0 doesn't know restaurants yet
        val stale = !lifts.here(c) || prefs(c).getInt("liftsV", 0) < 2 || System.currentTimeMillis() - lifts.file(c).lastModified() > OLD
        if (stale) start(c, lifts, false); if (!alps.here(c)) start(c, alps, false); if (!rest.here(c) && prefs(c).getBoolean("rest", false)) start(c, rest, false)
    }
    fun get(c: Context, what: String) { val p = when (what) { "lifts" -> lifts; "alps" -> alps; "rest" -> rest; else -> return }; if (p === rest) prefs(c).edit().putBoolean("rest", true).apply(); start(c, p, true) }
    fun drop(c: Context, what: String) { if (what == "rest") { prefs(c).edit().putBoolean("rest", false).apply(); work.execute { rest.delete(c) } } }
    @Synchronized private fun start(c: Context, p: Pack, asked: Boolean) {
        val now = System.currentTimeMillis(); if (p.busy || (!asked && now - (tried[p] ?: 0L) < 600_000L)) return
        tried[p] = now; p.busy = true
        work.execute { val was = p.file(c).lastModified(); p.download(c, p !== lifts, asked); if (p === lifts && p.file(c).lastModified() != was) prefs(c).edit().putInt("liftsV", 2).apply() }
    }

    /** a tile of the ground, or "index": which ones there are, [the Alps', the others'], null for a list that can't be had now */
    fun ground(c: Context, k: String): ByteArray? {
        if (k == "index") { trim(c); return ("[" + listOf(alps, rest).joinToString(",") { p -> runCatching { String(p.part(c, "index")!!) }.getOrDefault("null") } + "]").toByteArray() }
        return (if (alps.has(c, k) == true) alps else rest).part(c, k)
    }
    /** near a lift or piste (there is a fine tile)? null: not known */
    fun slopes(c: Context, lat: Double, lon: Double): Boolean? { val k = "2_" + floor(lat / .05 + 1e-9).toInt() + "_" + floor(lon / .075 + 1e-9).toInt(); val a = alps.has(c, k); return if (a == true) true else rest.has(c, k) ?: a }
    private fun trim(c: Context) { val f = File(c.cacheDir, "map").listFiles()?.sortedBy { it.lastModified() } ?: return; var n = f.sumOf { it.length() }; for (x in f) { if (n < 120_000_000) break; n -= x.length(); x.delete() } }
}
