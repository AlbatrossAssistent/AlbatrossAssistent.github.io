package io.github.albatrossassistent.shortcuts

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * The map: pictures from OpenStreetMap, only of the area somebody looks at, kept for a week so the same area isn't asked for again.
 * OpenStreetMap sees which area that is, never the position, the places or who looks. A search is sent only when it is asked for.
 */
object Maps {
    private const val WEEK = 7 * 86_400_000L; private const val MOST = 60_000_000L
    private val gate = java.util.concurrent.Semaphore(4)
    private fun agent() = "MoonbaseShortcuts/" + Update.version(Engine.app)
    private fun get(url: String): ByteArray { val h = URL(url).openConnection() as HttpURLConnection
        try { h.connectTimeout = 10_000; h.readTimeout = 15_000; h.setRequestProperty("User-Agent", agent()); if (h.responseCode != 200) throw java.io.IOException("${h.responseCode}"); return h.inputStream.use { it.readBytes() } } finally { h.disconnect() } }

    /** /tile/z/x/y as numbers that exist, or null */
    fun parts(l: List<String>): Triple<Int, Int, Int>? { if (l.size != 4 || l[0] != "tile") return null; val (z, x, y) = l.drop(1).map { it.toIntOrNull() ?: return null }; return if (z in 0..19 && x in 0 until (1 shl z) && y in 0 until (1 shl z)) Triple(z, x, y) else null }
    fun tile(c: Context, t: Triple<Int, Int, Int>): ByteArray? {
        val dir = File(c.cacheDir, "tiles").apply { mkdirs() }; val f = File(dir, "${t.first}-${t.second}-${t.third}.png"); val old = f.length() > 0
        if (old && System.currentTimeMillis() - f.lastModified() < WEEK) return f.readBytes()
        gate.acquire()
        return try { val b = get("https://tile.openstreetmap.org/${t.first}/${t.second}/${t.third}.png"); val part = File(dir, f.name + "." + Thread.currentThread().id); part.writeBytes(b); part.renameTo(f); if (t.second % 16 == 0) tidy(dir); b }
        catch (_: Exception) { if (old) f.readBytes() else null } finally { gate.release() }                    // without internet an old picture is better than none
    }
    @Synchronized private fun tidy(dir: File) { val l = dir.listFiles().orEmpty().sortedByDescending { it.lastModified() }; var n = 0L; for (f in l) { n += f.length(); if (n > MOST) f.delete() } }

    fun search(text: String): JSONArray = try { found(String(get("https://nominatim.openstreetmap.org/search?format=json&limit=8&accept-language=${Lang.code()}&q=" + URLEncoder.encode(text.trim().take(200), "UTF-8")))) } catch (_: java.io.IOException) { throw Problem("The search needs the internet") }
    fun found(json: String): JSONArray = JSONArray(Run.list(JSONArray(json)).mapNotNull { val a = it.optString("lat").toDoubleOrNull(); val b = it.optString("lon").toDoubleOrNull(); if (a == null || b == null) null else JSONObject().put("lat", a).put("lon", b).put("name", it.optString("display_name").take(160)) })

    /** what a map shows: me, the places, the day on skis */
    fun data(what: String): JSONObject { val j = JSONObject()
        Phone.lastPlace()?.let { j.put("me", JSONArray().put(it.latitude).put(it.longitude)) }
        if (what == "places" || what == "all") j.put("places", JSONArray(Store.places().map { p -> JSONObject().put("name", p.optString("name")).put("lat", p.optDouble("lat", 0.0)).put("lon", p.optDouble("lon", 0.0)).put("r", p.optDouble("r", 150.0)).put("shape", p.optJSONArray("shape")) }))
        if (what == "ski" || what == "all") Ski.track(Engine.app)?.let { j.put("line", it) }
        return j }
}
